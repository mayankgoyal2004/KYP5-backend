import crypto from "crypto";
import { Queue, Worker, type Job } from "bullmq";
import prisma from "./prisma.js";
import { getBullMQConnectionOptions, getRedisClient, isRedisReady } from "./redis.js";
import logger from "../utils/logger.js";

const PAPER_CACHE_TTL = 600; // 10 minutes
const SUBMIT_RESULT_TTL = 300; // 5 minutes
const ANSWER_SYNC_QUEUE = "exam-answer-sync";

export interface CachedAttemptMeta {
  id: string;
  userId: string;
  testId: string;
  status: string;
  startTime: string;
  expiresAt: string;
  selectedLanguage: string;
}

export interface BufferedAnswer {
  id: string;
  attemptId: string;
  questionId: string;
  selectedOptionId: string | null;
  isMarkedForReview: boolean;
  isAnswered: boolean;
  timeTakenSeconds: number;
  updatedAt: number;
}

let answerSyncQueue: Queue<{ attemptId: string }> | null = null;
let answerSyncWorker: Worker<{ attemptId: string }> | null = null;

function getAttemptTtlSeconds(expiresAt: Date | string): number {
  const expMs = new Date(expiresAt).getTime();
  const remainingSec = Math.max(300, Math.ceil((expMs - Date.now()) / 1000) + 600);
  return remainingSec;
}

// ─── QUESTION PAPER & VALIDATION CACHE ───────────────────────────────────────

