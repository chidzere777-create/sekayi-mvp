import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@workspace/db/schema";
import { pool } from "@workspace/db";
import { hashSessionToken } from "../src/lib/sekayiAccountAuth";
import { ensureWorkersReferenceData } from "../src/lib/workersReferenceData";
import { expressRequest } from "./support/express-request";

const database = vi.hoisted(() => ({ db: null as any }));
vi.mock("@workspace/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/db")>();
  return {
    ...actual,
    db: new Proxy({}, {
      get: (_target, key) => {
        if (!database.db) {
          throw new Error("Database used before the isolated PostgreSQL pool was configured");
        }
        const value = database.db[key];
        return typeof value === "function" ? value.bind(database.db) : value;
      },
    }),
  };
});

import workersRouter from "../src/routes/workers";
import workersDisputesRouter from "../src/routes/workersDisputes";

const postgresEnabled = process.env.MARKETPLACE_POSTGRES_TESTS === "1";
const originalTransactionsEnabled = process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED;
const originalRateLimitSecret = process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
const testDb = drizzle(pool, { schema });
const fixtures: Array<{
  accountIds: number[];
  providerIds: number[];
  recipientIds: number[];
  quoteIds: number[];
  requestId?: number;
  bookingId?: number;
}> = [];
const app = express();
app.use(express.json());
app.use((req: any, _res, next) => {
  req.log = { error: vi.fn(), info: vi.fn() };
  next();
});
app.use(workersRouter);
app.use(workersDisputesRouter);

