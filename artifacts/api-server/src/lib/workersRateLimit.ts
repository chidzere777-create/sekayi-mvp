import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Request, RequestHandler } from "express";
import { db, workersRateLimitBuckets } from "@workspace/db";

const CLEANUP_INTERVAL_MS = 60_000;
const CLEANUP_BATCH_SIZE = 100;
let lastCleanupAt = 0;

type WorkersRateLimitOptions = {
  scope: string;
  maxRequests: number;
  windowMs: number;
  keyByIp?: boolean;
  message?: string;
};

type ConsumeRateLimit = (
  req: Request,
  options: WorkersRateLimitOptions,
) => Promise<boolean>;

export function resetWorkersRateLimits() {
  lastCleanupAt = 0;
}

function actorKey(req: Request, keyByIp = false) {
  if (!keyByIp && req.sekayiAccount?.id) {
    return `account:${req.sekayiAccount.id}`;
  }
  return `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;
}

function hashActor(scope: string, actor: string) {
  const rateLimitSecret = process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
  if (!rateLimitSecret || Buffer.byteLength(rateLimitSecret, "utf8") < 32) {
    throw new Error(
      "WORKERS_RATE_LIMIT_HMAC_SECRET must be configured with at least 32 bytes.",
    );
  }
  const purposeKey = createHmac("sha256", rateLimitSecret)
    .update("sekayi-workers-rate-limit-key-v1")
    .digest();
  return createHmac("sha256", purposeKey)
    .update(`${scope}\u0000${actor}`)
    .digest("hex");
}

async function cleanupExpiredBuckets(now: Date) {
  if (now.getTime() - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now.getTime();
  await db.execute(sql`
    WITH expired AS (
      SELECT id
      FROM workers_rate_limit_buckets
      WHERE expires_at < ${now}
      ORDER BY expires_at
      LIMIT ${CLEANUP_BATCH_SIZE}
    )
    DELETE FROM workers_rate_limit_buckets
    WHERE id IN (SELECT id FROM expired)
  `);
}

async function consumeWorkersRateLimit(
  req: Request,
  options: WorkersRateLimitOptions,
): Promise<boolean> {
  const nowMs = Date.now();
  const now = new Date(nowMs);
  const cutoff = nowMs - options.windowMs;
  const actorHash = hashActor(options.scope, actorKey(req, options.keyByIp));
  const appendedTimestamp = JSON.stringify([nowMs]);

  const activeCount = sql`
    (
      SELECT count(*)
      FROM jsonb_array_elements_text(${workersRateLimitBuckets.requestTimestamps}) AS t(timestamp)
      WHERE t.timestamp::bigint > ${cutoff}
    )
  `;
  const nextTimestamps = sql`
    (
      SELECT COALESCE(jsonb_agg(t.timestamp::bigint), '[]'::jsonb)
      FROM jsonb_array_elements_text(${workersRateLimitBuckets.requestTimestamps}) AS t(timestamp)
      WHERE t.timestamp::bigint > ${cutoff}
    ) || ${appendedTimestamp}::jsonb
  `;

  const [accepted] = await db
    .insert(workersRateLimitBuckets)
    .values({
      scope: options.scope,
      keyHash: actorHash,
      requestTimestamps: [nowMs],
      expiresAt: new Date(nowMs + options.windowMs),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [workersRateLimitBuckets.scope, workersRateLimitBuckets.keyHash],
      set: {
        requestTimestamps: nextTimestamps,
        expiresAt: new Date(nowMs + options.windowMs),
        updatedAt: now,
      },
      setWhere: sql`${activeCount} < ${options.maxRequests}`,
    })
    .returning({ id: workersRateLimitBuckets.id });

  try {
    await cleanupExpiredBuckets(now);
  } catch {
    // Expired-row cleanup is opportunistic; it must not alter the decision.
  }

  return Boolean(accepted);
}

export function createWorkersRateLimiter(
  options: WorkersRateLimitOptions,
  consume: ConsumeRateLimit = consumeWorkersRateLimit,
): RequestHandler {
  return async (req, res, next) => {
    try {
      const allowed = await consume(req, options);
      if (!allowed) {
      res.status(429).json({
        error: options.message || "Too many requests. Please wait a moment and try again.",
      });
      return;
    }
      next();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      req.log?.error({ code }, "Workers rate limit storage failed");
      res.status(503).json({
        error: "Rate limiting is temporarily unavailable. Please try again.",
      });
    }
  };
}
