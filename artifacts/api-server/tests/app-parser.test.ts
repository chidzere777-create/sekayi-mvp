import { gzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { expressRequest } from "./support/express-request";

vi.mock("pino-http", () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../src/lib/logger", () => ({ logger: {} }));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (req: any, _res: unknown, next: () => void) => {
    req.clerkMiddlewareReached = true;
    next();
  },
}));
vi.mock("@clerk/shared/keys", () => ({
  publishableKeyFromHost: () => "test-publishable-key",
}));
vi.mock("../src/routes", () => ({
  default: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../src/routes/bulkListings", () => ({
  default: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../src/middlewares/clerkProxyMiddleware", () => ({
  CLERK_PROXY_PATH: "/__clerk",
  clerkProxyMiddleware: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  getClerkProxyHost: () => null,
}));

import { createApp } from "../src/app";

function compressedRequest(app: express.Express, body: Buffer) {
  const req: any = Readable.from([body]);
  req.method = "POST";
  req.url = "/parser-regression";
  req.headers = {
    "content-type": "application/json",
    "content-encoding": "gzip",
    "content-length": String(body.length),
    host: "sekayi.test",
  };
  req.socket = { remoteAddress: "127.0.0.1" };
  const res = new ServerResponse(req);
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    res.write = ((chunk: any) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    }) as typeof res.write;
    res.end = ((chunk?: any) => {
      if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const bytes = Buffer.concat(chunks);
      resolve({
        status: res.statusCode,
        body: String(res.getHeader("content-type")).includes("application/json")
          ? JSON.parse(bytes.toString("utf8"))
          : undefined,
      });
      return res;
    }) as typeof res.end;
    app.handle(req, res, (error?: unknown) => reject(error ?? new Error("Unhandled Express request")));
  });
}

describe("API body parser compatibility", () => {
  afterEach(() => {
    delete process.env.SEKAYI_WORKERS_DISABLED;
  });

  it("rejects or safely handles malformed compressed input and keeps the app responsive", async () => {
    const app = createApp();
    app.post("/parser-regression", (req: any, res) => {
      res.json({ parsed: req.body, clerkMiddlewareReached: req.clerkMiddlewareReached });
    });
    app.get("/parser-health", (_req, res) => res.sendStatus(204));
    app.use((error: unknown, _req: unknown, res: any, _next: unknown) => {
      res.status(400).json({ error: "Malformed compressed body." });
    });

    const malformed = Buffer.concat([
      gzipSync(Buffer.from(JSON.stringify({ probe: "safe" }))),
      Buffer.from("trailing-bytes"),
    ]);
    const rejected = await compressedRequest(app, malformed);
    expect(rejected.status).toBeLessThan(500);

    const healthy = await expressRequest(app, "GET", "/parser-health");
    expect(healthy.status).toBe(204);
  });

  it("keeps parsed API bodies available after Clerk middleware", async () => {
    const app = createApp();
    app.post("/parser-regression", (req: any, res) => {
      res.json({ parsed: req.body, clerkMiddlewareReached: req.clerkMiddlewareReached });
    });

    const response = await expressRequest(app, "POST", "/parser-regression", { ok: true });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      parsed: { ok: true },
      clerkMiddlewareReached: true,
    });
  });
});