async function createFixture(providerCount: number) {
  const fixture = {
    accountIds: [] as number[],
    providerIds: [] as number[],
    recipientIds: [] as number[],
    quoteIds: [] as number[],
    bookingId: undefined as number | undefined,
  };
  fixtures.push(fixture);
  const tag = `workers-lifecycle-${randomUUID()}`;

  async function createAccount(role: "customer" | "provider") {
    const [account] = await testDb.insert(schema.sekayiAccounts).values({}).returning();
    fixture.accountIds.push(account.id);
    await testDb.insert(schema.sekayiAccountRoles).values({ accountId: account.id, role });
    const token = randomUUID();
    await testDb.insert(schema.sekayiAccountSessions).values({
      accountId: account.id,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    return { account, token };
  }

  const customer = await createAccount("customer");
  const providers = [];
  for (let index = 0; index < providerCount; index += 1) {
    const { account, token } = await createAccount("provider");
    const [provider] = await testDb
      .insert(schema.workersProviders)
      .values({ ownerAccountId: account.id, publicName: `${tag} Provider ${index + 1}` })
      .returning();
    fixture.providerIds.push(provider.id);
    providers.push({ account, provider, token });
  }

  const [category] = await testDb
    .select({ id: schema.workersCategories.id })
    .from(schema.workersCategories)
    .where(eq(schema.workersCategories.slug, "electrical-solar"))
    .limit(1);
  const [location] = await testDb
    .select({ id: schema.workersLocations.id })
    .from(schema.workersLocations)
    .where(eq(schema.workersLocations.slug, "harare"))
    .limit(1);
  if (!category || !location) {
    throw new Error("Workers reference data was not seeded in the disposable test database");
  }

  const [request] = await testDb
    .insert(schema.workersServiceRequests)
    .values({
      customerAccountId: customer.account.id,
      categoryId: category.id,
      locationId: location.id,
      title: `${tag} request`,
      description: "Request fixture for quote lifecycle concurrency testing.",
      status: "quoted",
    })
    .returning();
  fixture.requestId = request.id;

  const recipients = await testDb
    .insert(schema.workersRequestRecipients)
    .values(providers.map(({ provider }, index) => ({
      requestId: request.id,
      providerId: provider.id,
      recipientSlot: index + 1,
      status: "quoted",
      respondedAt: new Date(),
    })))
    .returning();
  fixture.recipientIds = recipients.map((recipient) => recipient.id);

  const quotes = await testDb
    .insert(schema.workersQuotes)
    .values(recipients.map((recipient) => ({
      recipientId: recipient.id,
      version: 1,
      summary: "Quote lifecycle test quote",
      amount: "100.00",
      currencyCode: "USD",
      status: "sent",
    })))
    .returning();
  fixture.quoteIds = quotes.map((quote) => quote.id);

  return {
    requestId: request.id,
    accountIds: fixture.accountIds,
    recipientIds: fixture.recipientIds,
    quoteIds: fixture.quoteIds,
    requestPublicId: request.publicId,
    customerAccountId: customer.account.id,
    providerAccountId: providers[0]?.account.id,
    providerId: providers[0]?.provider.id,
    customerToken: customer.token,
    providers: providers.map(({ token }) => token),
    quotePublicIds: quotes.map((quote) => quote.publicId),
  };
}

async function cleanupFixture(fixture: (typeof fixtures)[number]) {
  if (fixture.bookingId !== undefined) {
    const [dispute] = await testDb
      .select({ id: schema.workersDisputes.id })
      .from(schema.workersDisputes)
      .where(eq(schema.workersDisputes.bookingId, fixture.bookingId))
      .limit(1);
    if (dispute) {
      await testDb
        .delete(schema.workersDisputeEvidence)
        .where(eq(schema.workersDisputeEvidence.disputeId, dispute.id));
      await testDb
        .delete(schema.workersDisputeEntries)
        .where(eq(schema.workersDisputeEntries.disputeId, dispute.id));
      await testDb
        .delete(schema.workersDisputes)
        .where(eq(schema.workersDisputes.id, dispute.id));
    }
  }
  if (fixture.requestId !== undefined) {
    await testDb
      .delete(schema.workersBookings)
      .where(eq(schema.workersBookings.requestId, fixture.requestId));
  }
  if (fixture.accountIds.length) {
    await testDb
      .delete(schema.workersNotifications)
      .where(inArray(schema.workersNotifications.accountId, fixture.accountIds));
    await testDb
      .delete(schema.workersAuditEvents)
      .where(inArray(schema.workersAuditEvents.accountActorId, fixture.accountIds));
  }
  if (fixture.quoteIds.length) {
    await testDb
      .delete(schema.workersQuoteItems)
      .where(inArray(schema.workersQuoteItems.quoteId, fixture.quoteIds));
  }
  if (fixture.recipientIds.length) {
    await testDb
      .delete(schema.workersQuotes)
      .where(inArray(schema.workersQuotes.recipientId, fixture.recipientIds));
  }
  if (fixture.requestId !== undefined) {
    await testDb
      .delete(schema.workersRequestRecipients)
      .where(eq(schema.workersRequestRecipients.requestId, fixture.requestId));
    await testDb
      .delete(schema.workersServiceRequests)
      .where(eq(schema.workersServiceRequests.id, fixture.requestId));
  }
  if (fixture.providerIds.length) {
    await testDb
      .delete(schema.workersProviders)
      .where(inArray(schema.workersProviders.id, fixture.providerIds));
  }
  if (fixture.accountIds.length) {
    await testDb
      .delete(schema.sekayiAccountSessions)
      .where(inArray(schema.sekayiAccountSessions.accountId, fixture.accountIds));
    await testDb
      .delete(schema.sekayiAccountRoles)
      .where(inArray(schema.sekayiAccountRoles.accountId, fixture.accountIds));
    await testDb
      .delete(schema.sekayiAccounts)
      .where(inArray(schema.sekayiAccounts.id, fixture.accountIds));
  }
}

function post(path: string, token: string) {
  return expressRequest(app, "POST", path, {}, {
    host: "localhost",
    origin: "http://localhost",
    cookie: `sekayi_account_session=${token}`,
  });
}

function postJson(path: string, token: string, body: unknown) {
  return expressRequest(app, "POST", path, body, {
    host: "localhost",
    origin: "http://localhost",
    cookie: `sekayi_account_session=${token}`,
  });
}

function patchJson(path: string, token: string, body: unknown) {
  return expressRequest(app, "PATCH", path, body, {
    host: "localhost",
    origin: "http://localhost",
    cookie: `sekayi_account_session=${token}`,
  });
}

function get(path: string, token: string) {
  return expressRequest(app, "GET", path, {}, {
    host: "localhost",
    origin: "http://localhost",
    cookie: `sekayi_account_session=${token}`,
  });
}

async function createBookingFixture(providerCount = 1) {
  const fixture = await createFixture(providerCount);
  const [booking] = await testDb
    .insert(schema.workersBookings)
    .values({
      requestId: fixture.requestId,
      quoteId: fixture.quoteIds[0],
      providerId: fixture.providerId,
      customerAccountId: fixture.customerAccountId,
      status: "confirmed",
    })
    .returning();
  fixtures.at(-1)!.bookingId = booking.id;
  return { ...fixture, bookingPublicId: booking.publicId, bookingId: booking.id };
}

beforeAll(async () => {
  if (!postgresEnabled) return;
  database.db = testDb;
  process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = "true";
  process.env.WORKERS_RATE_LIMIT_HMAC_SECRET ||= "workers-rate-limit-test-secret-32-bytes-minimum";
  const server = (await pool.query(
    `SELECT current_database() AS database, inet_server_addr()::text AS host,
            (inet_server_addr() <<= inet '127.0.0.0/8'
             OR inet_server_addr() <<= inet '::1/128') AS is_loopback,
            inet_server_port() AS port`,
  )).rows[0];
  const target = new URL(process.env.DATABASE_URL!);
  expect(server.database).toBe(decodeURIComponent(target.pathname.slice(1)));
  expect(server.database).toMatch(/_test(?:_|$)/);
  expect(server.is_loopback).toBe(true);
  expect(server.port).toBe(5432);
  await ensureWorkersReferenceData();
});

afterAll(async () => {
  try {
    for (const fixture of [...fixtures].reverse()) {
      await cleanupFixture(fixture);
    }
  } finally {
    database.db = null;
    if (originalTransactionsEnabled === undefined) {
      delete process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED;
    } else {
      process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED = originalTransactionsEnabled;
    }
    if (originalRateLimitSecret === undefined) {
      delete process.env.WORKERS_RATE_LIMIT_HMAC_SECRET;
    } else {
      process.env.WORKERS_RATE_LIMIT_HMAC_SECRET = originalRateLimitSecret;
    }
    await pool.end();
  }
});

describe.skipIf(!postgresEnabled)("SekayiWorkers quote lifecycle on PostgreSQL", () => {
  it("allows only one of two concurrent quote acceptances to book a request", async () => {
    const fixture = await createFixture(2);
    const acceptances = await Promise.all(
      fixture.quotePublicIds.map((quotePublicId) =>
        post(
          `/workers/service-requests/${fixture.requestPublicId}/quotes/${quotePublicId}/accept`,
          fixture.customerToken,
        ),
      ),
    );

    expect(acceptances.map((response) => response.status).sort()).toEqual([201, 409]);
    const bookings = await testDb
      .select()
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.requestId, fixture.requestId));
    const quoteStatuses = await testDb
      .select({ status: schema.workersQuotes.status })
      .from(schema.workersQuotes)
      .where(inArray(schema.workersQuotes.id, fixture.quoteIds));
    expect(bookings).toHaveLength(1);
    expect(quoteStatuses.map((quote) => quote.status).sort()).toEqual(["accepted", "declined"]);
  });

  it("serializes a provider decline against acceptance of that provider's quote", async () => {
    const fixture = await createFixture(1);
    const acceptPath =
      `/workers/service-requests/${fixture.requestPublicId}/quotes/${fixture.quotePublicIds[0]}/accept`;
    const declinePath = `/workers/me/provider/requests/${fixture.requestPublicId}/decline`;
    const [acceptance, decline] = await Promise.all([
      post(acceptPath, fixture.customerToken),
      post(declinePath, fixture.providers[0]),
    ]);

    const bookings = await testDb
      .select()
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.requestId, fixture.requestId));
    const [recipient] = await testDb
      .select({ status: schema.workersRequestRecipients.status })
      .from(schema.workersRequestRecipients)
      .where(eq(schema.workersRequestRecipients.id, fixture.recipientIds[0]));
    const [quote] = await testDb
      .select({ status: schema.workersQuotes.status })
      .from(schema.workersQuotes)
      .where(eq(schema.workersQuotes.id, fixture.quoteIds[0]));

    if (acceptance.status === 201) {
      expect(decline.status).toBe(409);
      expect(bookings).toHaveLength(1);
      expect(quote.status).toBe("accepted");
      expect(recipient.status).toBe("quoted");
    } else {
      expect(acceptance.status).toBe(409);
      expect(decline.status).toBe(200);
      expect(bookings).toHaveLength(0);
      expect(quote.status).toBe("withdrawn");
      expect(recipient.status).toBe("declined");
    }
  });

  it("serializes a provider quote submission against acceptance", async () => {
    const fixture = await createFixture(2);
    const quoteLimitScope = "workers-quote-create";
    const previousLimitRows = await testDb
      .select({ keyHash: schema.workersRateLimitBuckets.keyHash })
      .from(schema.workersRateLimitBuckets)
      .where(eq(schema.workersRateLimitBuckets.scope, quoteLimitScope));
    const previousLimitKeys = new Set(previousLimitRows.map((row) => row.keyHash));

    try {
      const [submission, acceptance] = await Promise.all([
        postJson(
          `/workers/me/provider/requests/${fixture.requestPublicId}/quotes`,
          fixture.providers[1],
          { summary: "Additional solar repair quote", amount: 120 },
        ),
        post(
          `/workers/service-requests/${fixture.requestPublicId}/quotes/${fixture.quotePublicIds[0]}/accept`,
          fixture.customerToken,
        ),
      ]);

      expect(acceptance.status).toBe(201);
      expect([201, 409]).toContain(submission.status);

      const [request] = await testDb
        .select({ status: schema.workersServiceRequests.status })
        .from(schema.workersServiceRequests)
        .where(eq(schema.workersServiceRequests.id, fixture.requestId));
      const bookings = await testDb
        .select()
        .from(schema.workersBookings)
        .where(eq(schema.workersBookings.requestId, fixture.requestId));
      const quoteStatuses = await testDb
        .select({ status: schema.workersQuotes.status })
        .from(schema.workersQuotes)
        .where(inArray(schema.workersQuotes.recipientId, fixture.recipientIds));

      expect(request.status).toBe("booked");
      expect(bookings).toHaveLength(1);
      expect(quoteStatuses.map((quote) => quote.status)).not.toContain("sent");
    } finally {
      const currentLimitRows = await testDb
        .select({ keyHash: schema.workersRateLimitBuckets.keyHash })
        .from(schema.workersRateLimitBuckets)
        .where(eq(schema.workersRateLimitBuckets.scope, quoteLimitScope));
      const createdKeys = currentLimitRows
        .map((row) => row.keyHash)
        .filter((keyHash) => !previousLimitKeys.has(keyHash));
      if (createdKeys.length) {
        await testDb
          .delete(schema.workersRateLimitBuckets)
          .where(
            and(
              eq(schema.workersRateLimitBuckets.scope, quoteLimitScope),
              inArray(schema.workersRateLimitBuckets.keyHash, createdKeys),
            ),
          );
      }
    }
  });
});

