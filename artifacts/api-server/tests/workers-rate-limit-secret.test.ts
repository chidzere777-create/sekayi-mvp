import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createWorkersRateLimiter } from "../src/lib/workersRateLimit";
import { expressRequest } from "./support/express-request";

const originalSecret = process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;

afterEach(() => {
  if (originalSecret === undefined) {
    delete process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
  } else {
    process.env.WORKERS_RATE_LIMIT_HMAC_SECRET = originalSecret;
  }
});

describe("Workers rate-limit HMAC secret", () => {
  it("fails closed when the dedicated secret is missing", async () => {
    delete process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
    const app = express();
    app.post(
      "/limited",
      createWorkersRateLimiter({ scope: "secret-test", maxRequests: 1, windowMs: 60_000 }),
      (_req, res) => res.sendStatus(204),
    );

    const response = await expressRequest(app, "POST", "/limited");
    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/rate limiting is temporarily unavailable/i);
  });

  it("fails closed when the dedicated secret is shorter than 32 bytes", async () => {
    process.env.WORKERS_RATE_LIMIT_HMAC_SECRET = "too-short";
    const app = express();
    app.post(
      "/limited",
      createWorkersRateLimiter({ scope: "secret-test", maxRequests: 1, windowMs: 60_000 }),
      (_req, res) => res.sendStatus(204),
    );

    const response = await expressRequest(app, "POST", "/limited");
    expect(response.status).toBe(503);
  });
});
