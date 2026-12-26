import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { expressRequest } from "./support/express-request";

const memory = vi.hoisted(() => ({
  rows: {} as Record<string, any[]>,
  writes: [] as any[],
  sessionChecks: 0,
  databaseSelects: 0,
  selectError: null as unknown,
}));

vi.mock("@clerk/express", () => ({ getAuth: () => ({ userId: "test-admin" }) }));
vi.mock("../src/lib/sekayiAccountAuth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/sekayiAccountAuth")>();
  return {
    ...actual,
    requireSekayiAccount: (req: any, _res: any, next: any) => {
      memory.sessionChecks += 1;
      req.sekayiAccount = { id: Number(req.header("x-test-account") || 1) };
      next();
    },
  };
});
vi.mock("../src/lib/bulkPhotoAdminAuth", () => ({
  requireBulkPhotoAdmin: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../src/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@workspace/db", () => {
  const table = (name: string) => new Proxy({ tableName: name }, {
    get(target, property: string) {
      return property === "tableName" ? target.tableName : { tableName: name, key: property };
    },
  });
  const names = [
    "jobsApplications", "jobsApplicationStatusHistory", "jobsAuditEvents",
    "jobsCandidateProfiles", "jobsEmployerProfiles", "jobsNotifications",
    "jobsVacancyModerationEvents", "jobsVacancies", "sekayiAccounts",
    "sekayiAccountRoles", "sekayiAccountSessions",
  ];
  const tables = Object.fromEntries(names.map((name) => [name, table(name)]));
  const value = (column: any, row: any) => column?.tableName ? row[column.key] : column;
  const matches = (condition: any, row: any): boolean => {
    if (!condition) return true;
    if (condition.kind === "eq") return value(condition.left, row) === condition.right;
    if (condition.kind === "and") return condition.conditions.every((item: any) => matches(item, row));
    return false;
  };
  const query = (operation: string, source?: any) => {
    let condition: any;
    let changes: any;
    const builder: any = {
      from(tableValue: any) { source = tableValue; return builder; },
      innerJoin() { return builder; },
      where(value: any) { condition = value; return builder; },
      orderBy() { return builder; },
      limit: async (count: number) => {
        if (memory.selectError) throw memory.selectError;
        return (memory.rows[source.tableName] || []).filter((row) => matches(condition, row)).slice(0, count);
      },
      set(value: any) { changes = value; return builder; },
      values(value: any) {
        changes = value;
        if (operation === "insert") {
          const entries = Array.isArray(changes) ? changes : [changes];
          memory.writes.push(...entries.map((entry) => ({ table: source.tableName, values: entry })));
        }
        return builder;
      },
      returning: async () => {
        if (operation === "update") {
          const rows = memory.rows[source.tableName] || [];
          const changed = rows.filter((row) => matches(condition, row));
          changed.forEach((row) => Object.assign(row, changes));
          return changed.map((row) => ({ ...row }));
        }
        if (operation === "insert") {
          const entries = Array.isArray(changes) ? changes : [changes];
          memory.writes.push(...entries.map((entry) => ({ table: source.tableName, values: entry })));
          return entries;
        }
        return [];
      },
      then(resolve: any, reject: any) {
        return Promise.resolve((memory.rows[source.tableName] || []).filter((row) => matches(condition, row)))
          .then(resolve, reject);
      },
    };
    return builder;
  };
  const db: any = {
    select: () => {
      memory.databaseSelects += 1;
      return query("select");
    },
    update: (source: any) => query("update", source),
    insert: (source: any) => query("insert", source),
    transaction: (callback: (tx: any) => unknown) => callback(db),
  };
  return { db, ...tables };
});
vi.mock("drizzle-orm", () => ({
  and: (...conditions: any[]) => ({ kind: "and", conditions }),
  desc: (value: any) => value,
  eq: (left: any, right: any) => ({ kind: "eq", left, right }),
  gt: (left: any, right: any) => ({ kind: "gt", left, right }),
  inArray: () => null,
  isNull: (value: any) => ({ kind: "isNull", value }),
  lt: (left: any, right: any) => ({ kind: "lt", left, right }),
}));

import jobsRouter from "../src/routes/jobs";
import featuresRouter from "../src/routes/features";
import { requireJobsEnabled, resolveJobsEnabled } from "../src/lib/jobsFeatureGate";
import { logger } from "../src/lib/logger";

function app() {
  const server = express();
  server.use((req: any, _res, next) => {
    req.id = 17;
    next();
  });
  server.use(express.json());
  server.use("/jobs", requireJobsEnabled);
  server.use(featuresRouter);
  server.use(jobsRouter);
  return server;
}

const candidate = { id: 8, accountId: 1 };
const application = {
  id: 10,
  publicId: "11111111-1111-4111-8111-111111111111",
  candidateId: candidate.id,
  contactShared: true,
  contactSharedAt: new Date("2026-01-01T00:00:00.000Z"),
};

afterEach(() => {
  vi.unstubAllEnvs();
  memory.rows = {};
  memory.writes = [];
  memory.sessionChecks = 0;
  memory.databaseSelects = 0;
  memory.selectError = null;
  vi.mocked(logger.error).mockClear();
});

beforeEach(() => {
  vi.stubEnv("SEKAYI_JOBS_ENABLED", "true");
});

const sameOriginHeaders = {
  host: "sekayi.test",
  origin: "https://sekayi.test",
  "x-forwarded-host": "sekayi.test",
  "x-forwarded-proto": "https",
  "sec-fetch-site": "same-origin",
};

describe("Jobs routes without PostgreSQL", () => {
  it("warns about invalid configuration without printing the value", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(resolveJobsEnabled("sensitive-invalid-setting")).toBe(false);
    expect(warning).toHaveBeenCalledWith(
      "Invalid SEKAYI_JOBS_ENABLED configuration; SekayiJobs remains disabled.",
    );
    expect(warning.mock.calls.flat().join(" ")).not.toContain("sensitive-invalid-setting");
  });

  it("accepts only the exact string true and fails closed for other configuration", () => {
    expect(resolveJobsEnabled("true")).toBe(true);
    expect(resolveJobsEnabled(undefined)).toBe(false);
    expect(resolveJobsEnabled("")).toBe(false);
    expect(resolveJobsEnabled("false")).toBe(false);
    expect(resolveJobsEnabled("TRUE")).toBe(false);
    expect(resolveJobsEnabled("yes")).toBe(false);
  });

  it("exposes feature availability without database or account-session work", async () => {
    const enabled = await expressRequest(app(), "GET", "/features");
    expect(enabled.status).toBe(200);
    expect(enabled.body).toEqual({ jobsEnabled: true });
    expect(enabled.headers["cache-control"]).toBe("no-store");

    vi.stubEnv("SEKAYI_JOBS_ENABLED", "false");
    const disabled = await expressRequest(app(), "GET", "/features");
    expect(disabled.body).toEqual({ jobsEnabled: false });
    expect(memory.databaseSelects).toBe(0);
    expect(memory.sessionChecks).toBe(0);
  });

  it("rejects disabled Jobs routes before authentication or database handlers", async () => {
    vi.stubEnv("SEKAYI_JOBS_ENABLED", "false");
    const response = await expressRequest(app(), "POST", "/jobs/me/vacancies", {});
    expect(response.status).toBe(503);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ error: "SekayiJobs is currently unavailable." });
    expect(memory.sessionChecks).toBe(0);
    expect(memory.databaseSelects).toBe(0);
    expect(memory.writes).toHaveLength(0);

    const publicRead = await expressRequest(app(), "GET", "/jobs/vacancies");
    expect(publicRead.status).toBe(503);
    expect(publicRead.headers["cache-control"]).toBe("no-store");
    expect(memory.databaseSelects).toBe(0);
  });

  it("logs only sanitized metadata for a Jobs handler failure and keeps the generic response", async () => {
    const privateMessage = "do-not-log-sensitive-database-message";
    const privateDetail = "do-not-log-private-detail";
    memory.selectError = Object.assign(new Error(privateMessage), {
      code: "42P01",
      detail: privateDetail,
      query: "SELECT private candidate data",
    });

    const response = await expressRequest(app(), "GET", "/jobs/vacancies");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: "SekayiJobs is temporarily unavailable." });
    expect(logger.error).toHaveBeenCalledExactlyOnceWith({
      requestId: 17,
      route: "jobs.fail",
      errorType: "Error",
      sqlState: "42P01",
    }, "Jobs handler failed");
    const logged = JSON.stringify(vi.mocked(logger.error).mock.calls);
    expect(logged).not.toContain(privateMessage);
    expect(logged).not.toContain(privateDetail);
    expect(logged).not.toContain("SELECT private candidate data");
    expect(response.bytes.toString()).not.toContain(privateMessage);
    expect(response.bytes.toString()).not.toContain(privateDetail);
  });

  it("omits an invalid SQLSTATE and untrusted request ID from sanitized logs", async () => {
    memory.selectError = Object.assign(new Error("private"), {
      code: "secret-token-not-sqlstate",
    });
    const server = express();
    server.use((req: any, _res, next) => {
      req.id = "secret-token-not-a-request-id";
      next();
    });
    server.use(express.json());
    server.use(featuresRouter);
    server.use(jobsRouter);

    const response = await expressRequest(server, "GET", "/jobs/vacancies");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: "SekayiJobs is temporarily unavailable." });
    expect(logger.error).toHaveBeenCalledExactlyOnceWith({
      route: "jobs.fail",
      errorType: "Error",
    }, "Jobs handler failed");
    const logged = JSON.stringify(vi.mocked(logger.error).mock.calls);
    expect(logged).not.toContain("secret-token-not");
    expect(logged).not.toContain("private");
    expect(response.bytes.toString()).not.toContain("private");
  });

  it("keeps sibling Market and Workers paths outside the Jobs-only gate", async () => {
    vi.stubEnv("SEKAYI_JOBS_ENABLED", "false");
    const server = express();
    server.get("/products", (_req, res) => res.json({ available: true }));
    server.get("/workers/providers", (_req, res) => res.json({ available: true }));
    server.use("/jobs", requireJobsEnabled);
    server.use(featuresRouter);
    server.use(jobsRouter);

    expect((await expressRequest(server, "GET", "/products")).status).toBe(200);
    expect((await expressRequest(server, "GET", "/workers/providers")).status).toBe(200);
  });

  it("lets enabled public vacancy discovery pass the application-level feature gate", async () => {
    const response = await expressRequest(app(), "GET", "/jobs/vacancies");
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
    expect(memory.databaseSelects).toBe(1);
  });

  it("keeps authenticated Jobs routes available when explicitly enabled", async () => {
    const response = await expressRequest(app(), "GET", "/jobs/me/employer");
    expect(response.status).toBe(200);
    expect(memory.sessionChecks).toBe(1);
  });

  it("lets only the application owner revoke contact sharing and records the decision", async () => {
    memory.rows.jobsCandidateProfiles = [candidate];
    memory.rows.jobsApplications = [{ ...application }];
    const response = await expressRequest(
      app(),
      "PATCH",
      `/jobs/me/applications/${application.publicId}/contact-consent`,
      {},
      sameOriginHeaders,
    );
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: application.publicId, contactShared: false });
    expect(memory.rows.jobsApplications[0]).toMatchObject({ contactShared: false, contactSharedAt: null });
    expect(memory.writes).toContainEqual(expect.objectContaining({
      table: "jobsAuditEvents",
      values: expect.objectContaining({ action: "application_contact_consent_revoked" }),
    }));
    expect(memory.writes.some((write) => write.table === "jobsApplicationStatusHistory")).toBe(false);

    memory.rows.jobsApplications = [{ ...application }];
    const denied = await expressRequest(
      app(),
      "PATCH",
      `/jobs/me/applications/${application.publicId}/contact-consent`,
      {},
      { ...sameOriginHeaders, "x-test-account": "2" },
    );
    expect(denied.status).toBe(404);
    expect(memory.rows.jobsApplications[0].contactShared).toBe(true);
  });

  it("rejects invalid lifecycle changes and enforces employer ownership", async () => {
    const publicId = "22222222-2222-4222-8222-222222222222";
    memory.rows.jobsEmployerProfiles = [{ id: 4, accountId: 1 }];
    memory.rows.jobsVacancies = [{ id: 5, publicId, employerId: 4, status: "published", publishedAt: null }];
    const paused = await expressRequest(app(), "PATCH", `/jobs/me/vacancies/${publicId}/lifecycle`, { action: "pause" }, sameOriginHeaders);
    expect(paused.status).toBe(200);
    expect(memory.sessionChecks).toBe(1);
    expect(memory.rows.jobsVacancies[0].status).toBe("paused");
    expect(memory.writes).toContainEqual(expect.objectContaining({
      table: "jobsAuditEvents",
      values: expect.objectContaining({ action: "vacancy_pause" }),
    }));

    const invalid = await expressRequest(app(), "PATCH", `/jobs/me/vacancies/${publicId}/lifecycle`, { action: "pause" }, sameOriginHeaders);
    expect(invalid.status).toBe(409);
    const otherOwner = await expressRequest(app(), "PATCH", `/jobs/me/vacancies/${publicId}/lifecycle`, { action: "close" }, { ...sameOriginHeaders, "x-test-account": "2" });
    expect(otherOwner.status).toBe(404);
  });

  it("rejects cross-origin mutations before checking the Sekayi account session", async () => {
    const publicId = "33333333-3333-4333-8333-333333333333";
    memory.rows.jobsEmployerProfiles = [{ id: 4, accountId: 1 }];
    memory.rows.jobsVacancies = [{ id: 5, publicId, employerId: 4, status: "published", publishedAt: null }];

    const response = await expressRequest(
      app(),
      "PATCH",
      `/jobs/me/vacancies/${publicId}/lifecycle`,
      { action: "pause" },
      {
        ...sameOriginHeaders,
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
        cookie: "sekayi_account_session=present",
      },
    );

    expect(response.status).toBe(403);
    expect(memory.sessionChecks).toBe(0);
    expect(memory.writes).toHaveLength(0);
    expect(memory.rows.jobsVacancies[0].status).toBe("published");
  });
});