describe.skipIf(!postgresEnabled)("SekayiWorkers booking status lifecycle on PostgreSQL", () => {
  it("allows valid customer and provider transitions with atomic notifications", async () => {
    const fixture = await createBookingFixture();
    const providerStart = await patchJson(
      `/workers/me/provider/bookings/${fixture.bookingPublicId}/status`,
      fixture.providers[0],
      { status: "in_progress" },
    );
    expect(providerStart.status).toBe(200);
    expect(providerStart.body.status).toBe("in_progress");

    const customerComplete = await patchJson(
      `/workers/me/bookings/${fixture.bookingPublicId}/status`,
      fixture.customerToken,
      { status: "completed" },
    );
    expect(customerComplete.status).toBe(200);
    expect(customerComplete.body.status).toBe("completed");

    const [booking] = await testDb
      .select({ status: schema.workersBookings.status, completedAt: schema.workersBookings.completedAt })
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.id, fixture.bookingId));
    expect(booking.status).toBe("completed");
    expect(booking.completedAt).toBeTruthy();

    const notifications = await pool.query(
      `SELECT id
       FROM workers_notifications
       WHERE account_id = ANY($1::int[])
         AND event_type = $2`,
      [fixture.accountIds, "booking.status_changed"],
    );
    expect(notifications.rows).toHaveLength(2);

    const auditEvents = await testDb
      .select()
      .from(schema.workersAuditEvents)
      .where(
        and(
          inArray(schema.workersAuditEvents.accountActorId, fixture.accountIds),
          eq(schema.workersAuditEvents.action, "booking.status_changed"),
          eq(schema.workersAuditEvents.subjectId, fixture.bookingPublicId),
        ),
      );
    expect(auditEvents).toHaveLength(2);
  });

  it("rejects invalid transitions and booking actions by non-owners", async () => {
    const fixture = await createBookingFixture(2);
    const invalidCustomerTransition = await patchJson(
      `/workers/me/bookings/${fixture.bookingPublicId}/status`,
      fixture.customerToken,
      { status: "in_progress" },
    );
    const invalidProviderTransition = await patchJson(
      `/workers/me/provider/bookings/${fixture.bookingPublicId}/status`,
      fixture.providers[0],
      { status: "completed" },
    );
    const nonOwnerProviderAction = await patchJson(
      `/workers/me/provider/bookings/${fixture.bookingPublicId}/status`,
      fixture.providers[1],
      { status: "in_progress" },
    );
    const nonCustomerAction = await patchJson(
      `/workers/me/bookings/${fixture.bookingPublicId}/status`,
      fixture.providers[0],
      { status: "cancelled" },
    );

    expect(invalidCustomerTransition.status).toBe(400);
    expect(invalidProviderTransition.status).toBe(400);
    expect(nonOwnerProviderAction.status).toBe(404);
    expect(nonCustomerAction.status).toBe(404);

    const [booking] = await testDb
      .select({ status: schema.workersBookings.status })
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.id, fixture.bookingId));
    expect(booking.status).toBe("confirmed");

    const notifications = await pool.query(
      `SELECT id
       FROM workers_notifications
       WHERE account_id = ANY($1::int[])
         AND event_type = $2`,
      [fixture.accountIds, "booking.status_changed"],
    );
    expect(notifications.rows).toHaveLength(0);
  });

  it("allows only one valid transition when customer cancellation races provider progress", async () => {
    const fixture = await createBookingFixture();
    const [customerCancellation, providerStart] = await Promise.all([
      patchJson(
        `/workers/me/bookings/${fixture.bookingPublicId}/status`,
        fixture.customerToken,
        { status: "cancelled" },
      ),
      patchJson(
        `/workers/me/provider/bookings/${fixture.bookingPublicId}/status`,
        fixture.providers[0],
        { status: "in_progress" },
      ),
    ]);

    const statuses = [customerCancellation.status, providerStart.status];
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect([400, 409]).toContain(statuses.find((status) => status !== 200));
    const successfulUpdate = customerCancellation.status === 200
      ? customerCancellation
      : providerStart;

    const [booking] = await testDb
      .select({ status: schema.workersBookings.status })
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.id, fixture.bookingId));
    expect(booking.status).toBe(successfulUpdate.body.status);

    const notifications = await pool.query(
      `SELECT id
       FROM workers_notifications
       WHERE account_id = ANY($1::int[])
         AND event_type = $2`,
      [fixture.accountIds, "booking.status_changed"],
    );
    expect(notifications.rows).toHaveLength(1);

    const auditEvents = await testDb
      .select()
      .from(schema.workersAuditEvents)
      .where(
        and(
          inArray(schema.workersAuditEvents.accountActorId, fixture.accountIds),
          eq(schema.workersAuditEvents.action, "booking.status_changed"),
          eq(schema.workersAuditEvents.subjectId, fixture.bookingPublicId),
        ),
      );
    expect(auditEvents).toHaveLength(1);
  });
});

