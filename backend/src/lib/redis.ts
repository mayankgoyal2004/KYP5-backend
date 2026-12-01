import { Redis, type RedisOptions } from "ioredis";
import type { ConnectionOptions } from "bullmq";
import logger from "../utils/logger.js";

let redisClient: Redis | null = null;
let redisReady = false;
let lastErrorLoggedAt = 0;

function logRedisErrorThrottled(err: any) {
  const now = Date.now();
  if (now - lastErrorLoggedAt > 30000) {
    lastErrorLoggedAt = now;
    logger.warn(`[Redis] Unavailable (${err?.message || "connection error"}). Falling back to PostgreSQL.`);
  }
}

export function getRedisConfig(): RedisOptions {
  if (process.env.REDIS_URL) {
    const parsed = new URL(process.env.REDIS_URL);
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      username: parsed.username || undefined,
      password: parsed.password || undefined,
      db: parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) || 0 : 0,
      ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
    };
  }

  return {
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: parseInt(process.env.REDIS_PORT || "6379", 10),
    password: process.env.REDIS_PASSWORD || undefined,
    db: parseInt(process.env.REDIS_DB || "0", 10),
  };
}

/**
 * BullMQ requires `maxRetriesPerRequest: null` on its connection.
 */
export function getBullMQConnectionOptions(): ConnectionOptions {
  return {
    ...getRedisConfig(),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy: (times: number) => Math.min(times * 500, 10000),
  } as ConnectionOptions;
}

/**
 * Singleton ioredis client for fast caching, exam state, and distributed locks.
 * Configured with `enableOfflineQueue: false` so requests fail fast and fall back
 * to PostgreSQL if Redis is temporarily unreachable.
 */
export function getRedisClient(): Redis {
  if (redisClient) return redisClient;

  redisClient = new Redis({
    ...getRedisConfig(),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2500,
    lazyConnect: false,
    retryStrategy: (times: number) => Math.min(times * 1000, 15000),
  });

  redisClient.on("ready", () => {
    redisReady = true;
    logger.info("[Redis] Connected and ready.");
  });

  redisClient.on("close", () => {
    redisReady = false;
  });

  redisClient.on("end", () => {
    redisReady = false;
  });

  redisClient.on("error", (err) => {
    redisReady = false;
    logRedisErrorThrottled(err);
  });

  return redisClient;
}

export function isRedisReady(): boolean {
  return redisReady && redisClient?.status === "ready";
}

/**
 * Probes Redis connectivity on startup (with a short timeout) so workers can
 * decide whether to run in BullMQ mode or PostgreSQL fallback mode cleanly.
 */
export async function probeRedisConnection(timeoutMs = 1500): Promise<boolean> {
  if (process.env.REDIS_DISABLED === "true") {
    logger.info("[Redis] Disabled via REDIS_DISABLED=true.");
    return false;
  }

  const client = getRedisClient();
  if (client.status === "ready") {
    redisReady = true;
    return true;
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);

    client
      .ping()
      .then((res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          redisReady = res === "PONG";
          resolve(redisReady);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          redisReady = false;
          resolve(false);
        }
      });
  });
}

export async function closeRedisConnections(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
    redisReady = false;
  }
}
