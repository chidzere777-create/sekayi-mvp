import type { RequestHandler } from "express";

let invalidConfigurationWarningShown = false;

export function resolveJobsEnabled(value: string | undefined): boolean {
  if (value === "true") return true;
  if (value === undefined || value === "" || value === "false") return false;

  if (!invalidConfigurationWarningShown) {
    console.warn("Invalid SEKAYI_JOBS_ENABLED configuration; SekayiJobs remains disabled.");
    invalidConfigurationWarningShown = true;
  }
  return false;
}

export function areJobsEnabled(): boolean {
  return resolveJobsEnabled(process.env.SEKAYI_JOBS_ENABLED);
}

export const requireJobsEnabled: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!areJobsEnabled()) {
    return res.status(503).json({ error: "SekayiJobs is currently unavailable." });
  }
  return next();
};
