import type { Request, RequestHandler } from "express";

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 5000;

export function resetWorkersRateLimits() {
  buckets.clear();
}

function pruneBuckets(now: number, windowMs: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, entry] of buckets.entries()) {
    const active = entry.timestamps.filter((ts) => now - ts < windowMs);
    if (!active.length) {
      buckets.delete(key);
    } else {
      entry.timestamps = active;
    }
  }
}

function clientKey(req: Request, scope: string, keyByIp = false) {
  const actor = !keyByIp && req.sekayiAccount?.id
    ? `acct:${req.sekayiAccount.id}`
    : `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;
  return `${scope}:${actor}`;
}

export function createWorkersRateLimiter(options: {
  scope: string;
  maxRequests: number;
  windowMs: number;
  keyByIp?: boolean;
  message?: string;
}): RequestHandler {
  return (req, res, next) => {
    const now = Date.now();
    pruneBuckets(now, options.windowMs);
    const key = clientKey(req, options.scope, options.keyByIp);
    const entry = buckets.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < options.windowMs);

    if (entry.timestamps.length >= options.maxRequests) {
      res.status(429).json({
        error: options.message || "Too many requests. Please wait a moment and try again.",
      });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);
    next();
  };
}
