import type { RequestHandler } from "express";

export const isJobsApiEnabled = (
  env: NodeJS.ProcessEnv = process.env,
): boolean => env.SEKAYI_JOBS_API_ENABLED === "true";

export function createJobsApiGate(
  enabled: () => boolean = () => isJobsApiEnabled(),
): RequestHandler {
  return (req, res, next) => {
    const path = req.path.toLowerCase();
    if (!path.startsWith("/jobs/") && path !== "/jobs") {
      next();
      return;
    }
    if (enabled()) {
      next();
      return;
    }
    res.status(404).json({ error: "Not found." });
  };
}

