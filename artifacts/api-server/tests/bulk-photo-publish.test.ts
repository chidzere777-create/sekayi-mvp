import { createServer } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
}));
const clerkMock = vi.hoisted(() => ({
  getAuth: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@workspace/db", () => ({ db: dbMock }));
vi.mock("@clerk/express", () => ({
  getAuth: (req: unknown) => clerkMock.getAuth(req),
  clerkClient: { users: { getUser: (userId: string) => clerkMock.getUser(userId) } },
}));

import bulkListingsRouter from "../src/routes/bulkListings";

const pngDataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64")}`;

const selectBuilder = (rows: unknown[]) => {
  const builder: any = {
    from: vi.fn(() => builder),
    where: vi.fn(() => builder),
    limit: vi.fn(async () => rows),
  };
  return builder;
};

const insertBuilder = (rows: unknown[]) => {
  const builder: any = {
    values: vi.fn(() => builder),
    onConflictDoNothing: vi.fn(() => builder),
    returning: vi.fn(async () => rows),
  };
  return builder;
};

describe("bulk photo publish endpoint", () => {
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  beforeEach(async () => {
    dbMock.select.mockReset();
    dbMock.insert.mockReset();
    process.env.SEKAYI_ADMIN_EMAILS = "admin@example.com";
    clerkMock.getAuth.mockReturnValue({ userId: "admin-user" });
    clerkMock.getUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "admin@example.com", verification: { status: "verified" } }],
    });
    const app = express();
    app.use(express.json({ limit: "10mb" }));
    app.use((req: any, _res, next) => {
      req.log = { error: vi.fn() };
      next();
    });
    app.use("/api", bulkListingsRouter);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind to loopback.");
    baseUrl = `http://127.0.0.1:${address.port}/api/bulk-listings/publish`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  const send = (bulkImportKey: string, productName = "Photo listing", description = "Handmade listing") =>
    fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(baseUrl).origin },
      body: JSON.stringify({
        bulkImportKey,
        product: {
          sellerId: 7,
          name: productName,
          details: "Harare",
          price: 10,
          category: "Home",
          description,
          location: "Harare",
          images: [pngDataUrl],
        },
      }),
    });

  it("returns the original listing for a repeated key instead of inserting again", async () => {
    const key = "4c2f76ed-4b30-4d2c-b6cc-9b9259919a26";
    const created = { id: 41, sellerId: 7, name: "Photo listing" };
    const sellerRow = { id: 7 };
    dbMock.select
      .mockReturnValueOnce(selectBuilder([sellerRow]))
      .mockReturnValueOnce(selectBuilder([sellerRow]))
      .mockReturnValueOnce(selectBuilder([created]));
    const firstInsert = insertBuilder([created]);
    const replayInsert = insertBuilder([]);
    dbMock.insert.mockReturnValueOnce(firstInsert).mockReturnValueOnce(replayInsert);

    const first = await send(key);
    const replay = await send(key);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ productId: 41, sellerId: 7, name: "Photo listing", replayed: false });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ productId: 41, sellerId: 7, name: "Photo listing", replayed: true });
    expect(dbMock.insert).toHaveBeenCalledTimes(2);
    expect(firstInsert.values.mock.calls[0][0].bulkImportKey).toBe(key);
    expect(replayInsert.values.mock.calls[0][0].bulkImportKey).toBe(key);
    expect(replayInsert.onConflictDoNothing).toHaveBeenCalled();
  });

  it("does not create a product when the assigned seller is missing", async () => {
    dbMock.select.mockReturnValueOnce(selectBuilder([]));
    const response = await send("8de6089d-1383-4e55-9cff-850792a399a4");
    expect(response.status).toBe(404);
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects a photo whose bytes do not match the declared format", async () => {
    const key = "5d280836-523c-40d6-94a1-6b32ea088d34";
    const badImage = `data:image/png;base64,${Buffer.from("not a png").toString("base64")}`;
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(baseUrl).origin },
      body: JSON.stringify({
        bulkImportKey: key,
        product: {
          sellerId: 7,
          name: "Photo listing",
          details: "Harare",
          price: 10,
          category: "Home",
          description: "Handmade listing",
          location: "Harare",
          images: [badImage],
        },
      }),
    });
    expect(response.status).toBe(400);
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects incomplete product information before accessing the database", async () => {
    const response = await send("34fbb9c7-0eb7-474d-9c3c-a07c7e6fc0c4", "   ", "   ");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("Complete the product name") });
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });
});
