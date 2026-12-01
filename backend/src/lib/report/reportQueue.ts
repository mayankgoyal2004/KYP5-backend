import { Queue } from "bullmq";
import { processNextJob } from "./reportWorker.js";
import prisma from "../prisma.js";
import { getBullMQConnectionOptions, getRedisClient, isRedisReady } from "../redis.js";
import logger from "../../utils/logger.js";
import fs from "fs";

export const REPORT_QUEUE_NAME = "report-generation";
const REPORT_CACHE_TTL_SECONDS = 300; // 5 minutes

let reportQueue: Queue<{ attemptId: string; reportJobId?: string }> | null = null;

export function getReportQueue(): Queue<{ attemptId: string; reportJobId?: string }> | null {
  if (!isRedisReady()) {
    return null;
  }

  if (!reportQueue) {
    const queue = new Queue<{ attemptId: string; reportJobId?: string }>(REPORT_QUEUE_NAME, {
      connection: getBullMQConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 3000,
        },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });

    queue.on("error", (err) => {
      logger.warn(`[BullMQ ReportQueue] Error: ${err.message}`);
    });
    reportQueue = queue;
  }

  return reportQueue;
}

export async function closeReportQueue(): Promise<void> {
  if (reportQueue) {
    try {
      await reportQueue.close();
    } catch {
      // Ignore close error on shutdown
    }
    reportQueue = null;
  }
}

/**
 * Enqueues a new ReportJob for an assessment attempt and resets the GeneratedReport record.
 */
export async function enqueueReportJob(tx: any, attemptId: string, priority = 0) {
  await tx.generatedReport.upsert({
    where: { attemptId },
    update: {
      status: "PROCESSING",
      errorMessage: null,
    },
    create: {
      attemptId,
      status: "PROCESSING",
    },
  });

  if (isRedisReady()) {
    try {
      await getRedisClient().del(`report:ready:${attemptId}`);
    } catch {
      // Non-fatal cache invalidation
    }
  }

  return tx.reportJob.create({
    data: {
      attemptId,
      status: "PENDING",
      priority,
    },
  });
}

/**
 * Dispatches the report job to BullMQ (if Redis is connected) or wakes up the DB worker.
 */
export function triggerReportWorker(attemptId?: string, reportJobId?: string) {
  const queue = getReportQueue();
  if (queue && attemptId) {
    queue
      .add(
        "generate-report",
        { attemptId, reportJobId },
        { jobId: `report-${attemptId}` }
      )
      .catch((err) => {
        logger.warn(`[BullMQ ReportQueue] Failed to enqueue ${attemptId}, falling back to DB worker: ${err.message}`);
        setTimeout(() => {
          processNextJob().catch(() => {});
        }, 0);
      });
    return;
  }

  setTimeout(() => {
    processNextJob().catch(() => {});
  }, 0);
}

/**
 * Retrieves the generated report if READY and file exists on disk.
 * Uses Redis cache for instant hits, and BullMQ for immediate background generation.
 */
export async function getOrEnqueueReport(attemptId: string) {
  // 0. Fast Redis cache check for already-generated reports
  if (isRedisReady()) {
    try {
      const cached = await getRedisClient().get(`report:ready:${attemptId}`);
      if (cached) {
        const parsed = JSON.parse(cached) as { filePath: string; fileName: string };
        if (parsed.filePath && fs.existsSync(parsed.filePath)) {
          return {
            status: "READY" as const,
            filePath: parsed.filePath,
            fileName: parsed.fileName,
          };
        }
      }
    } catch {
      // Fallback to DB
    }
  }

  // 1. Check database for existing report record
  let report = await prisma.generatedReport.findUnique({
    where: { attemptId },
  });
  let shouldEnqueue = false;
  if (!report) {
    shouldEnqueue = true;
  } else if (report.status === "FAILED") {
    shouldEnqueue = true;
  } else if (report.status === "READY") {
    if (!report.filePath || !fs.existsSync(report.filePath)) {
      shouldEnqueue = true;
    } else if (isRedisReady()) {
      getRedisClient()
        .set(
          `report:ready:${attemptId}`,
          JSON.stringify({
            filePath: report.filePath,
            fileName: report.fileName || `report-${attemptId}.pdf`,
          }),
          "EX",
          REPORT_CACHE_TTL_SECONDS
        )
        .catch(() => {});
    }
  } else if (report.status === "PROCESSING") {
    const activeJob = await prisma.reportJob.findFirst({
      where: {
        attemptId,
        status: { in: ["PENDING", "PROCESSING"] },
      },
    });
    if (!activeJob) {
      shouldEnqueue = true;
    }
  }

  if (shouldEnqueue) {
    const activeJob = await prisma.reportJob.findFirst({
      where: {
        attemptId,
        status: { in: ["PENDING", "PROCESSING"] },
      },
    });

    let createdJobId: string | undefined = activeJob?.id;
    if (!activeJob) {
      const created = await prisma.$transaction(async (tx) => {
        return enqueueReportJob(tx, attemptId, 1); // Higher priority for on-demand downloads
      });
      createdJobId = created.id;
    }
    triggerReportWorker(attemptId, createdJobId);
  }

  // 2. Poll and wait for completion (500ms interval, up to 25 seconds)
  let attempts = 0;
  while (attempts < 50) {
    if (isRedisReady()) {
      try {
        const cached = await getRedisClient().get(`report:ready:${attemptId}`);
        if (cached) {
          const parsed = JSON.parse(cached) as { filePath: string; fileName: string };
          if (parsed.filePath && fs.existsSync(parsed.filePath)) {
            return {
              status: "READY" as const,
              filePath: parsed.filePath,
              fileName: parsed.fileName,
            };
          }
        }
      } catch {
        // Fallback to DB
      }
    }

    report = await prisma.generatedReport.findUnique({
      where: { attemptId },
    });

    if (report) {
      if (report.status === "READY" && report.filePath && fs.existsSync(report.filePath)) {
        return {
          status: "READY" as const,
          filePath: report.filePath,
          fileName: report.fileName || `report-${attemptId}.pdf`,
        };
      }
      if (report.status === "FAILED") {
        return {
          status: "FAILED" as const,
          errorMessage: report.errorMessage || "Report generation failed",
        };
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
    attempts++;
  }

  return {
    status: "PROCESSING" as const,
  };
}
