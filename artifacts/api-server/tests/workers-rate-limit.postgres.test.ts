import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { and, eq } from "drizzle-orm";
import { db, workersRateLimitBuckets } from "@workspace/db";
import { createWorkersRateLimiter, resetWorkersRateLimits } from "../src/lib/workersRateLimit";
import { expressRequest } from "./support/express-request";

const postgresEnabled = process.env.WORKERS_RATE_LIMIT_POSTGRES === "1";
const testScopes = new Set<string>();
const originalRateLimitSecret = process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;

describe.skipIf(!postgresEnabled)("Workers PostgreSQL rate limiter", () => {
  beforeAll(() => {
    process.env.WORKERS_RATE_LIMIT_HMAC_SECRET ||= "workers-rate-limit-test-secret-32-bytes-minimum";
  });

  afterEach(async () => {
    for (const scope of testScopes) {
      await db.delete(workersRateLimitBuckets).where(eq(workersRateLimitBuckets.scope, scope));
    }
    testScopes.clear();
    resetWorkersRateLimits();
  });

  afterAll(() => {
    if (originalRateLimitSecret === undefined) {
      delete process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
    } else {
      process.env.WORKERS_RATE_LIMIT_HMAC_SECRET = originalRateLimitSecret;
    }
  });

  it("enforces a sliding window across concurrent requests and new limiter instances", async () => {
    const scope = `workers-rate-limit-test-${randomUUID()}`;
    testScopes.add(scope);
    const options = { scope, maxRequests: 3, windowMs: 60_000, keyByIp: true };
    const firstInstance = express();
    firstInstance.set("trust proxy", 1);
    firstInstance.post(
      "/attempt",
      createWorkersRateLimiter(options),
      (_req, res) => res.sendStatus(204),
    );

    const attempts = await Promise.all(
      Array.from({ length: 8 }, () => expressRequest(firstInstance, "POST", "/attempt")),
    );
    expect(attempts.filter((response) => response.status === 204)).toHaveLength(3);
    expect(attempts.filter((response) => response.status === 429)).toHaveLength(5);

    resetWorkersRateLimits();
    const secondInstance = express();
    secondInstance.set("trust proxy", 1);
    secondInstance.post(
      "/attempt",
      createWorkersRateLimiter(options),
      (_req, res) => res.sendStatus(204),
    );
    const afterRestart = await expressRequest(secondInstance, "POST", "/attempt");
    expect(afterRestart.status).toBe(429);

    const [stored] = await db
      .select()
      .from(workersRateLimitBuckets)
      .where(eq(workersRateLimitBuckets.scope, scope));
    expect(stored).toBeDefined();
    expect(stored.keyHash).not.toBe("127.0.0.1");
    expect(JSON.stringify(stored)).not.toContain("127.0.0.1");
    expect(stored.requestTimestamps).toHaveLength(3);
  });
});
