import { Worker, type Job } from "bullmq";
import prisma from "../prisma.js";
import logger from "../../utils/logger.js";
import { generateAssessmentReport, closeBrowserInstance } from "./reportGenerator.js";
import { getBullMQConnectionOptions, getRedisClient, isRedisReady, probeRedisConnection } from "../redis.js";
import { REPORT_QUEUE_NAME, closeReportQueue, triggerReportWorker } from "./reportQueue.js";
import { startAnswerSyncWorker, stopAnswerSyncWorker } from "../examRedis.js";

let workerTimer: NodeJS.Timeout | null = null;
let bullWorker: Worker<{ attemptId: string; reportJobId?: string }> | null = null;
let activeJobsCount = 0;
const MAX_CONCURRENT_JOBS = parseInt(process.env.MAX_CONCURRENT_REPORTS || "4", 10);

/**
 * Shared report generation execution logic used by both BullMQ Worker and DB fallback Worker.
 */
async function executeReportGeneration(attemptId: string, reportJobId?: string): Promise<void> {
  // Update result snapshot & report job status to PROCESSING
  await prisma.assessmentResultSnapshot.updateMany({
    where: { attemptId },
    data: { reportStatus: "PROCESSING" },
  });

  if (reportJobId) {
    await prisma.reportJob.updateMany({
      where: { id: reportJobId, status: "PENDING" },
      data: { status: "PROCESSING", startedAt: new Date(), errorMessage: null },
    });
  }

  try {
    const generated = await generateAssessmentReport(prisma, attemptId);

    await prisma.$transaction(async (tx) => {
      await tx.generatedReport.upsert({
        where: { attemptId },
        update: {
          filePath: generated.filePath,
          fileName: generated.fileName,
          status: "READY",
          generatedAt: new Date(),
          errorMessage: null,
        },
        create: {
          attemptId,
          filePath: generated.filePath,
          fileName: generated.fileName,
          status: "READY",
          generatedAt: new Date(),
        },
      });

      await tx.assessmentResultSnapshot.update({
        where: { attemptId },
        data: { reportStatus: "READY" },
      });

      if (reportJobId) {
        await tx.reportJob.updateMany({
          where: { id: reportJobId },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      } else {
        await tx.reportJob.updateMany({
          where: { attemptId, status: { in: ["PENDING", "PROCESSING"] } },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      }
    });

    // Cache READY report path in Redis for instant downloads
    if (isRedisReady()) {
      getRedisClient()
        .set(
          `report:ready:${attemptId}`,
          JSON.stringify({ filePath: generated.filePath, fileName: generated.fileName }),
          "EX",
          300
        )
        .catch(() => {});
    }

    logger.info(`[Report Worker] Successfully generated report for attempt ${attemptId}`);
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`[Report Worker] Failed generating report for attempt ${attemptId}: ${message}`);

    await prisma.$transaction(async (tx) => {
      await tx.generatedReport.upsert({
        where: { attemptId },
        update: {
          status: "FAILED",
          errorMessage: message,
        },
        create: {
          attemptId,
          status: "FAILED",
          errorMessage: message,
        },
      });

      await tx.assessmentResultSnapshot.update({
        where: { attemptId },
        data: { reportStatus: "FAILED" },
      });

      if (reportJobId) {
        await tx.reportJob.updateMany({
          where: { id: reportJobId },
          data: { status: "FAILED", completedAt: new Date(), errorMessage: message },
        });
      } else {
        await tx.reportJob.updateMany({
          where: { attemptId, status: { in: ["PENDING", "PROCESSING"] } },
          data: { status: "FAILED", completedAt: new Date(), errorMessage: message },
        });
      }
    });

    throw err;
  }
}

/**
 * Resets all jobs currently in PROCESSING status back to PENDING.
 * This is called on worker startup to recover from server crashes/restarts.
 */
async function resetStuckJobs() {
  try {
    const stuckJobs = await prisma.reportJob.findMany({
      where: { status: "PROCESSING" },
    });

    if (stuckJobs.length > 0) {
      logger.info(`[Report Worker] Found ${stuckJobs.length} stuck PROCESSING jobs on startup. Resetting to PENDING...`);
      const attemptIds = stuckJobs.map((j) => j.attemptId);

      await prisma.$transaction([
        prisma.reportJob.updateMany({
          where: { id: { in: stuckJobs.map((j) => j.id) } },
          data: { status: "PENDING", startedAt: null },
        }),
        prisma.generatedReport.updateMany({
          where: { attemptId: { in: attemptIds } },
          data: { status: "PROCESSING", errorMessage: null },
        }),
        prisma.assessmentResultSnapshot.updateMany({
          where: { attemptId: { in: attemptIds } },
          data: { reportStatus: "PROCESSING" },
        }),
      ]);
    }
  } catch (error: any) {
    logger.error(`[Report Worker] Error resetting stuck jobs on startup: ${error.message}`);
  }
}

/**
 * Enqueues any PENDING DB ReportJobs into BullMQ (used on startup or recovery).
 */
async function syncPendingDbJobsToBullMQ() {
  if (!isRedisReady()) return;
  try {
    const pendingJobs = await prisma.reportJob.findMany({
      where: { status: "PENDING" },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 100,
    });
    for (const job of pendingJobs) {
      triggerReportWorker(job.attemptId, job.id);
    }
  } catch (err: any) {
    logger.warn(`[Report Worker] Failed syncing pending DB jobs to BullMQ: ${err.message}`);
  }
}

/**
 * Periodically cleans up jobs that have been in PROCESSING status for more than 2 minutes.
 */
async function cleanStuckJobs() {
  try {
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const stuckJobs = await prisma.reportJob.findMany({
      where: {
        status: "PROCESSING",
        startedAt: { lt: twoMinutesAgo },
      },
    });

    if (stuckJobs.length > 0) {
      logger.warn(`[Report Worker] Found ${stuckJobs.length} jobs stuck in PROCESSING >2m. Resetting to PENDING...`);
      const attemptIds = stuckJobs.map((j) => j.attemptId);

      await prisma.$transaction([
        prisma.reportJob.updateMany({
          where: { id: { in: stuckJobs.map((j) => j.id) } },
          data: { status: "PENDING", startedAt: null },
        }),
        prisma.generatedReport.updateMany({
          where: { attemptId: { in: attemptIds } },
          data: { status: "PROCESSING", errorMessage: null },
        }),
        prisma.assessmentResultSnapshot.updateMany({
          where: { attemptId: { in: attemptIds } },
          data: { reportStatus: "PROCESSING" },
        }),
      ]);

      if (isRedisReady()) {
        for (const job of stuckJobs) {
          triggerReportWorker(job.attemptId, job.id);
        }
      } else {
        void processNextJob();
      }
    }
  } catch (error: any) {
    logger.error(`[Report Worker] Error cleaning up stuck jobs: ${error.message}`);
  }
}

/**
 * Fallback DB-backed job processor (active when Redis/BullMQ is unavailable).
 */
export async function processNextJob() {
  if (bullWorker && isRedisReady()) {
    // BullMQ handles execution when Redis is live
    return;
  }

  if (activeJobsCount >= MAX_CONCURRENT_JOBS) {
    return;
  }

  try {
    const job = await prisma.reportJob.findFirst({
      where: { status: "PENDING" },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    });

    if (!job) {
      return;
    }

    const affected = await prisma.reportJob.updateMany({
      where: { id: job.id, status: "PENDING" },
      data: { status: "PROCESSING", startedAt: new Date(), errorMessage: null },
    });

    if (affected.count === 0) {
      setTimeout(() => void processNextJob(), 0);
      return;
    }

    activeJobsCount++;
    logger.info(`[Report Worker DB] Claimed job ${job.id} for attempt ${job.attemptId} (Active: ${activeJobsCount}/${MAX_CONCURRENT_JOBS})`);

    if (activeJobsCount < MAX_CONCURRENT_JOBS) {
      setTimeout(() => void processNextJob(), 0);
    }

    try {
      await executeReportGeneration(job.attemptId, job.id);
    } catch {
      // Error already logged and persisted inside executeReportGeneration
    } finally {
      activeJobsCount--;
      setTimeout(() => void processNextJob(), 0);
    }
  } catch (error: any) {
    logger.error(`[Report Worker] Critical error in worker loop: ${error.message}`);
  }
}

/**
 * Starts the BullMQ Report Worker (when Redis is available) or falls back to DB polling.
 */
export function startReportWorker() {
  if (workerTimer || bullWorker) return;

  void (async () => {
    await resetStuckJobs();
    const redisAvailable = await probeRedisConnection(1500);

    if (redisAvailable) {
      bullWorker = new Worker<{ attemptId: string; reportJobId?: string }>(
        REPORT_QUEUE_NAME,
        async (job: Job<{ attemptId: string; reportJobId?: string }>) => {
          logger.info(`[BullMQ ReportWorker] Processing job ${job.id} for attempt ${job.data.attemptId}`);
          await executeReportGeneration(job.data.attemptId, job.data.reportJobId);
        },
        {
          connection: getBullMQConnectionOptions(),
          concurrency: MAX_CONCURRENT_JOBS,
          lockDuration: 120000,
          stalledInterval: 30000,
        }
      );

      bullWorker.on("failed", (job, err) => {
        logger.error(`[BullMQ ReportWorker] Job ${job?.id} failed: ${err.message}`);
      });

      bullWorker.on("error", (err) => {
        logger.warn(`[BullMQ ReportWorker] Worker error: ${err.message}`);
      });

      logger.info(`[BullMQ ReportWorker] Started with concurrency=${MAX_CONCURRENT_JOBS}`);
      startAnswerSyncWorker();
      await syncPendingDbJobsToBullMQ();

      // Periodic stuck-job safeguard
      workerTimer = setInterval(() => {
        void cleanStuckJobs();
      }, 30000);
    } else {
      logger.info(`[Report Worker] Redis offline — running PostgreSQL fallback poll loop (5s interval, concurrency=${MAX_CONCURRENT_JOBS}).`);
      void processNextJob();
      workerTimer = setInterval(() => {
        void processNextJob();
        void cleanStuckJobs();
      }, 5000);
    }
  })();
}

/**
 * Stops the BullMQ worker, fallback poll loop, and closes shared Puppeteer browser.
 */
export async function stopReportWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  if (bullWorker) {
    try {
      await bullWorker.close();
    } catch {
      // Ignore close errors
    }
    bullWorker = null;
  }
  await stopAnswerSyncWorker();
  await closeReportQueue();
  await closeBrowserInstance();
  logger.info("Stopped Report Worker and closed Puppeteer browser.");
}
