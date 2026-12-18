import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { db } from "@workspace/db";
import {
  CreateQuoteBody,
  CreateReviewBody,
  CreateServiceRequestBody,
  CreateVerificationCaseBody,
  deriveVerificationStatus,
  formatPublicProvider,
  MAX_REQUEST_RECIPIENTS,
  PROVIDER_OWNER_TRANSITIONS,
} from "../src/lib/workersDomain";
import { createWorkersRateLimiter, resetWorkersRateLimits } from "../src/lib/workersRateLimit";
import {
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
} from "../src/lib/sekayiAccountAuth";
import { expressRequest } from "./support/express-request";

vi.mock("drizzle-orm", () => ({
  and: (...values: unknown[]) => values,
  asc: (...values: unknown[]) => values,
  desc: (...values: unknown[]) => values,
  eq: (...values: unknown[]) => values,
  gt: (...values: unknown[]) => values,
  inArray: (...values: unknown[]) => values,
  isNull: (...values: unknown[]) => values,
  lt: (...values: unknown[]) => values,
  ne: (...values: unknown[]) => values,
  sql: (...values: unknown[]) => values,
}));

vi.mock("../src/lib/workersReferenceData", () => ({
  ensureWorkersReferenceData: vi.fn(async () => undefined),
}));

// Mock @workspace/db before importing workers router so unit tests stay DB-free.
vi.mock("@workspace/db", () => ({
  db: {},
  sekayiAccounts: {},
  sekayiAccountRoles: {},
  sekayiAccountSessions: {},
  sekayiAccountRecoveryCodes: {},
  sekayiIdentityLinks: {},
  workersCategories: {},
  workersSubcategories: {},
  workersLocations: {},
  workersProviders: {},
  workersProviderSkills: {},
  workersProviderServiceAreas: {},
  workersVerificationCases: {},
  workersVerificationEvidence: {},
  workersAuditEvents: {},
  workersServiceRequests: {},
  workersRequestRecipients: {},
  workersQuotes: {},
  workersQuoteItems: {},
  workersBookings: {},
  workersReviews: {},
  workersNotifications: {},
}));

import workersRouter from "../src/routes/workers";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use(workersRouter);
  return app;
}

afterEach(() => {
  delete process.env.SEKAYI_WORKERS_DISABLED;
  delete process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED;
  (db as any).select = undefined;
  (db as any).update = undefined;
  (db as any).transaction = undefined;
  resetWorkersRateLimits();
});

