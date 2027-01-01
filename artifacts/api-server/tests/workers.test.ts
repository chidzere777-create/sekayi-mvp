import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import {
  db,
  workersAuditEvents,
  workersBookings,
  workersNotifications,
  workersProviders,
  workersProviderSkills,
  workersQuotes,
  workersRequestRecipients,
} from "@workspace/db";
import {
  CreateQuoteBody,
  CreateProviderBody,
  CreateReviewBody,
  CreateServiceRequestBody,
  CreateVerificationCaseBody,
  ReplaceServiceAreasBody,
  ReplaceSkillsBody,
  UpdateProviderBody,
  deriveVerificationStatus,
  formatPublicProvider,
  matchesPublicProviderSearch,
  MAX_REQUEST_RECIPIENTS,
  PROVIDER_OWNER_TRANSITIONS,
} from "../src/lib/workersDomain";
import {
  AdminDisputeDecisionBody,
  canOpenDispute,
  CreateDisputeBody,
  getProviderResponseDueAt,
  isDisputeTerminal,
  nextStatusAfterParticipantMessage,
} from "../src/lib/workersDisputeDomain";
import {
  createWorkersRateLimiter,
  resetWorkersRateLimits,
  setWorkersRateLimitUnavailableForTests,
} from "../src/lib/workersRateLimit";
import {
  requireSameOriginWorkersRequest,
  hashSessionToken,
  requireSekayiAccount,
} from "../src/lib/sekayiAccountAuth";
import { expressRequest } from "./support/express-request";

vi.mock("drizzle-orm", () => ({
  and: (...values: unknown[]) => values,
  asc: (...values: unknown[]) => values,
  count: () => ({ kind: "count" }),
  desc: (...values: unknown[]) => values,
  eq: (...values: unknown[]) => values,
  gt: (...values: unknown[]) => values,
  inArray: (...values: unknown[]) => values,
  isNull: (...values: unknown[]) => values,
  lt: (...values: unknown[]) => values,
  ne: (...values: unknown[]) => values,
  or: (...values: unknown[]) => values,
  sql: (...values: unknown[]) => values,
}));

vi.mock("../src/lib/workersReferenceData", () => ({
  ensureWorkersReferenceData: vi.fn(async () => undefined),
}));

vi.mock("../src/lib/workersRateLimit", () => {
  const counts = new Map<string, number>();
  let unavailable = false;
  return {
    resetWorkersRateLimits: () => counts.clear(),
    setWorkersRateLimitUnavailableForTests: (value: boolean) => {
      unavailable = value;
    },
    createWorkersRateLimiter: (
      options: { scope: string; maxRequests: number },
      consume?: (req: any, options: any) => Promise<boolean>,
    ) => async (req: any, res: any, next: () => void) => {
      if (unavailable) {
        return res.status(503).json({
          error: "Rate limiting is temporarily unavailable. Please try again.",
        });
      }
      if (consume) {
        if (await consume(req, options)) return next();
        return res.status(429).json({ error: "Too many requests." });
      }
      const key = `${options.scope}:${req.ip || req.socket.remoteAddress || "unknown"}`;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count > options.maxRequests) {
        return res.status(429).json({ error: "Too many requests." });
      }
      next();
    },
  };
});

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
  workersDisputes: {},
  workersDisputeEntries: {},
  workersDisputeEvidence: {},
  workersReviews: {},
  workersNotifications: {},
}));

import workersRouter from "../src/routes/workers";
import workersDisputesRouter from "../src/routes/workersDisputes";
import { loadAdminDisputeQueue } from "../src/routes/workersDisputes";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use(workersRouter);
  app.use(workersDisputesRouter);
  return app;
}

function queryResult(rows: unknown[]) {
  const query: any = {
    from() { return query; },
    innerJoin() { return query; },
    leftJoin() { return query; },
    where(condition: unknown) {
      query.whereCondition = condition;
      return query;
    },
    orderBy() { return query; },
    limit: async () => rows,
    then(resolve: any, reject: any) {
      return Promise.resolve(rows).then(resolve, reject);
    },
  };
  return query;
}

function containsValue(value: unknown, target: unknown): boolean {
  if (value === target) return true;
  return Array.isArray(value) && value.some((item) => containsValue(item, target));
}

function mockProviderDirectorySelects(results: unknown[][]) {
  const selections: Array<{
    selection: unknown;
    where?: unknown;
    limit?: number;
    offset?: number;
  }> = [];
  const distinctSelections: Array<{ selection: unknown; where?: unknown }> = [];
  let resultIndex = 0;
  (db as any).select = vi.fn((selection: unknown) => {
    const call = {
      selection,
      where: undefined as unknown,
      limit: undefined as number | undefined,
      offset: undefined as number | undefined,
    };
    selections.push(call);
    let rows = [...(results[resultIndex++] ?? [])];
    const query: any = {
      from() { return query; },
      innerJoin() { return query; },
      leftJoin() { return query; },
      where(condition: unknown) {
        call.where = condition;
        if (
          rows.some((row: any) => typeof row?.status === "string") &&
          containsValue(condition, "published")
        ) {
          rows = rows.filter((row: any) => row.status === "published");
        }
        return query;
      },
      orderBy() { return query; },
      limit(value: number) {
        call.limit = value;
        return query;
      },
      offset(value: number) {
        call.offset = value;
        return query;
      },
      then(resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) {
        const start = call.offset ?? 0;
        const end = call.limit === undefined ? undefined : start + call.limit;
        return Promise.resolve(rows.slice(start, end)).then(resolve, reject);
      },
    };
    return query;
  });
  (db as any).selectDistinct = vi.fn((selection: unknown) => {
    const call = { selection, where: undefined as unknown };
    distinctSelections.push(call);
    const query: any = {
      from() { return query; },
      innerJoin() { return query; },
      where(condition: unknown) {
        call.where = condition;
        return query;
      },
    };
    return query;
  });
  return { selections, distinctSelections };
}

function publicProviderRow(
  id: number,
  publicId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    publicId,
    ownerAccountId: id + 100,
    providerType: "individual",
    publicName: `Provider ${id}`,
    businessName: "",
    introduction: "Pipe repair and installation",
    businessInformation: "",
    availability: "",
    deliveryModes: [],
    qualifications: [],
    generalLocationId: null,
    privatePhone: "+263771234567",
    privateEmail: "private@example.test",
    publicPhone: null,
    publicWhatsApp: null,
    publicContactOptIn: false,
    status: "published",
    ...overrides,
  };
}

