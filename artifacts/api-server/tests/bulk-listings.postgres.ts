import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { expressRequest } from "./support/express-request";
import bulkListingsRouter from "../src/routes/bulkListings";

const clerkMock = vi.hoisted(() => ({
  getUser: vi.fn(),
}));
vi.mock("@clerk/express", () => ({
  getAuth: () => ({ userId: "isolated-postgres-admin" }),
  clerkClient: { users: { getUser: (userId: string) => clerkMock.getUser(userId) } },
}));

process.env.SEKAYI_ADMIN_EMAILS = "test-admin@example.com";
clerkMock.getUser.mockResolvedValue({
  emailAddresses: [{
    emailAddress: "test-admin@example.com",
    verification: { status: "verified" },
  }],
});

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use((req: any, _res, next) => {
  req.log = { error: () => {} };
  next();
});
app.use("/api", bulkListingsRouter);

const pngDataUrl = `data:image/png;base64,${Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]).toString("base64")}`;
const invalidPngDataUrl = `data:image/png;base64,${Buffer.from("not png bytes").toString("base64")}`;
const request = (body: unknown) =>
  expressRequest(app, "POST", "/api/bulk-listings/publish", body, {
    host: "test.local",
    origin: "http://test.local",
  });
const keys: string[] = [];
let sellerId: number | undefined;

function input(bulkImportKey: string, overrides: Record<string, unknown> = {}) {
  keys.push(bulkImportKey);
  return {
    bulkImportKey,
    product: {
      sellerId,
      name: "Handwoven test basket",
      details: "Harare",
      price: 18.5,
      category: "Home",
      description: "A disposable PostgreSQL test listing.",
      location: "Harare",
      images: [pngDataUrl],
      ...overrides,
    },
  };
}

async function productsFor(key: string) {
  return pool.query(
    `SELECT id, seller_id, bulk_import_key, name, description, category, price, image, images
       FROM products WHERE bulk_import_key = $1`,
    [key],
  );
}

describe("bulk photo publishing against real PostgreSQL", () => {
  beforeAll(async () => {
    pool.options.connectionTimeoutMillis = 5000;
    const identity = await pool.query(`
      SELECT current_setting('server_version') AS version,
             current_database() AS database,
             inet_server_addr()::text AS host,
             (inet_server_addr() <<= inet '127.0.0.0/8'
              OR inet_server_addr() <<= inet '::1/128') AS is_loopback,
             inet_server_port() AS port
    `);
    const server = identity.rows[0];
    const target = new URL(process.env.DATABASE_URL!);
    expect(server.database).toBe(decodeURIComponent(target.pathname.slice(1)));
    expect(server.database).toMatch(/_test(?:_|$)/);
    expect(server.is_loopback).toBe(true);
    expect(server.port).toBe(5432);
    expect(server.version).toMatch(/^16\./);
    console.info(`[postgres-bulk-photo] PostgreSQL ${server.version}; isolated ${server.host}:${server.port}/${server.database}`);

    const [sellerCount, productCount] = await Promise.all([
      pool.query("SELECT count(*)::int AS count FROM sellers"),
      pool.query("SELECT count(*)::int AS count FROM products"),
    ]);
    expect(sellerCount.rows[0].count).toBe(0);
    expect(productCount.rows[0].count).toBe(0);
    const createdSeller = await pool.query(
      `INSERT INTO sellers (name, whatsapp, location, product)
       VALUES ($1, 'test-only', 'Harare', 'Disposable photo listing fixtures')
       RETURNING id`,
      [`bulk-photo-test-${randomUUID()}`],
    );
    sellerId = createdSeller.rows[0].id;
  });

  afterAll(async () => {
    try {
      if (keys.length) {
        const inserted = await pool.query(
          "SELECT id FROM products WHERE bulk_import_key = ANY($1::uuid[])",
          [keys],
        );
        const ids = inserted.rows.map((row) => row.id);
        if (ids.length) {
          await pool.query("DELETE FROM products WHERE id = ANY($1::int[])", [ids]);
        }
        expect((await pool.query(
          "SELECT count(*)::int AS count FROM products WHERE bulk_import_key = ANY($1::uuid[])",
          [keys],
        )).rows[0].count).toBe(0);
      }
      if (sellerId !== undefined) {
        await pool.query("DELETE FROM sellers WHERE id = $1", [sellerId]);
        expect((await pool.query(
          "SELECT count(*)::int AS count FROM sellers WHERE id = $1",
          [sellerId],
        )).rows[0].count).toBe(0);
      }
    } finally {
      await pool.end();
    }
  });

  it("creates once and returns the original listing on same-key retry", async () => {
    const key = randomUUID();
    const firstInput = input(key, { name: "First basket name" });
    const first = await request(firstInput);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      sellerId, name: "First basket name", replayed: false,
    });

    const retry = await request(input(key, {
      name: "Changed retry must not overwrite",
      description: "Different retry payload.",
      price: 99,
    }));
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({
      productId: first.body.productId,
      sellerId,
      name: "First basket name",
      replayed: true,
    });

    const rows = await productsFor(key);
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0]).toMatchObject({
      id: first.body.productId,
      seller_id: sellerId,
      bulk_import_key: key,
      name: "First basket name",
      description: "A disposable PostgreSQL test listing.",
      category: "Home",
      price: "18.50",
      images: [pngDataUrl],
    });
  });

  it("creates exactly one product for simultaneous requests with the same UUID", async () => {
    const key = randomUUID();
    const payload = input(key);
    const [left, right] = await Promise.all([request(payload), request(payload)]);
    expect([left.status, right.status].sort()).toEqual([200, 201]);
    const created = left.status === 201 ? left : right;
    const replay = left.status === 200 ? left : right;
    expect(created.body.replayed).toBe(false);
    expect(replay.body).toMatchObject({
      productId: created.body.productId,
      sellerId,
      replayed: true,
    });
    const rows = await productsFor(key);
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].id).toBe(created.body.productId);
  });

  it("allows the same key to be retried after a rejected request", async () => {
    const key = randomUUID();
    const invalid = input(key, { images: [invalidPngDataUrl] });
    const failed = await request(invalid);
    expect(failed.status).toBe(400);
    expect((await productsFor(key)).rowCount).toBe(0);

    const retried = await request(input(key));
    expect(retried.status).toBe(201);
    expect(retried.body).toMatchObject({ sellerId, replayed: false });
    expect((await productsFor(key)).rowCount).toBe(1);
  });

  it("creates separate products for different UUIDs", async () => {
    const firstKey = randomUUID();
    const secondKey = randomUUID();
    const first = await request(input(firstKey));
    const second = await request(input(secondKey));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.productId).not.toBe(second.body.productId);
    expect((await pool.query(
      "SELECT id, bulk_import_key FROM products WHERE bulk_import_key = ANY($1::uuid[]) ORDER BY bulk_import_key",
      [[firstKey, secondKey]],
    )).rows).toHaveLength(2);
  });
});