describe("SekayiWorkers domain rules and privacy", () => {
  it("enforces the maximum of 5 recipient providers on service requests", () => {
    const valid = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: ["p1", "p2", "p3", "p4", "p5"],
    });
    expect(valid.success).toBe(true);
    expect(MAX_REQUEST_RECIPIENTS).toBe(5);

    const tooMany = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: ["p1", "p2", "p3", "p4", "p5", "p6"],
    });
    expect(tooMany.success).toBe(false);

    const empty = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: [],
    });
    expect(empty.success).toBe(false);
  });

  it("validates quote currencies and nonnegative amounts, and review ratings 1-5", () => {
    expect(
      CreateQuoteBody.safeParse({
        summary: "Full diagnostics and fuse replacement",
        amount: 45,
        currencyCode: "USD",
      }).success,
    ).toBe(true);

    expect(
      CreateQuoteBody.safeParse({
        summary: "Invalid currency",
        amount: 45,
        currencyCode: "BTC",
      }).success,
    ).toBe(false);

    expect(
      CreateQuoteBody.safeParse({
        summary: "Negative quote",
        amount: -10,
        currencyCode: "USD",
      }).success,
    ).toBe(false);

    expect(CreateReviewBody.safeParse({ rating: 5, comment: "Prompt and tidy" }).success).toBe(true);
    expect(CreateReviewBody.safeParse({ rating: 0 }).success).toBe(false);
    expect(CreateReviewBody.safeParse({ rating: 6 }).success).toBe(false);
  });

  it("derives verification badges strictly from verified checks and never exposes private fields", () => {
    expect(deriveVerificationStatus("draft", [])).toBeNull();
    expect(deriveVerificationStatus("published", [])).toBe("registered");
    expect(deriveVerificationStatus("published", ["identity"])).toBe("identity-verified");
    expect(deriveVerificationStatus("published", ["identity", "professional"])).toBe(
      "profession-verified",
    );

    const formatted = formatPublicProvider({
      provider: {
        id: 7,
        publicId: "11111111-1111-4111-8111-111111111111",
        providerType: "individual",
        publicName: "Tinashe Solar",
        businessName: null,
        introduction: "Solar and electrical installations.",
        businessInformation: "",
        availability: "Mon-Sat",
        deliveryModes: ["Travels to customers"],
        qualifications: ["Class 1 Electrician"],
        status: "published",
      },
      generalLocationName: "Harare",
      skills: [
        {
          categoryId: "electrical-solar",
          categoryName: "Electrical & Solar",
          subcategory: null,
          serviceName: "Solar inverter setup",
          experienceYears: 7,
        },
      ],
      serviceAreas: [
        { locationId: 3, slug: "harare", name: "Harare", coverageType: "primary" },
        { locationId: 4, slug: "avondale", name: "Avondale", coverageType: "serves" },
      ],
      verifiedCheckTypes: [],
      reviewSummary: { count: 0, averageRating: null },
    });

    expect(formatted.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(formatted.verificationStatus).toBe("registered");
    expect(formatted.experience).toBe(7);
    expect("privatePhone" in formatted).toBe(false);
    expect("privateEmail" in formatted).toBe(false);
    expect("ownerAccountId" in formatted).toBe(false);
  });

  it("blocks owner self-publication transitions", () => {
    expect(PROVIDER_OWNER_TRANSITIONS.draft).toEqual(["pending_review"]);
    expect(PROVIDER_OWNER_TRANSITIONS.draft).not.toContain("published");
  });

  it("does not accept verification evidence until secure storage is approved", () => {
    expect(CreateVerificationCaseBody.safeParse({ checkType: "identity" }).success).toBe(true);
    expect(
      CreateVerificationCaseBody.safeParse({
        checkType: "identity",
        evidence: [{ storageReference: "private/object/key", evidenceType: "national-id" }],
      }).success,
    ).toBe(false);
  });
});