describe.skipIf(!postgresEnabled)("SekayiWorkers dispute lifecycle on PostgreSQL", () => {
  it("opens disputes idempotently and restricts case access to the booking participants", async () => {
    const fixture = await createBookingFixture(2);
    const idempotencyKey = randomUUID();
    const path = `/workers/me/bookings/${fixture.bookingPublicId}/disputes`;
    const body = {
      reasonCode: "poor_workmanship",
      description: "The repair failed during normal use the same day.",
      requestedOutcome: "Please arrange a return visit.",
      idempotencyKey,
    };
    const first = await postJson(path, fixture.customerToken, body);
    expect(first.status).toBe(201);

    const replay = await postJson(path, fixture.customerToken, body);
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(first.body.id);
    expect(replay.body.replayed).toBe(true);

    const [booking] = await testDb
      .select({ status: schema.workersBookings.status })
      .from(schema.workersBookings)
      .where(eq(schema.workersBookings.id, fixture.bookingId));
    expect(booking.status).toBe("disputed");

    const providerView = await get(`/workers/me/disputes/${first.body.id}`, fixture.providers[0]);
    expect(providerView.status).toBe(200);
    expect(providerView.body.entries.some((entry: any) => entry.visibility === "admin_only")).toBe(false);
    const unrelatedProviderView = await get(`/workers/me/disputes/${first.body.id}`, fixture.providers[1]);
    expect(unrelatedProviderView.status).toBe(404);

    const providerResponse = await postJson(
      `/workers/me/disputes/${first.body.id}/messages`,
      fixture.providers[0],
      { body: "I will return to inspect the repair." },
    );
    expect(providerResponse.status).toBe(201);
    expect(providerResponse.body.status).toBe("under_review");
  });
});