function mockProviderSkillUpdateDatabase(
  subcategoryRows: unknown[],
) {
  const provider = publicProviderRow(7, "provider-owned", {
    ownerAccountId: 1,
  });
  const selectRows = [
    [{ sessionId: 2, id: 1, publicId: "account-1" }],
    [{ role: "provider" }],
    [provider],
    [{ id: 3 }],
    subcategoryRows,
    [{
      providerId: 7,
      skillName: "Pipe repairs",
      experienceYears: 6,
      subcategoryId: 42,
      categorySlug: "plumbing",
      categoryName: "Plumbing",
      subcategoryName: "Water tanks",
    }],
    [],
    [],
  ];
  let selectIndex = 0;
  let subcategoryQuery: any = null;
  (db as any).select = vi.fn(() => {
    const currentIndex = selectIndex++;
    const query = queryResult(selectRows[currentIndex] ?? []);
    if (currentIndex === 4) subcategoryQuery = query;
    return query;
  });

  const deletedTables: unknown[] = [];
  const insertedRows: Array<{ table: unknown; values: unknown }> = [];
  const tx = {
    delete(table: unknown) {
      return {
        where: async () => {
          deletedTables.push(table);
          return [];
        },
      };
    },
    insert(table: unknown) {
      return {
        values: async (values: unknown) => {
          insertedRows.push({ table, values });
          return [];
        },
      };
    },
  };
  const transaction = vi.fn(
    async (run: (transaction: typeof tx) => unknown) => run(tx),
  );
  (db as any).transaction = transaction;
  (db as any).update = vi.fn(() => ({
    set: () => ({ where: async () => [] }),
  }));
  return {
    deletedTables,
    insertedRows,
    transaction,
    getSubcategoryWhere: () => subcategoryQuery?.whereCondition,
  };
}

function mockWorkersAccountQueries() {
  let selectCall = 0;
  const rows = [
    [{ sessionId: 2, id: 1, publicId: "account-1" }],
    [{ role: "customer" }],
    [{ id: 7, ownerAccountId: 1, publicName: "Provider 7" }],
  ];
  (db as any).select = vi.fn(() => queryResult(rows[selectCall++] ?? []));
  (db as any).update = vi.fn(() => ({
    set: () => ({ where: async () => [] }),
  }));
}

function mockBookingStatusTransaction(
  bookingStatus: string,
  updatedRows: unknown[] = [],
) {
  const writes: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const tx = {
    select: vi.fn(() => queryResult([{
      id: 12,
      publicId: "44444444-4444-4444-8444-444444444444",
      status: bookingStatus,
      customerAccountId: 1,
      providerId: 7,
      providerOwnerAccountId: 9,
      completedAt: null,
    }])),
    update: vi.fn(() => ({
      set: () => ({
        where: () => ({ returning: async () => updatedRows }),
      }),
    })),
    insert: vi.fn((table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        writes.push({ table, values });
        return [];
      },
    })),
  };
  (db as any).transaction = vi.fn(async (run: (transaction: typeof tx) => unknown) => run(tx));
  return { tx, writes };
}

afterEach(() => {
  delete process.env.SEKAYI_WORKERS_DISABLED;
  delete process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED;
  setWorkersRateLimitUnavailableForTests(false);
  (db as any).select = undefined;
  (db as any).selectDistinct = undefined;
  (db as any).update = undefined;
  (db as any).insert = undefined;
  (db as any).transaction = undefined;
  resetWorkersRateLimits();
});