export async function getCachedQuestionPaper<T = any>(testId: string, lang: string): Promise<T | null> {
  if (!isRedisReady()) return null;
  try {
    const raw = await getRedisClient().get(`exam:paper:${testId}:${lang}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedQuestionPaper(testId: string, lang: string, data: any): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await getRedisClient().set(`exam:paper:${testId}:${lang}`, JSON.stringify(data), "EX", PAPER_CACHE_TTL);
  } catch {
    // Non-fatal
  }
}

export async function getCachedValidQuestionOptions(testId: string): Promise<Record<string, string[]> | null> {
  if (!isRedisReady()) return null;
  try {
    const raw = await getRedisClient().get(`exam:valid_qa:${testId}`);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : null;
  } catch {
    return null;
  }
}

export async function setCachedValidQuestionOptions(
  testId: string,
  map: Record<string, string[]>
): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await getRedisClient().set(`exam:valid_qa:${testId}`, JSON.stringify(map), "EX", PAPER_CACHE_TTL);
  } catch {
    // Non-fatal
  }
}

// ─── ATTEMPT SESSION METADATA CACHE ──────────────────────────────────────────

export async function getCachedAttemptMeta(attemptId: string): Promise<CachedAttemptMeta | null> {
  if (!isRedisReady()) return null;
  try {
    const raw = await getRedisClient().get(`exam:attempt:${attemptId}`);
    return raw ? (JSON.parse(raw) as CachedAttemptMeta) : null;
  } catch {
    return null;
  }
}

export async function setCachedAttemptMeta(attempt: {
  id: string;
  userId: string;
  testId: string;
  status: string;
  startTime: Date | string;
  expiresAt: Date | string;
  selectedLanguage: string;
}): Promise<void> {
  if (!isRedisReady()) return;
  try {
    const payload: CachedAttemptMeta = {
      id: attempt.id,
      userId: attempt.userId,
      testId: attempt.testId,
      status: attempt.status,
      startTime: new Date(attempt.startTime).toISOString(),
      expiresAt: new Date(attempt.expiresAt).toISOString(),
      selectedLanguage: attempt.selectedLanguage,
    };
    const ttl = getAttemptTtlSeconds(attempt.expiresAt);
    await getRedisClient().set(`exam:attempt:${attempt.id}`, JSON.stringify(payload), "EX", ttl);
  } catch {
    // Non-fatal
  }
}

export async function invalidateAttemptCache(attemptId: string): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await getRedisClient().del(`exam:attempt:${attemptId}`, `exam:answers:${attemptId}`);
  } catch {
    // Non-fatal
  }
}

// ─── LIVE ANSWER BUFFERING & BATCH SYNC ──────────────────────────────────────

function getAnswerSyncQueue(): Queue<{ attemptId: string }> | null {
  if (!isRedisReady()) return null;
  if (!answerSyncQueue) {
    const queue = new Queue<{ attemptId: string }>(ANSWER_SYNC_QUEUE, {
      connection: getBullMQConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });
    queue.on("error", (err) => {
      logger.warn(`[BullMQ AnswerSync] Queue error: ${err.message}`);
    });
    answerSyncQueue = queue;
  }
  return answerSyncQueue;
}

/**
 * Buffers an answer save in Redis Hash (`exam:answers:<attemptId>`) for sub-millisecond
 * response times under high concurrency, and schedules a deduplicated BullMQ background
 * flush to PostgreSQL.
 */
export async function saveAnswerToRedis(
  attemptId: string,
  expiresAt: Date | string,
  params: {
    questionId: string;
    selectedOptionId: string | null;
    isMarkedForReview: boolean;
    timeTakenDelta: number;
  }
): Promise<BufferedAnswer | null> {
  if (!isRedisReady()) return null;

  try {
    const redis = getRedisClient();
    const hashKey = `exam:answers:${attemptId}`;
    const existingRaw = await redis.hget(hashKey, params.questionId);
    const existing = existingRaw ? (JSON.parse(existingRaw) as BufferedAnswer) : null;

    const entry: BufferedAnswer = {
      id: existing?.id || `redis_${attemptId}_${params.questionId}`,
      attemptId,
      questionId: params.questionId,
      selectedOptionId: params.selectedOptionId,
      isMarkedForReview: params.isMarkedForReview,
      isAnswered: !!params.selectedOptionId,
      timeTakenSeconds: (existing?.timeTakenSeconds || 0) + (params.timeTakenDelta || 0),
      updatedAt: Date.now(),
    };

    const ttl = getAttemptTtlSeconds(expiresAt);
    await redis
      .multi()
      .hset(hashKey, params.questionId, JSON.stringify(entry))
      .expire(hashKey, ttl)
      .exec();

    // Schedule deduplicated background DB sync (debounced by 2 seconds per attempt)
    const queue = getAnswerSyncQueue();
    if (queue) {
      queue
        .add(
          "sync-answers",
          { attemptId },
          {
            jobId: `sync-${attemptId}`,
            delay: 2000,
          }
        )
        .catch(() => {});
    }

    return entry;
  } catch {
    return null;
  }
}

export async function getAnswersFromRedis(attemptId: string): Promise<BufferedAnswer[]> {
  if (!isRedisReady()) return [];
  try {
    const rawMap = await getRedisClient().hgetall(`exam:answers:${attemptId}`);
    return Object.values(rawMap).map((v) => JSON.parse(v) as BufferedAnswer);
  } catch {
    return [];
  }
}

/**
 * Flushes all Redis-buffered answers for an attempt into PostgreSQL (`userAnswer`).
 * Safe to call inside a Prisma transaction (`tx`) before grading or resuming!
 */
export async function flushRedisAnswersToDb(txOrPrisma: any, attemptId: string): Promise<number> {
  const buffered = await getAnswersFromRedis(attemptId);
  if (buffered.length === 0) return 0;

  for (const ans of buffered) {
    await txOrPrisma.userAnswer.upsert({
      where: {
        attemptId_questionId: { attemptId, questionId: ans.questionId },
      },
      update: {
        selectedOptionId: ans.selectedOptionId,
        isMarkedForReview: ans.isMarkedForReview,
        isAnswered: ans.isAnswered,
        ...(ans.timeTakenSeconds > 0 && { timeTakenSeconds: { increment: ans.timeTakenSeconds } }),
      },
      create: {
        attemptId,
        questionId: ans.questionId,
        selectedOptionId: ans.selectedOptionId,
        isMarkedForReview: ans.isMarkedForReview,
        isAnswered: ans.isAnswered,
        timeTakenSeconds: ans.timeTakenSeconds || 0,
      },
    });
  }

  // Clear flushed entries from Redis so timeTakenSeconds isn't double-incremented
  if (isRedisReady()) {
    try {
      await getRedisClient().del(`exam:answers:${attemptId}`);
    } catch {
      // Non-fatal
    }
  }

  return buffered.length;
}

export function startAnswerSyncWorker(): void {
  if (answerSyncWorker || !isRedisReady()) return;

  answerSyncWorker = new Worker<{ attemptId: string }>(
    ANSWER_SYNC_QUEUE,
    async (job: Job<{ attemptId: string }>) => {
      await flushRedisAnswersToDb(prisma, job.data.attemptId);
    },
    {
      connection: getBullMQConnectionOptions(),
      concurrency: 10,
    }
  );

  answerSyncWorker.on("error", (err) => {
    logger.warn(`[BullMQ AnswerSync] Worker error: ${err.message}`);
  });

  logger.info("[BullMQ AnswerSync] Worker started (concurrency=10).");
}

export async function stopAnswerSyncWorker(): Promise<void> {
  if (answerSyncWorker) {
    try {
      await answerSyncWorker.close();
    } catch {
      // Ignore
    }
    answerSyncWorker = null;
  }
  if (answerSyncQueue) {
    try {
      await answerSyncQueue.close();
    } catch {
      // Ignore
    }
    answerSyncQueue = null;
  }
}

// ─── SUBMIT DISTRIBUTED LOCK & IDEMPOTENT RESULT CACHE ───────────────────────

export async function acquireSubmitLock(attemptId: string, ttlMs = 15000): Promise<string | null> {
  if (!isRedisReady()) return "no-redis";
  try {
    const token = crypto.randomUUID();
    const res = await getRedisClient().set(`exam:submit_lock:${attemptId}`, token, "PX", ttlMs, "NX");
    return res === "OK" ? token : null;
  } catch {
    return "no-redis";
  }
}

export async function releaseSubmitLock(attemptId: string, token: string | null): Promise<void> {
  if (!token || token === "no-redis" || !isRedisReady()) return;
  try {
    const key = `exam:submit_lock:${attemptId}`;
    const current = await getRedisClient().get(key);
    if (current === token) {
      await getRedisClient().del(key);
    }
  } catch {
    // Non-fatal
  }
}

export async function getCachedSubmitResult<T = any>(attemptId: string): Promise<T | null> {
  if (!isRedisReady()) return null;
  try {
    const raw = await getRedisClient().get(`exam:submit_result:${attemptId}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedSubmitResult(attemptId: string, payload: any): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await getRedisClient().set(
      `exam:submit_result:${attemptId}`,
      JSON.stringify(payload),
      "EX",
      SUBMIT_RESULT_TTL
    );
  } catch {
    // Non-fatal
  }
}
