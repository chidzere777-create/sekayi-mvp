import { createServer } from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
}));

const clerkMock = vi.hoisted(() => ({
  getUser: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: dbMock,
  riders: {
    id: {},
    name: {},
    whatsapp: {},
    location: {},
    vehicle: {},
    managementTokenHash: {},
  },
}));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (req: any, _res: unknown, next: () => void) => {
    req.testAuth = { userId: req.get("x-test-user-id") || null };
    next();
  },
  getAuth: (req: any) => req.testAuth ?? { userId: null },
  clerkClient: { users: { getUser: (userId: string) => clerkMock.getUser(userId) } },
}));

import { createApp } from "../src/app";

function queryBuilder(rows: unknown[]) {
  const builder: any = {
    from: vi.fn(() => builder),
    where: vi.fn(() => builder),
    orderBy: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    offset: vi.fn(() => builder),
    then: (resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return builder;
}

function insertBuilder(rows: unknown[]) {
  const builder: any = {
    values: vi.fn(() => builder),
    onConflictDoNothing: vi.fn(() => builder),
    returning: vi.fn(async () => rows),
  };
  return builder;
}

function updateBuilder(rows: unknown[]) {
  const builder: any = {
    set: vi.fn(() => builder),
    where: vi.fn(() => builder),
    returning: vi.fn(async () => rows),
  };
  return builder;
}

const pngDataUrl = `data:image/png;base64,${Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]).toString("base64")}`;

function publishBody(key: string) {
  return {
    bulkImportKey: key,
    product: {
      sellerId: 7,
      name: "Preview test listing",
      details: "Test listing",
      price: 10,
      category: "Home",
      description: "A test listing",
      location: "Harare",
      images: [pngDataUrl],
    },
  };
}

describe("production bulk-listing authorization and publish routes", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SEKAYI_ADMIN_EMAILS", "admin@example.com");
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test API did not bind to loopback.");
    baseUrl = `http://127.0.0.1:${address.port}/api`;
  });

  beforeEach(() => {
    vi.stubEnv("SEKAYI_ADMIN_EMAILS", "admin@example.com");
    vi.stubEnv("SEKAYI_JOBS_ENABLED", "false");
    dbMock.select.mockReset();
    dbMock.insert.mockReset();
    dbMock.update.mockReset();
    clerkMock.getUser.mockReset().mockImplementation(async (userId: string) => ({
      emailAddresses: [{
        emailAddress: userId === "admin-user" ? "admin@example.com" : "other@example.com",
        verification: { status: "verified" },
      }],
    }));
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
    vi.unstubAllEnvs();
  });

  it("denies unauthenticated requests to bulk seller retrieval and publishing", async () => {
    const sellers = await fetch(`${baseUrl}/bulk-listings/sellers`);
    const publish = await fetch(`${baseUrl}/bulk-listings/publish`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl.replace(/\/api$/, "") },
      body: JSON.stringify(publishBody("2f9b048d-621a-4a58-a9d5-162579f81a85")),
    });

    expect(sellers.status).toBe(401);
    expect(publish.status).toBe(401);
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("keeps Market bulk-listing authentication active when Jobs is disabled or unset", async () => {
    for (const setting of ["false", undefined]) {
      if (setting === undefined) delete process.env.SEKAYI_JOBS_ENABLED;
      else vi.stubEnv("SEKAYI_JOBS_ENABLED", setting);

      const response = await fetch(`${baseUrl}/bulk-listings/sellers`);
      expect(response.status).toBe(401);
    }
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("denies signed-in users whose verified email is not allowlisted", async () => {
    const response = await fetch(`${baseUrl}/bulk-listings/sellers`, {
      headers: { "x-test-user-id": "not-admin" },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "This account is not authorized for administration.",
    });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("fails closed if the server-side administrator allowlist is empty", async () => {
    vi.stubEnv("SEKAYI_ADMIN_EMAILS", "");
    const response = await fetch(`${baseUrl}/bulk-listings/sellers`, {
      headers: { "x-test-user-id": "admin-user" },
    });

    expect(response.status).toBe(403);
    expect(clerkMock.getUser).not.toHaveBeenCalled();
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("requires an administrator session and same-origin request before publishing", async () => {
    dbMock.select.mockReturnValueOnce(queryBuilder([{ id: 7 }]));
    const crossOrigin = await fetch(`${baseUrl}/bulk-listings/publish`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-user-id": "admin-user",
        origin: "https://untrusted.example",
      },
      body: JSON.stringify(publishBody("a47c8cf2-0492-48a1-97fc-5db3e3ec2d3d")),
    });

    expect(crossOrigin.status).toBe(403);
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("serves seller assignment and publishes as an authorized admin in production mode", async () => {
    dbMock.select
      .mockReturnValueOnce(queryBuilder([{ count: 1 }]))
      .mockReturnValueOnce(queryBuilder([{
        id: 7,
        name: "Harare Crafts",
        location: "Harare",
        product: "Handmade goods",
        createdAt: new Date(),
        updatedAt: new Date(),
      }]))
      .mockReturnValueOnce(queryBuilder([{ sellerId: 7 }]));
    const sellersResponse = await fetch(`${baseUrl}/bulk-listings/sellers?limit=50&offset=0`, {
      headers: { "x-test-user-id": "admin-user" },
    });

    expect(sellersResponse.status).toBe(200);
    expect(sellersResponse.headers.get("x-total-count")).toBe("1");
    expect(await sellersResponse.json()).toEqual([{
      id: 7,
      name: "Harare Crafts",
      location: "Harare",
      product: "Handmade goods",
      productCount: 1,
    }]);

    dbMock.select.mockReset().mockReturnValueOnce(queryBuilder([{ id: 7 }]));
    const created = { id: 81, sellerId: 7, name: "Preview test listing" };
    dbMock.insert.mockReturnValueOnce(insertBuilder([created]));
    const origin = baseUrl.replace(/\/api$/, "");
    const publishResponse = await fetch(`${baseUrl}/bulk-listings/publish`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-user-id": "admin-user",
        origin,
      },
      body: JSON.stringify(publishBody("bd988e5c-417f-49c7-9cf8-347e6ab979d5")),
    });

    expect(publishResponse.status).toBe(201);
    expect(await publishResponse.json()).toEqual({
      productId: 81,
      sellerId: 7,
      name: "Preview test listing",
      replayed: false,
    });
    expect(dbMock.insert).toHaveBeenCalledTimes(1);
    expect(dbMock.insert.mock.results[0].value.values.mock.calls[0][0]).toMatchObject({
      sellerId: 7,
      bulkImportKey: "bd988e5c-417f-49c7-9cf8-347e6ab979d5",
    });
  });

  it("rejects an allowlisted email when Clerk does not mark it verified", async () => {
    clerkMock.getUser.mockResolvedValueOnce({
      emailAddresses: [{
        emailAddress: "admin@example.com",
        verification: { status: "unverified" },
      }],
    });
    const response = await fetch(`${baseUrl}/bulk-listings/sellers`, {
      headers: { "x-test-user-id": "unverified-admin" },
    });

    expect(response.status).toBe(403);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("issues a legacy ownership recovery code only for an authorized admin and unowned record", async () => {
    const origin = baseUrl.replace(/\/api$/, "");

    const unauth = await fetch(`${baseUrl}/bulk-listings/ownership-claims`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ recordType: "seller", recordId: 7, identityVerified: true }),
    });
    expect(unauth.status).toBe(401);

    const nonAdmin = await fetch(`${baseUrl}/bulk-listings/ownership-claims`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user-id": "not-admin", origin },
      body: JSON.stringify({ recordType: "seller", recordId: 7, identityVerified: true }),
    });
    expect(nonAdmin.status).toBe(403);

    dbMock.update.mockReturnValueOnce(updateBuilder([{ id: 7 }]));
    const claimed = await fetch(`${baseUrl}/bulk-listings/ownership-claims`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user-id": "admin-user", origin },
      body: JSON.stringify({ recordType: "seller", recordId: 7, identityVerified: true }),
    });
    expect(claimed.status).toBe(200);
    const body = await claimed.json();
    expect(body).toMatchObject({ recordType: "seller", recordId: 7 });
    expect(typeof body.recoveryCode).toBe("string");
    expect(body.recoveryCode.length).toBeGreaterThanOrEqual(20);

    dbMock.update.mockReturnValueOnce(updateBuilder([]));
    const alreadyOwned = await fetch(`${baseUrl}/bulk-listings/ownership-claims`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user-id": "admin-user", origin },
      body: JSON.stringify({ recordType: "seller", recordId: 7, identityVerified: true }),
    });
    expect(alreadyOwned.status).toBe(409);
  });
});