describe("SekayiWorkers router auth & rollback gate", () => {
  it("requires a verified Sekayi account session for private Stage 3C endpoints", async () => {
    const app = buildApp();
    const privateRoutes: Array<[string, string]> = [
      ["GET", "/workers/account/me"],
      ["GET", "/workers/me/provider"],
      ["POST", "/workers/me/provider"],
      ["GET", "/workers/me/notifications"],
    ];

    for (const [method, path] of privateRoutes) {
      const response = await expressRequest(app, method, path, {}, {
        host: "localhost",
        origin: "http://localhost",
      });
      expect(response.status).toBe(401);
    }
  });

  it("keeps Stage 3D routes disabled by default and allows them to reach auth when enabled", async () => {
    const app = buildApp();
    const disabled = await expressRequest(app, "GET", "/workers/me/service-requests");
    expect(disabled.status).toBe(503);
    expect((await expressRequest(app, "GET", "/workers/config")).body.transactionsEnabled).toBe(false);

    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const enabled = await expressRequest(app, "GET", "/workers/me/service-requests", {});
    expect(enabled.status).toBe(401);

    const config = await expressRequest(app, "GET", "/workers/config");
    expect(config.body.transactionsEnabled).toBe(true);
  });

  it("rejects public provider lookup by numeric internal ID", async () => {
    const app = buildApp();
    const response = await expressRequest(app, "GET", "/workers/providers/123");
    expect(response.status).toBe(404);
  });

  it("enforces same-origin requests and rejects missing or cross-site origins", async () => {
    const app = express();
    app.post("/guarded", requireSameOriginWorkersRequest, (_req, res) => res.sendStatus(204));

    const missing = await expressRequest(app, "POST", "/guarded");
    expect(missing.status).toBe(403);
    const crossSite = await expressRequest(app, "POST", "/guarded", {}, {
      host: "sekayi.test",
      origin: "https://attacker.test",
      "sec-fetch-site": "cross-site",
    });
    expect(crossSite.status).toBe(403);
    const valid = await expressRequest(app, "POST", "/guarded", {}, {
      host: "sekayi.test",
      "x-forwarded-proto": "https",
      origin: "https://sekayi.test",
      "sec-fetch-site": "same-origin",
    });
    expect(valid.status).toBe(204);
  });

  it("returns 401 for expired or revoked sessions", async () => {
    const app = express();
    app.use((req: any, _res, next) => {
      req.log = { error: vi.fn() };
      next();
    });
    app.get("/private", requireSekayiAccount, (_req, res) => res.sendStatus(204));

    for (const invalidSession of ["expired", "revoked"]) {
      let queryCount = 0;
      (db as any).select = vi.fn(() => {
        queryCount += 1;
        const rows = invalidSession === "expired" || invalidSession === "revoked"
          ? []
          : [{ sessionId: 2, id: 1, publicId: "account-1" }];
        return {
          from() { return this; },
          innerJoin() { return this; },
          where() { return this; },
          limit: async () => rows,
          then(resolve: any, reject: any) {
            return Promise.resolve(queryCount === 1 ? rows : []).then(resolve, reject);
          },
        };
      });
      const response = await expressRequest(app, "GET", "/private", undefined, {
        cookie: "sekayi_account_session=opaque",
      });
      expect(response.status).toBe(401);
    }
    (db as any).select = undefined;
  });

  it("does not expose a provider profile when the authenticated account does not own one", async () => {
    const app = buildApp();
    let queryCount = 0;
    (db as any).select = vi.fn(() => {
      queryCount += 1;
      const rows = queryCount === 1
        ? [{ sessionId: 2, id: 1, publicId: "account-1" }]
        : queryCount === 2
          ? [{ role: "customer" }]
          : [];
      return {
        from() { return this; },
        innerJoin() { return this; },
        where() { return this; },
        limit: async () => rows,
        then(resolve: any, reject: any) {
          return Promise.resolve(rows).then(resolve, reject);
        },
      };
    });
    (db as any).update = () => ({
      set: () => ({ where: async () => [] }),
    });

    const response = await expressRequest(
      app,
      "GET",
      "/workers/me/provider?ownerAccountId=999",
      undefined,
      { cookie: "sekayi_account_session=opaque" },
    );
    expect(response.status).toBe(404);
    expect(response.body.error).toMatch(/no provider profile exists/i);
  });

  it("limits repeated writes and rejects replayed recovery codes", async () => {
    const limitedApp = express();
    const limiter = createWorkersRateLimiter({
      scope: "workers-test",
      maxRequests: 1,
      windowMs: 60_000,
    });
    limitedApp.post("/limited", limiter, (_req, res) => res.sendStatus(204));
    expect((await expressRequest(limitedApp, "POST", "/limited")).status).toBe(204);
    expect((await expressRequest(limitedApp, "POST", "/limited")).status).toBe(429);

    const app = buildApp();
    (db as any).transaction = async (callback: any) => callback({
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [],
          }),
        }),
      }),
    });
    const replay = await expressRequest(
      app,
      "POST",
      "/workers/account/recover",
      { recoveryCode: "already-used-recovery-code-123456" },
      { host: "localhost", origin: "http://localhost" },
    );
    expect(replay.status).toBe(401);
    (db as any).transaction = undefined;
    (db as any).select = undefined;
  });

  it("requires Clerk administrator authentication for review endpoints", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const app = buildApp();
    const response = await expressRequest(app, "PATCH", "/workers/admin/reviews/1", {
      status: "hidden",
    });
    expect(response.status).toBe(401);
  });

  it("supports clean feature-flag rollback via SEKAYI_WORKERS_DISABLED without touching Market", async () => {
    process.env.SEKAYI_WORKERS_DISABLED = "true";
    const app = buildApp();
    const response = await expressRequest(app, "GET", "/workers/providers");
    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/disabled/i);
  });
});
