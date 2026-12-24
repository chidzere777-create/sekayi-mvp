import { describe, expect, it } from "vitest";
import {
  canTransitionJobsApplication,
  formatEmployerApplication,
  nextJobsVacancyStatus,
} from "../src/lib/jobsDomain";

describe("SekayiJobs consent and lifecycle rules", () => {
  it("omits candidate contact unless the application currently has consent", () => {
    const row = {
      id: "application-1",
      email: "candidate@example.test",
      phone: "000",
      contactShared: false,
    };
    expect(formatEmployerApplication(row)).toEqual({
      id: "application-1",
      contactShared: false,
      contact: null,
    });
    expect(formatEmployerApplication({ ...row, contactShared: true }).contact).toEqual({
      email: "candidate@example.test",
      phone: "000",
    });
    expect(formatEmployerApplication({ ...row, contactShared: false }).contact).toBeNull();
  });

  it("allows only published/paused vacancy lifecycle transitions", () => {
    expect(nextJobsVacancyStatus("published", "pause")).toBe("paused");
    expect(nextJobsVacancyStatus("published", "close")).toBe("closed");
    expect(nextJobsVacancyStatus("paused", "resume")).toBe("published");
    expect(nextJobsVacancyStatus("paused", "close")).toBe("closed");
    for (const status of ["draft", "pending_review", "rejected", "closed"]) {
      for (const action of ["pause", "resume", "close"]) {
        expect(nextJobsVacancyStatus(status, action)).toBeNull();
      }
    }
    expect(nextJobsVacancyStatus("published", "resume")).toBeNull();
    expect(nextJobsVacancyStatus("paused", "pause")).toBeNull();
  });

  it("retains the permitted employer application status transitions", () => {
    expect(canTransitionJobsApplication("submitted", "under_review")).toBe(true);
    expect(canTransitionJobsApplication("under_review", "shortlisted")).toBe(true);
    expect(canTransitionJobsApplication("hired", "submitted")).toBe(false);
    expect(canTransitionJobsApplication("withdrawn", "under_review")).toBe(false);
  });
});