describe("SekayiWorkers domain rules and privacy", () => {
  it("searches public provider identity, skills, categories, and supported service locations", () => {
    const provider = {
      identity: { name: "Harare Pipe Works" },
      businessName: "Harare Pipe Works",
      introduction: "Residential water repairs.",
      generalLocation: "Harare",
      primaryLocation: "Mbare",
      serviceAreas: ["Norton", "Chitungwiza"],
      skills: [
        {
          serviceName: "Pipe installation",
          categoryName: "Plumbing & Water Systems",
          subcategory: "Water tanks",
        },
      ],
    };

    for (const term of [
      "pipe works",
      "water repairs",
      "pipe installation",
      "plumbing",
      "water tanks",
      "mbare",
      "norton",
      "chitungwiza",
    ]) {
      expect(matchesPublicProviderSearch(provider, term)).toBe(true);
    }
    expect(matchesPublicProviderSearch(provider, "carpentry")).toBe(false);
    expect(matchesPublicProviderSearch(provider, "  ")).toBe(true);
  });

  it("combines discovery filters before counting and paging, and returns only public fields", async () => {
    const app = buildApp();
    const providers = [
      publicProviderRow(10, "provider-a", { generalLocationId: 1 }),
      publicProviderRow(11, "provider-b", { generalLocationId: 2 }),
      publicProviderRow(12, "provider-c"),
      publicProviderRow(13, "provider-wrong-category", { generalLocationId: 1 }),
      publicProviderRow(14, "provider-unpublished", {
        generalLocationId: 1,
        status: "pending_review",
      }),
    ];
    const skills = [
      ...[10, 11, 12, 14].map((providerId) => ({
        providerId,
        skillName: "Pipe installation",
        experienceYears: null,
        categorySlug: "plumbing",
        categoryName: "Plumbing",
        subcategoryName: null,
      })),
      {
        providerId: 13,
        skillName: "Pipe installation",
        experienceYears: null,
        categorySlug: "electrical",
        categoryName: "Electrical",
        subcategoryName: null,
      },
    ];
    const locations = [
      { id: 1, parentId: null, slug: "harare", name: "Harare", active: true },
      { id: 2, parentId: 1, slug: "mbare", name: "Mbare", active: true },
    ];
    const { selections, distinctSelections } = mockProviderDirectorySelects([
      [
        { id: 1, slug: "plumbing", name: "Plumbing" },
        { id: 2, slug: "electrical", name: "Electrical" },
      ],
      providers,
      skills,
      [{ providerId: 12, locationId: 2, slug: "mbare", name: "Mbare", coverageType: "primary" }],
      locations,
      locations,
    ]);

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?search=pipe&categoryId=plumbing&location=Harare&limit=1&offset=1",
    );

    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("3");
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].id).toBe("provider-b");
    expect(response.body.map((provider: any) => provider.id)).not.toContain("provider-unpublished");
    expect(response.body[0]).not.toHaveProperty("privatePhone");
    expect(response.body[0]).not.toHaveProperty("privateEmail");
    expect(response.body[0]).not.toHaveProperty("ownerAccountId");
    expect(response.body[0]).not.toHaveProperty("publicContactOptIn");
    expect(selections[1].limit).toBeUndefined();
    expect(distinctSelections).toHaveLength(1);
    expect(distinctSelections[0].where).toEqual([undefined, [1]]);
    expect(
      containsValue(selections[1].where, (db as any).selectDistinct.mock.results[0].value),
    ).toBe(true);
  });

  it("filters by an active subcategory within its selected category before paging", async () => {
    const app = buildApp();
    const providers = [
      publicProviderRow(10, "provider-a", { generalLocationId: 1 }),
      publicProviderRow(11, "provider-b", { generalLocationId: 1 }),
      publicProviderRow(12, "provider-other-category", { generalLocationId: 1 }),
      publicProviderRow(13, "provider-unpublished", {
        generalLocationId: 1,
        status: "pending_review",
      }),
    ];
    const skills = [
      ...[10, 11, 13].map((providerId) => ({
        providerId,
        skillName: "Pipe installation",
        experienceYears: null,
        categorySlug: "plumbing",
        categoryName: "Plumbing",
        subcategoryName: "Water tanks",
      })),
      {
        providerId: 12,
        skillName: "Solar installation",
        experienceYears: null,
        categorySlug: "electrical",
        categoryName: "Electrical",
        subcategoryName: "Solar panels",
      },
    ];
    const locations = [
      { id: 1, parentId: null, slug: "harare", name: "Harare", active: true },
      { id: 2, parentId: 1, slug: "mbare", name: "Mbare", active: true },
    ];
    const { selections, distinctSelections } = mockProviderDirectorySelects([
      [{ id: 3, slug: "plumbing", name: "Plumbing" }],
      providers,
      skills,
      [],
      locations,
      locations,
    ]);

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?search=pipe&categoryId=plumbing&subcategoryId=42&location=Harare&limit=1&offset=1",
    );

    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("2");
    expect(response.body).toHaveLength(1);
    expect(response.body[0].id).toBe("provider-b");
    expect(response.body[0]).not.toHaveProperty("privatePhone");
    expect(response.body[0]).not.toHaveProperty("privateEmail");
    expect(response.body.map((provider: any) => provider.id)).not.toContain(
      "provider-unpublished",
    );
    expect(selections[1].limit).toBeUndefined();
    expect(distinctSelections).toHaveLength(2);
    expect(containsValue(distinctSelections[1].where, 42)).toBe(true);
    expect(containsValue(distinctSelections[1].where, 3)).toBe(true);
    expect(containsValue(distinctSelections[1].where, true)).toBe(true);
    expect(containsValue(selections[1].where, "published")).toBe(true);
    expect(
      containsValue(
        selections[1].where,
        (db as any).selectDistinct.mock.results[1].value,
      ),
    ).toBe(true);
  });

  it("returns an empty subcategory page with an accurate total", async () => {
    const app = buildApp();
    const { selections, distinctSelections } = mockProviderDirectorySelects([
      [{ id: 3, slug: "plumbing", name: "Plumbing" }],
      [{ total: 0 }],
      [],
    ]);

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?categoryId=plumbing&subcategoryId=999&limit=10&offset=0",
    );

    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("0");
    expect(response.body).toEqual([]);
    expect(distinctSelections).toHaveLength(2);
    expect(containsValue(distinctSelections[1].where, 999)).toBe(true);
    expect(selections[2].limit).toBe(10);
  });

  it("rejects malformed provider subcategory IDs", async () => {
    const app = buildApp();
    (db as any).select = vi.fn();

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?subcategoryId=not-a-number",
    );

    expect(response.status).toBe(400);
    expect((db as any).select).not.toHaveBeenCalled();
  });

  it("uses database count and pagination for the unfiltered published directory", async () => {
    const app = buildApp();
    const published = Array.from({ length: 4 }, (_, index) =>
      publicProviderRow(index + 1, `provider-${index + 1}`, {
        updatedAt: new Date(2026, 0, index + 1),
      }),
    );
    const { selections } = mockProviderDirectorySelects([
      [{ total: 4 }],
      [...published, publicProviderRow(5, "provider-pending", { status: "pending_review" })],
      [],
      [],
      [],
    ]);

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?limit=2&offset=2",
    );

    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("4");
    expect(response.body.map((provider: any) => provider.id)).toEqual([
      "provider-3",
      "provider-4",
    ]);
    expect(selections[1].limit).toBe(2);
    expect(selections[1].offset).toBe(2);
    expect(selections[2].where).toEqual([undefined, [3, 4]]);
  });

  it("returns an accurate empty page for combined discovery filters", async () => {
    const app = buildApp();
    const { selections } = mockProviderDirectorySelects([
      [{ id: 2, slug: "electrical", name: "Electrical" }],
      [publicProviderRow(20, "provider-no-match")],
      [{
        providerId: 20,
        skillName: "Electrical wiring",
        experienceYears: null,
        categorySlug: "electrical",
        categoryName: "Electrical",
        subcategoryName: null,
      }],
      [],
      [],
    ]);

    const response = await expressRequest(
      app,
      "GET",
      "/workers/providers?search=carpentry&categoryId=electrical&limit=1&offset=0",
    );

    expect(response.status).toBe(200);
    expect(response.headers["x-total-count"]).toBe("0");
    expect(response.body).toEqual([]);
    expect(selections[1].limit).toBeUndefined();
  });

  it("validates dispute reasons and requires a meaningful customer description", () => {
    expect(CreateDisputeBody.safeParse({
      reasonCode: "poor_workmanship",
      description: "The agreed installation is not working.",
      idempotencyKey: "36d94791-6cc1-4b7a-aa4b-620a7fb9a841",
    }).success).toBe(true);
    expect(CreateDisputeBody.safeParse({
      reasonCode: "made_up_reason",
      description: "Too short",
    }).success).toBe(false);
  });

  it("enforces booking eligibility, seven-day response deadlines, and dispute transitions", () => {
    const now = new Date("2026-12-18T10:00:00.000Z");
    const completedAt = new Date("2026-12-01T10:00:00.000Z");
    expect(canOpenDispute("confirmed", null, now)).toBe(true);
    expect(canOpenDispute("in_progress", null, now)).toBe(true);
    expect(canOpenDispute("completed", completedAt, now)).toBe(true);
    expect(canOpenDispute("completed", new Date("2026-11-17T09:59:59.999Z"), now)).toBe(false);
    expect(canOpenDispute("cancelled", null, now)).toBe(false);
    expect(getProviderResponseDueAt(now).toISOString()).toBe("2026-12-25T10:00:00.000Z");
    expect(nextStatusAfterParticipantMessage("awaiting_provider", "provider")).toBe("under_review");
    expect(nextStatusAfterParticipantMessage("awaiting_customer", "customer")).toBe("under_review");
    expect(nextStatusAfterParticipantMessage("under_review", "provider")).toBe("under_review");
    expect(isDisputeTerminal("resolved")).toBe(true);
    expect(isDisputeTerminal("awaiting_customer")).toBe(false);
  });

  it("requires a reasoned, non-financial administrator decision", () => {
    expect(AdminDisputeDecisionBody.safeParse({
      status: "resolved",
      resolutionCode: "customer_supported",
      summary: "The provider has agreed to return and complete the outstanding work.",
    }).success).toBe(true);
    expect(AdminDisputeDecisionBody.safeParse({
      status: "resolved",
      resolutionCode: "refund",
      summary: "Refund requested.",
    }).success).toBe(false);
  });

  it("can throttle applications by IP rather than account identity", async () => {
    const app = express();
    const counts = new Map<string, number>();
    app.use((req: any, _res, next) => {
      req.sekayiAccount = { id: req.headers["x-test-account"] };
      next();
    });
    app.post(
      "/application",
      createWorkersRateLimiter({
        scope: "test-workers-application",
        maxRequests: 1,
        windowMs: 60_000,
        keyByIp: true,
      }, async (req, options) => {
        const key = `${options.scope}:${req.ip}`;
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        return count <= options.maxRequests;
      }),
      (_req, res) => res.json({ ok: true }),
    );

    const first = await expressRequest(app, "POST", "/application", {}, {
      "x-test-account": "account-one",
    });
    const second = await expressRequest(app, "POST", "/application", {}, {
      "x-test-account": "account-two",
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
  });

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
        publicPhone: "+263771234567",
        publicWhatsApp: null,
        publicContactOptIn: true,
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
    expect(formatted.publicContact).toEqual({
      phone: "+263771234567",
      whatsapp: null,
      verified: false,
    });
    expect(formatted.experience).toBe(7);
    expect(formatted.qualifications).toEqual(["Class 1 Electrician"]);
    expect(formatted.deliveryModes).toEqual(["Travels to customers"]);
    expect(formatted.skills[0]).toEqual(
      expect.objectContaining({
        serviceName: "Solar inverter setup",
        experienceYears: 7,
      }),
    );
    expect("privatePhone" in formatted).toBe(false);
    expect("privateEmail" in formatted).toBe(false);
    expect("ownerAccountId" in formatted).toBe(false);

    const pending = formatPublicProvider({
      provider: {
        id: 7,
        publicId: "11111111-1111-4111-8111-111111111111",
        providerType: "individual",
        publicName: "Tinashe Solar",
        businessName: null,
        introduction: "Solar and electrical installations.",
        businessInformation: "",
        availability: "Mon-Sat",
        deliveryModes: [],
        qualifications: [],
        status: "pending_review",
        publicPhone: "+263771234567",
        publicWhatsApp: null,
        publicContactOptIn: true,
      },
      generalLocationName: "Harare",
      skills: [],
      serviceAreas: [],
      verifiedCheckTypes: [],
      reviewSummary: { count: 0, averageRating: null },
    });
    expect(pending.publicContact).toBeNull();
  });

  it("validates the public-contact consent and registration honeypot fields", () => {
    expect(
      CreateProviderBody.safeParse({
        publicName: "Test provider",
        publicPhone: "+263771234567",
        publicContactOptIn: true,
        website: "",
      }).success,
    ).toBe(true);
    expect(
      CreateProviderBody.safeParse({
        publicName: "Test provider",
        website: "bot-filled",
      }).success,
    ).toBe(false);
  });

  it("supports individual and business applications with multiple skills and service areas", () => {
    expect(
      CreateProviderBody.safeParse({
        providerType: "individual",
        publicName: "Tariro Moyo",
      }).success,
    ).toBe(true);
    expect(
      CreateProviderBody.safeParse({
        providerType: "business",
        publicName: "Moyo Services",
      }).success,
    ).toBe(false);
    expect(
      CreateProviderBody.safeParse({
        providerType: "business",
        publicName: "Moyo Services",
        businessName: "Moyo Electrical and Plumbing",
      }).success,
    ).toBe(true);
    expect(
      ReplaceSkillsBody.safeParse({
        skills: [
          {
            categorySlug: "electrical-solar",
            skillName: "Solar installation",
            experienceYears: 7,
          },
          { categorySlug: "plumbing", skillName: "Pipe repairs" },
        ],
      }).success,
    ).toBe(true);
    expect(
      ReplaceSkillsBody.safeParse({
        skills: [
          { categorySlug: "plumbing", skillName: "Pipe repairs", experienceYears: 81 },
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateProviderBody.safeParse({
        qualifications: ["Trade certificate"],
        deliveryModes: ["Travels to customers", "Works from own premises"],
      }).success,
    ).toBe(true);
    expect(
      UpdateProviderBody.safeParse({
        qualifications: Array.from({ length: 16 }, () => "Qualification"),
      }).success,
    ).toBe(false);
    expect(
      ReplaceServiceAreasBody.safeParse({
        areas: [
          { locationSlug: "harare", coverageType: "primary" },
          { locationSlug: "chitungwiza", coverageType: "serves" },
        ],
      }).success,
    ).toBe(true);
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

describe("Provider skill subcategory integrity", () => {
  const ownerHeaders = {
    host: "sekayi.test",
    origin: "http://sekayi.test",
    cookie: "sekayi_account_session=opaque",
  };

  it("stores an active subcategory that belongs to the selected category", async () => {
    const database = mockProviderSkillUpdateDatabase([
      { id: 42, categoryId: 3, active: true },
    ]);
    const response = await expressRequest(
      buildApp(),
      "PUT",
      "/workers/me/provider/skills",
      {
        skills: [{
          categorySlug: "plumbing",
          skillName: "Pipe repairs",
          experienceYears: 6,
          subcategoryId: 42,
        }],
      },
      ownerHeaders,
    );

    expect(response.status).toBe(200);
    expect(database.transaction).toHaveBeenCalledOnce();
    expect(database.deletedTables).toContain(workersProviderSkills);
    expect(database.insertedRows).toContainEqual({
      table: workersProviderSkills,
      values: [{
        providerId: 7,
        categoryId: 3,
        subcategoryId: 42,
        skillName: "Pipe repairs",
        experienceYears: 6,
      }],
    });
    expect(response.body.skills[0]).toMatchObject({
      categoryId: "plumbing",
      subcategory: "Water tanks",
      subcategoryId: 42,
      serviceName: "Pipe repairs",
      experienceYears: 6,
    });
    expect(containsValue(database.getSubcategoryWhere(), 42)).toBe(true);
    expect(containsValue(database.getSubcategoryWhere(), 3)).toBe(true);
    expect(containsValue(database.getSubcategoryWhere(), true)).toBe(true);
  });

  it.each([
    ["missing", []],
    ["inactive", []],
    ["in another category", []],
  ])("rejects a subcategory that is %s before replacing skills", async (_case, rows) => {
    const database = mockProviderSkillUpdateDatabase(rows);
    const response = await expressRequest(
      buildApp(),
      "PUT",
      "/workers/me/provider/skills",
      {
        skills: [{
          categorySlug: "plumbing",
          skillName: "Pipe repairs",
          subcategoryId: 42,
        }],
      },
      ownerHeaders,
    );

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/active subcategory within the selected category/i);
    expect(database.transaction).not.toHaveBeenCalled();
    expect(database.deletedTables).toEqual([]);
    expect(database.insertedRows).toEqual([]);
    expect(containsValue(database.getSubcategoryWhere(), 42)).toBe(true);
    expect(containsValue(database.getSubcategoryWhere(), 3)).toBe(true);
    expect(containsValue(database.getSubcategoryWhere(), true)).toBe(true);
  });
});

describe("SekayiWorkers router auth & rollback gate", () => {
  it("blocks dispute creation before database access while transactions are disabled", async () => {
    const app = buildApp();
    (db as any).select = vi.fn();
    (db as any).insert = vi.fn();
    (db as any).update = vi.fn();
    (db as any).transaction = vi.fn();

    const response = await expressRequest(
      app,
      "POST",
      "/workers/me/bookings/36d94791-6cc1-4b7a-aa4b-620a7fb9a841/disputes",
      {
        reasonCode: "poor_workmanship",
        description: "The repair failed during normal use the same day.",
      },
      { host: "localhost", origin: "http://localhost" },
    );

    expect(response.status).toBe(503);
    expect(response.body.error).toBe("SekayiWorkers transaction features are not enabled.");
    expect((db as any).select).not.toHaveBeenCalled();
    expect((db as any).insert).not.toHaveBeenCalled();
    expect((db as any).update).not.toHaveBeenCalled();
    expect((db as any).transaction).not.toHaveBeenCalled();
  });

  it("preserves booking ownership checks when dispute creation is enabled", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const app = buildApp();
    let selectCall = 0;
    (db as any).select = vi.fn(() => queryResult(
      selectCall++ === 0
        ? [{ sessionId: 2, id: 1, publicId: "account-1" }]
        : [{ role: "customer" }],
    ));
    (db as any).update = vi.fn(() => ({
      set: () => ({ where: async () => [] }),
    }));

    const txQuery: any = {
      from() { return txQuery; },
      where() { return txQuery; },
      for() { return txQuery; },
      limit() { return txQuery; },
      then(resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) {
        return Promise.resolve([{
          id: 9,
          publicId: "36d94791-6cc1-4b7a-aa4b-620a7fb9a841",
          customerAccountId: 99,
          status: "confirmed",
          completedAt: null,
        }]).then(resolve, reject);
      },
    };
    const tx = {
      select: vi.fn(() => txQuery),
      insert: vi.fn(),
      update: vi.fn(),
    };
    (db as any).transaction = vi.fn(async (callback: (executor: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );

    const response = await expressRequest(
      app,
      "POST",
      "/workers/me/bookings/36d94791-6cc1-4b7a-aa4b-620a7fb9a841/disputes",
      {
        reasonCode: "poor_workmanship",
        description: "The repair failed during normal use the same day.",
      },
      {
        host: "localhost",
        origin: "http://localhost",
        cookie: `sekayi_account_session=${hashSessionToken("authorized-test-session")}`,
      },
    );

    expect(response.status, JSON.stringify(response.body)).toBe(404);
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("requires a verified Sekayi account session for private Stage 3C endpoints", async () => {
    const app = buildApp();
    const privateRoutes: Array<[string, string]> = [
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
    const disabledDisputeQueue = await expressRequest(app, "GET", "/workers/admin/disputes");
    expect(disabledDisputeQueue.status).toBe(503);
    const disabledCustomerDisputes = await expressRequest(app, "GET", "/workers/me/disputes");
    expect(disabledCustomerDisputes.status).toBe(503);
    expect(
      (await expressRequest(app, "GET", "/workers/me/disputes/36d94791-6cc1-4b7a-aa4b-620a7fb9a841")).status,
    ).toBe(503);
    expect(
      (
        await expressRequest(
          app,
          "POST",
          "/workers/me/disputes/36d94791-6cc1-4b7a-aa4b-620a7fb9a841/messages",
          {},
          { host: "localhost", origin: "http://localhost" },
        )
      ).status,
    ).toBe(503);
    expect((await expressRequest(app, "GET", "/workers/config")).body.transactionsEnabled).toBe(false);

    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const enabled = await expressRequest(app, "GET", "/workers/me/service-requests", {});
    expect(enabled.status).toBe(401);
    expect((await expressRequest(app, "GET", "/workers/me/disputes")).status).toBe(401);
    expect(
      (
        await expressRequest(
          app,
          "POST",
          "/workers/me/bookings/36d94791-6cc1-4b7a-aa4b-620a7fb9a841/disputes",
          {},
          { host: "localhost", origin: "http://localhost" },
        )
      ).status,
    ).toBe(401);

    const config = await expressRequest(app, "GET", "/workers/config");
    expect(config.body.transactionsEnabled).toBe(true);
  });

  it("reveals a provider's private phone only for confirmed customer bookings", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const app = buildApp();
    const bookings = ["confirmed", "in_progress", "completed", "cancelled"].map(
      (status, index) => ({
        id: index + 1,
        publicId: `booking-${index + 1}`,
        status,
        scheduledStartAt: null,
        serviceTimezone: "Africa/Harare",
        completedAt: null,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        requestTitle: "Solar inverter inspection",
        locationName: "Harare",
        quoteAmount: "40.00",
        quoteCurrency: "USD",
        providerPublicId: `provider-${index + 1}`,
        providerName: `Provider ${index + 1}`,
        providerContactPhone: "+263771234567",
      }),
    );
    let selectCall = 0;
    (db as any).select = vi.fn(() => {
      selectCall += 1;
      const rows = [
        [{ sessionId: 2, id: 1, publicId: "account-1" }],
        [{ role: "customer" }],
        bookings,
        [],
      ][selectCall - 1] ?? [];
      const query: any = {
        from() { return query; },
        innerJoin() { return query; },
        where() { return query; },
        orderBy() { return query; },
        limit: async () => rows,
        then(resolve: any, reject: any) {
          return Promise.resolve(rows).then(resolve, reject);
        },
      };
      return query;
    });
    (db as any).update = () => ({
      set: () => ({ where: async () => [] }),
    });

    const response = await expressRequest(app, "GET", "/workers/me/bookings", undefined, {
      cookie: "sekayi_account_session=opaque",
    });

    expect(response.status).toBe(200);
    expect(response.body.map((booking: any) => booking.providerContactPhone)).toEqual([
      "+263771234567",
      null,
      null,
      null,
    ]);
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

  it("recovers an existing provider profile after a repeated application submission", async () => {
    const app = buildApp();
    const existingProvider = {
      id: 4,
      publicId: "11111111-1111-4111-8111-111111111111",
      ownerAccountId: 1,
      providerType: "individual",
      publicName: "Tariro Moyo",
      businessName: null,
      introduction: "",
      businessInformation: "",
      availability: "",
      deliveryModes: [],
      qualifications: [],
      generalLocationId: null,
      privatePhone: null,
      privateEmail: null,
      publicPhone: null,
      publicWhatsApp: null,
      publicContactOptIn: false,
      publicContactConsentedAt: null,
      publicContactPendingReview: false,
      status: "draft",
      submittedAt: null,
      reviewedAt: null,
    };
    let selectIndex = 0;
    const selectRows = [
      [{ sessionId: 2, id: 1, publicId: "account-1" }],
      [{ role: "customer" }],
      [],
      [],
      [],
      [],
    ];
    (db as any).select = vi.fn(() => {
      const rows = selectRows[selectIndex++] ?? [];
      const query: any = {
        from() { return query; },
        innerJoin() { return query; },
        leftJoin() { return query; },
        where() { return query; },
        orderBy() { return query; },
        limit: async () => rows,
        then(resolve: any, reject: any) {
          return Promise.resolve(rows).then(resolve, reject);
        },
      };
      return query;
    });
    (db as any).update = () => ({
      set: () => ({ where: async () => [] }),
    });
    let providerInsertAttempts = 0;
    const tx = {
      insert(table: unknown) {
        if (table === workersProviders) {
          providerInsertAttempts += 1;
          return {
            values() {
              return {
                onConflictDoNothing() {
                  return { returning: async () => [] };
                },
              };
            },
          };
        }
        return {
          values() {
            return { onConflictDoNothing: async () => [] };
          },
        };
      },
      select() {
        const query: any = {
          from() { return query; },
          where() { return query; },
          limit: async () => [existingProvider],
        };
        return query;
      },
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      app,
      "POST",
      "/workers/me/provider",
      { publicName: "New body should not overwrite saved data" },
      {
        host: "sekayi.test",
        origin: "http://sekayi.test",
        cookie: "sekayi_account_session=opaque",
      },
    );

    expect(response.status).toBe(200);
    expect(response.body.replayed).toBe(true);
    expect(response.body.identity.name).toBe("Tariro Moyo");
    expect(providerInsertAttempts).toBe(1);
    expect(selectIndex).toBe(5);
  });

  it("limits repeated writes and rejects replayed recovery codes", async () => {
    const limitedApp = express();
    let limitedCount = 0;
    const limiter = createWorkersRateLimiter({
      scope: "workers-test",
      maxRequests: 1,
      windowMs: 60_000,
    }, async (_req, options) => {
      limitedCount += 1;
      return limitedCount <= options.maxRequests;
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

  it("fails closed on account registration when rate-limit storage is unavailable", async () => {
    setWorkersRateLimitUnavailableForTests(true);
    const transaction = vi.fn();
    (db as any).transaction = transaction;

    const response = await expressRequest(
      buildApp(),
      "POST",
      "/workers/account",
      {},
      { host: "localhost", origin: "http://localhost" },
    );

    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/rate limiting is temporarily unavailable/i);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("fails closed on account recovery when rate-limit storage is unavailable", async () => {
    setWorkersRateLimitUnavailableForTests(true);
    const transaction = vi.fn();
    (db as any).transaction = transaction;

    const response = await expressRequest(
      buildApp(),
      "POST",
      "/workers/account/recover",
      { recoveryCode: "valid-shaped-recovery-code-1234" },
      { host: "localhost", origin: "http://localhost" },
    );

    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/rate limiting is temporarily unavailable/i);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("registers and recovers accounts when rate limiting works", async () => {
    const createdAccount = { id: 99, publicId: "account-public-test", status: "active" };
    let registrationInsertCount = 0;
    const registrationTx = {
      insert: () => ({
        values: () => ({
          returning: async () => registrationInsertCount++ === 0 ? [createdAccount] : [],
        }),
      }),
    };
    const registrationTransaction = vi.fn(async (callback: (tx: any) => unknown) =>
      callback(registrationTx),
    );
    (db as any).transaction = registrationTransaction;
    (db as any).insert = vi.fn(() => ({ values: async () => undefined }));
    const registration = await expressRequest(
      buildApp(),
      "POST",
      "/workers/account",
      {},
      { host: "localhost", origin: "http://localhost" },
    );
    expect(registrationTransaction).toHaveBeenCalledOnce();
    expect(registration.status).toBe(201);
    expect(registration.body.account.publicId).toBe(createdAccount.publicId);
    expect(registration.body.recoveryCode).toEqual(expect.any(String));

    let selectCall = 0;
    const recoveryTx = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ accountId: createdAccount.id }],
          }),
        }),
      }),
      select: () => queryResult(
        selectCall++ === 0 ? [createdAccount] : [{ role: "customer" }],
      ),
      insert: () => ({ values: async () => undefined }),
    };
    const recoveryTransaction = vi.fn(async (callback: (tx: any) => unknown) =>
      callback(recoveryTx),
    );
    (db as any).transaction = recoveryTransaction;
    const recovery = await expressRequest(
      buildApp(),
      "POST",
      "/workers/account/recover",
      { recoveryCode: "valid-shaped-recovery-code-1234" },
      { host: "localhost", origin: "http://localhost" },
    );
    expect(recoveryTransaction).toHaveBeenCalledOnce();
    expect(recovery.status).toBe(200);
    expect(recovery.body.account.publicId).toBe(createdAccount.publicId);
    expect(recovery.body.recoveryCode).toEqual(expect.any(String));
  });

  it("requires Clerk administrator authentication for review endpoints", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const app = buildApp();
    const response = await expressRequest(app, "PATCH", "/workers/admin/reviews/1", {
      status: "hidden",
    });
    expect(response.status).toBe(401);
    const adminAccess = await expressRequest(app, "GET", "/workers/admin/access");
    expect(adminAccess.status).toBe(401);
    const providerQueue = await expressRequest(app, "GET", "/workers/admin/providers");
    expect(providerQueue.status).toBe(401);
    const disputeQueue = await expressRequest(app, "GET", "/workers/admin/disputes");
    expect(disputeQueue.status).toBe(401);
    const disputeDetail = await expressRequest(
      app,
      "GET",
      "/workers/admin/disputes/36d94791-6cc1-4b7a-aa4b-620a7fb9a841",
    );
    expect(disputeDetail.status).toBe(401);
    const adminDecision = await expressRequest(
      app,
      "POST",
      "/workers/admin/disputes/36d94791-6cc1-4b7a-aa4b-620a7fb9a841/decision",
      {},
    );
    expect(adminDecision.status).toBe(401);
  });

  it("loads a bounded admin dispute queue with status filtering and no private contact fields", async () => {
    const rows = [{
      id: "dispute-1",
      status: "disputed",
      disputeStatus: "awaiting_provider",
      reasonCode: "missed_appointment",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      updatedAt: new Date("2026-12-01T00:00:00.000Z"),
      providerResponseDueAt: new Date("2026-12-02T00:00:00.000Z"),
      bookingId: "booking-1",
      requestId: "request-1",
      previousBookingStatus: "confirmed",
      requestTitle: "Solar inspection",
      providerId: "provider-1",
      providerName: "Local Services",
      customerId: "customer-1",
    }];
    let selectedFields: string[] = [];
    let filterCondition: unknown[] = [];
    let requestedLimit = 0;
    let requestedOffset = 0;
    const query: any = {
      from() { return query; },
      innerJoin() { return query; },
      where(condition: unknown[]) {
        filterCondition = condition;
        return query;
      },
      orderBy() { return query; },
      limit(value: number) {
        requestedLimit = value;
        return query;
      },
      offset(value: number) {
        requestedOffset = value;
        return Promise.resolve(rows);
      },
    };
    (db as any).select = vi.fn((selection: Record<string, unknown>) => {
      selectedFields = Object.keys(selection);
      return query;
    });

    const disputes = await loadAdminDisputeQueue({
      status: "awaiting_provider",
      limit: 20,
      offset: 10,
    });

    expect(filterCondition[1]).toBe("awaiting_provider");
    expect(requestedLimit).toBe(20);
    expect(requestedOffset).toBe(10);
    expect(disputes[0].needsAdminAttention).toBe(true);
    expect(selectedFields).not.toContain("privatePhone");
    expect(selectedFields).not.toContain("exactAddress");
  });

  it("rejects verification submissions and review before evidence handling is approved", async () => {
    const app = buildApp();
    const providerResponse = await expressRequest(
      app,
      "POST",
      "/workers/me/provider/verification-cases",
      { checkType: "identity", evidence: [] },
      { host: "localhost", origin: "http://localhost" },
    );
    expect(providerResponse.status).toBe(503);
    expect(providerResponse.body.error).toMatch(/secure evidence handling is approved/i);

    const adminResponse = await expressRequest(
      app,
      "GET",
      "/workers/admin/verification-cases",
    );
    expect(adminResponse.status).toBe(503);
  });

  it("ignores forwarded client addresses until the platform proxy chain is verified", async () => {
    const app = buildApp();
    app.get("/client-ip", (req, res) => res.json({ ip: req.ip }));
    const response = await expressRequest(app, "GET", "/client-ip", undefined, {
      "x-forwarded-for": "198.51.100.77, 203.0.113.19",
    });
    expect(response.body.ip).toBe("127.0.0.1");
  });

  it("treats anonymous account discovery as a guest response", async () => {
    const response = await expressRequest(buildApp(), "GET", "/workers/account/me");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ account: null });
  });

  it("supports clean feature-flag rollback via SEKAYI_WORKERS_DISABLED without touching Market", async () => {
    process.env.SEKAYI_WORKERS_DISABLED = "true";
    const app = buildApp();
    const response = await expressRequest(app, "GET", "/workers/providers");
    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/disabled/i);
  });
});

describe("SekayiWorkers quote lifecycle", () => {
  const requestPublicId = "11111111-1111-4111-8111-111111111111";
  const quotePublicId = "22222222-2222-4222-8222-222222222222";
  const headers = {
    host: "localhost",
    origin: "http://localhost",
    cookie: "sekayi_account_session=opaque",
  };

  it("marks an expired sent quote expired and does not create a booking", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const quoteUpdates: Array<{ table: unknown; values: unknown }> = [];
    const insertedTables: unknown[] = [];
    const tx = {
      execute: async () => ({
        rows: [{ id: 10, customer_account_id: 1, status: "quoted", title: "Solar repair" }],
      }),
      select: vi.fn()
        .mockReturnValueOnce(queryResult([{
          quoteId: 42,
          quotePublicId,
          quoteStatus: "sent",
          validUntil: new Date("2020-01-01T00:00:00.000Z"),
          providerId: 7,
          providerOwnerAccountId: 9,
        }]))
        .mockReturnValueOnce(queryResult([{ id: 3 }])),
      update: (table: unknown) => ({
        set: (values: unknown) => {
          quoteUpdates.push({ table, values });
          return { where: async () => [] };
        },
      }),
      insert: (table: unknown) => {
        insertedTables.push(table);
        return {
          values: () => ({
            returning: async () => [{
              publicId: "33333333-3333-4333-8333-333333333333",
              status: "confirmed",
            }],
          }),
        };
      },
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/service-requests/${requestPublicId}/quotes/${quotePublicId}/accept`,
      {},
      headers,
    );

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/quotation has expired/i);
    expect(quoteUpdates).toContainEqual({ table: workersQuotes, values: expect.objectContaining({ status: "expired" }) });
    expect(insertedTables).not.toContain(workersBookings);
  });

  it("accepts unexpired sent quotes with or without an expiry", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    for (const validUntil of [null, new Date(Date.now() + 60 * 60 * 1000)]) {
      mockWorkersAccountQueries();
      const booking = {
        publicId: "33333333-3333-4333-8333-333333333333",
        status: "confirmed",
        scheduledStartAt: null,
        serviceTimezone: "Africa/Harare",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      };
      const insertedTables: unknown[] = [];
      const tx = {
        execute: async () => ({
          rows: [{ id: 10, customer_account_id: 1, status: "quoted", title: "Solar repair" }],
        }),
        select: vi.fn()
          .mockReturnValueOnce(queryResult([{
            quoteId: 42,
            quotePublicId,
            quoteStatus: "sent",
            validUntil,
            providerId: 7,
            providerOwnerAccountId: 9,
          }]))
          .mockReturnValueOnce(queryResult([{ id: 3 }])),
        update: () => ({ set: () => ({ where: async () => [] }) }),
        insert: (table: unknown) => {
          insertedTables.push(table);
          return { values: () => ({ returning: async () => [booking] }) };
        },
      };
      (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

      const response = await expressRequest(
        buildApp(),
        "POST",
        `/workers/service-requests/${requestPublicId}/quotes/${quotePublicId}/accept`,
        {},
        headers,
      );

      expect(response.status).toBe(201);
      expect(response.body.status).toBe("confirmed");
      expect(insertedTables).toContain(workersBookings);
    }
  });

  it("rejects quote submissions for declined or withdrawn recipients", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    for (const recipientStatus of ["declined", "withdrawn"]) {
      mockWorkersAccountQueries();
      const insertedTables: unknown[] = [];
      const tx = {
        execute: async () => ({ rows: [{ status: "quoted" }] }),
        select: vi.fn()
          .mockReturnValueOnce(queryResult([{
            recipientId: 5,
            requestId: 10,
            requestTitle: "Solar repair",
            customerAccountId: 2,
          }]))
          .mockReturnValueOnce(queryResult([{ status: recipientStatus }])),
        insert: (table: unknown) => {
          insertedTables.push(table);
          return { values: () => ({ returning: async () => [] }) };
        },
      };
      (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

      const response = await expressRequest(
        buildApp(),
        "POST",
        `/workers/me/provider/requests/${requestPublicId}/quotes`,
        { summary: "Solar repair service", amount: 50 },
        headers,
      );

      expect(response.status).toBe(409);
      expect(response.body.error).toMatch(/no longer eligible/i);
      expect(insertedTables).toEqual([]);
    }
  });

  it("allows a quote from an invited recipient", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const createdQuote = {
      publicId: quotePublicId,
      version: 1,
      summary: "Solar repair service",
      amount: "50.00",
      currencyCode: "USD",
      validUntil: null,
      status: "sent",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    const tx = {
      execute: async () => ({ rows: [{ status: "open" }] }),
      select: vi.fn()
        .mockReturnValueOnce(queryResult([{
          recipientId: 5,
          requestId: 10,
          requestTitle: "Solar repair",
          customerAccountId: 2,
        }]))
        .mockReturnValueOnce(queryResult([{ status: "invited" }]))
        .mockReturnValueOnce(queryResult([])),
      update: () => ({ set: () => ({ where: async () => [] }) }),
      insert: () => ({
        values: () => ({ returning: async () => [createdQuote] }),
      }),
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/me/provider/requests/${requestPublicId}/quotes`,
      { summary: "Solar repair service", amount: 50 },
      headers,
    );

    expect(response.status).toBe(201);
    expect(response.body.status).toBe("sent");
  });

  it("rejects quote submission when the locked request is already booked", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const insertedTables: unknown[] = [];
    const tx = {
      select: () => queryResult([{
        recipientId: 5,
        requestId: 10,
        requestTitle: "Solar repair",
        customerAccountId: 2,
      }]),
      execute: async () => ({ rows: [{ status: "booked" }] }),
      insert: (table: unknown) => {
        insertedTables.push(table);
        return { values: () => ({ returning: async () => [] }) };
      },
      update: vi.fn(),
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/me/provider/requests/${requestPublicId}/quotes`,
      { summary: "Solar repair service", amount: 50 },
      headers,
    );

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/no longer accepting quotations/i);
    expect(insertedTables).toEqual([]);
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("declines transactionally and withdraws the provider's sent quotes", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const updates: Array<{ table: unknown; values: unknown }> = [];
    const tx = {
      select: () => queryResult([{ recipientId: 5, requestId: 10 }]),
      execute: vi.fn(async () => ({ rows: [{ status: "quoted" }] })),
      update: (table: unknown) => ({
        set: (values: unknown) => {
          updates.push({ table, values });
          return { where: async () => [] };
        },
      }),
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/me/provider/requests/${requestPublicId}/decline`,
      {},
      headers,
    );

    expect(response.status).toBe(200);
    expect(tx.execute).toHaveBeenCalledOnce();
    expect(updates).toContainEqual({
      table: workersRequestRecipients,
      values: expect.objectContaining({ status: "declined" }),
    });
    expect(updates).toContainEqual({
      table: workersQuotes,
      values: expect.objectContaining({ status: "withdrawn" }),
    });
  });

  it("rejects accepting a sent quote when its recipient has declined", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const insertedTables: unknown[] = [];
    const tx = {
      execute: async () => ({
        rows: [{ id: 10, customer_account_id: 1, status: "quoted", title: "Solar repair" }],
      }),
      select: () => queryResult([{
        quoteId: 42,
        quotePublicId,
        quoteStatus: "sent",
        validUntil: null,
        recipientStatus: "declined",
        providerId: 7,
        providerOwnerAccountId: 9,
      }]),
      update: () => ({ set: () => ({ where: async () => [] }) }),
      insert: (table: unknown) => {
        insertedTables.push(table);
        return { values: () => ({ returning: async () => [] }) };
      },
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/service-requests/${requestPublicId}/quotes/${quotePublicId}/accept`,
      {},
      headers,
    );

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/provider is no longer available/i);
    expect(insertedTables).not.toContain(workersBookings);
  });

  it("does not decline after the request has been booked", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const updates: unknown[] = [];
    const tx = {
      select: () => queryResult([{ recipientId: 5, requestId: 10 }]),
      execute: async () => ({ rows: [{ status: "booked" }] }),
      update: (table: unknown) => ({
        set: () => {
          updates.push(table);
          return { where: async () => [] };
        },
      }),
    };
    (db as any).transaction = vi.fn(async (run: (transaction: any) => unknown) => run(tx));

    const response = await expressRequest(
      buildApp(),
      "POST",
      `/workers/me/provider/requests/${requestPublicId}/decline`,
      {},
      headers,
    );

    expect(response.status).toBe(409);
    expect(updates).toEqual([]);
  });
});

describe("SekayiWorkers booking status lifecycle", () => {
  const bookingPublicId = "44444444-4444-4444-8444-444444444444";
  const headers = {
    host: "localhost",
    origin: "http://localhost",
    cookie: "sekayi_account_session=opaque",
  };

  it("preserves valid customer and provider status transitions and their audit notifications", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const actions = [
      {
        actor: "customer",
        path: `/workers/me/bookings/${bookingPublicId}/status`,
        nextStatus: "cancelled",
        notificationAccountId: 9,
      },
      {
        actor: "provider",
        path: `/workers/me/provider/bookings/${bookingPublicId}/status`,
        nextStatus: "in_progress",
        notificationAccountId: 1,
      },
    ];

    for (const action of actions) {
      mockWorkersAccountQueries();
      const updatedRow = {
        publicId: bookingPublicId,
        status: action.nextStatus,
        completedAt: null,
      };
      const { tx, writes } = mockBookingStatusTransaction("confirmed", [updatedRow]);

      const response = await expressRequest(
        buildApp(),
        "PATCH",
        action.path,
        { status: action.nextStatus },
        headers,
      );

      expect(response.status).toBe(200);
      expect(response.body.status).toBe(action.nextStatus);
      expect(tx.update).toHaveBeenCalledOnce();
      expect(writes).toHaveLength(2);
      expect(writes).toContainEqual({
        table: workersNotifications,
        values: expect.objectContaining({
          accountId: action.notificationAccountId,
          eventType: "booking.status_changed",
        }),
      });
      expect(writes).toContainEqual({
        table: workersAuditEvents,
        values: expect.objectContaining({
          action: "booking.status_changed",
          metadata: expect.objectContaining({
            from: "confirmed",
            to: action.nextStatus,
          }),
        }),
      });
    }
  });

  it("rejects invalid transitions and does not write notifications or audits", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    const actions = [
      {
        path: `/workers/me/bookings/${bookingPublicId}/status`,
        nextStatus: "completed",
      },
      {
        path: `/workers/me/provider/bookings/${bookingPublicId}/status`,
        nextStatus: "completed",
      },
    ];

    for (const action of actions) {
      mockWorkersAccountQueries();
      const { tx, writes } = mockBookingStatusTransaction("confirmed");
      const response = await expressRequest(
        buildApp(),
        "PATCH",
        action.path,
        { status: action.nextStatus },
        headers,
      );

      expect(response.status).toBe(400);
      expect(tx.update).not.toHaveBeenCalled();
      expect(writes).toEqual([]);
    }
  });

  it("returns a conflict and rolls back notifications when a conditional status update loses a race", async () => {
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
    mockWorkersAccountQueries();
    const { tx, writes } = mockBookingStatusTransaction("confirmed", []);

    const response = await expressRequest(
      buildApp(),
      "PATCH",
      `/workers/me/bookings/${bookingPublicId}/status`,
      { status: "cancelled" },
      headers,
    );

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/status changed/i);
    expect(tx.update).toHaveBeenCalledOnce();
    expect(writes).toEqual([]);
  });
});
