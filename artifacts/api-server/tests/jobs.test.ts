import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { ApplyToJobsVacancyBody } from "@workspace/api-zod";
import { canTransitionJobsApplication, formatEmployerApplication } from "../src/lib/jobsDomain";
import { createJobsApiGate, isJobsApiEnabled } from "../src/lib/jobsApiGate";
import { expressRequest } from "./support/express-request";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  authUserId: null as string | null,
  emails: [] as Array<{ emailAddress: string; verification: { status: string } }>,
  table: () => new Proxy({}, { get: (_target, key) => ({ name: String(key) }) }),
}));

vi.mock("@workspace/db", () => ({
  db: { select: mocks.select },
  jobsApplications: mocks.table(),
  jobsApplicationStatusHistory: mocks.table(),
  jobsAuditEvents: mocks.table(),
  jobsCandidateProfiles: mocks.table(),
  jobsEmployerProfiles: mocks.table(),
  jobsNotifications: mocks.table(),
  jobsVacancyModerationEvents: mocks.table(),
  jobsVacancies: mocks.table(),
}));
vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => args,
  desc: (arg: unknown) => arg,
  eq: (...args: unknown[]) => args,
}));
vi.mock("../src/lib/sekayiAccountAuth", () => ({
  requireSameOriginWorkersRequest: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireSekayiAccount: (req: any, _res: unknown, next: () => void) => {
    req.sekayiAccount = { id: 12, publicId: "account-test", roles: ["customer"] };
    next();
  },
}));
vi.mock("@clerk/express", () => ({
  getAuth: () => ({ userId: mocks.authUserId }),
  clerkClient: {
    users: {
      getUser: async () => ({ emailAddresses: mocks.emails }),
    },
  },
}));

import jobsRouter from "../src/routes/jobs";

function app() {
  const server = express();
  server.use(express.json());
  server.use(jobsRouter);
  return server;
}

function gatedApp() {
  const server = express();
  server.use(express.json());
  server.use(createJobsApiGate());
  server.use(jobsRouter);
  return server;
}

describe("SekayiJobs API contract and public privacy", () => {
  beforeEach(() => mocks.select.mockReset());

  it("requires an explicit per-application contact-sharing choice", () => {
    expect(ApplyToJobsVacancyBody.safeParse({ coverNote: "Interested" }).success).toBe(false);
    expect(ApplyToJobsVacancyBody.parse({ coverNote: "Interested", shareContactDetails: false }).shareContactDetails).toBe(false);
  });

  it("only includes candidate contact details for an opted-in application", () => {
    const privateResult = formatEmployerApplication({
      id: "application-1", candidateName: "Candidate", contactShared: false,
      email: "private@example.invalid", phone: "+263000000000",
    });
    expect(privateResult).toMatchObject({ candidateName: "Candidate", contact: null });
    expect(privateResult).not.toHaveProperty("email");
    expect(privateResult).not.toHaveProperty("phone");

    const sharedResult = formatEmployerApplication({
      id: "application-2", contactShared: true,
      email: "candidate@example.invalid", phone: "+263111111111",
    });
    expect(sharedResult.contact).toEqual({ email: "candidate@example.invalid", phone: "+263111111111" });
  });

  it("allows only the supported employer application transitions", () => {
    expect(canTransitionJobsApplication("submitted", "under_review")).toBe(true);
    expect(canTransitionJobsApplication("submitted", "hired")).toBe(false);
    expect(canTransitionJobsApplication("withdrawn", "offered")).toBe(false);
  });

  it("blocks every Jobs endpoint by default before route handlers or database access", async () => {
    const previousFlag = process.env.SEKAYI_JOBS_API_ENABLED;
    delete process.env.SEKAYI_JOBS_API_ENABLED;
    try {
      expect(isJobsApiEnabled({})).toBe(false);
      const server = gatedApp();
      for (const [method, path] of [
        ["GET", "/jobs/vacancies"],
        ["GET", "/jobs/admin/access"],
        ["POST", "/jobs/me/employer"],
      ] as const) {
        const response = await expressRequest(server, method, path);
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Not found." });
      }
      expect(mocks.select).not.toHaveBeenCalled();
    } finally {
      if (previousFlag === undefined) delete process.env.SEKAYI_JOBS_API_ENABLED;
      else process.env.SEKAYI_JOBS_API_ENABLED = previousFlag;
    }
  });

  it("requires the exact true value to enable the Jobs API", () => {
    expect(isJobsApiEnabled({ SEKAYI_JOBS_API_ENABLED: "true" })).toBe(true);
    expect(isJobsApiEnabled({ SEKAYI_JOBS_API_ENABLED: "1" })).toBe(false);
    expect(isJobsApiEnabled({ SEKAYI_JOBS_API_ENABLED: "TRUE" })).toBe(false);
  });

  it("projects only public vacancy fields and rejects access to the Jobs admin queue", async () => {
    const rows = [{
      id: "public-vacancy-id",
      title: "Office administrator",
      employer: "Example employer",
      employmentType: "full_time",
      workplaceType: "onsite",
      description: "Real employer-supplied vacancy description.",
      salaryMin: null,
      salaryMax: null,
    }];
    const query: any = {
      from() { return this; },
      innerJoin() { return this; },
      where() { return this; },
      orderBy() { return this; },
      limit: async () => rows,
    };
    mocks.select.mockReturnValue(query);
    const response = await expressRequest(app(), "GET", "/jobs/vacancies");
    expect(response.status).toBe(200);
    expect(response.body).toEqual(rows);
    const projection = mocks.select.mock.calls[0][0];
    expect(Object.keys(projection)).not.toContain("privateEmail");
    expect(Object.keys(projection)).not.toContain("privatePhone");
    const invalidId = await expressRequest(app(), "GET", "/jobs/vacancies/not-a-uuid");
    expect(invalidId.status).toBe(400);

    mocks.authUserId = "jobs-admin-test-user";
    mocks.emails = [{ emailAddress: "admin@example.invalid", verification: { status: "verified" } }];
    delete process.env.SEKAYI_ADMIN_EMAILS;
    const denied = await expressRequest(app(), "GET", "/jobs/admin/access");
    expect(denied.status).toBe(403);
    process.env.SEKAYI_ADMIN_EMAILS = "admin@example.invalid";
    const allowed = await expressRequest(app(), "GET", "/jobs/admin/access");
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ authorized: true });
    mocks.authUserId = "jobs-unverified-user";
    mocks.emails = [{ emailAddress: "admin@example.invalid", verification: { status: "unverified" } }];
    const unverified = await expressRequest(app(), "GET", "/jobs/admin/access");
    expect(unverified.status).toBe(403);
    const queueDenied = await expressRequest(app(), "GET", "/jobs/admin/vacancies");
    expect(queueDenied.status).toBe(403);
    delete process.env.SEKAYI_ADMIN_EMAILS;
  });
});
