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
