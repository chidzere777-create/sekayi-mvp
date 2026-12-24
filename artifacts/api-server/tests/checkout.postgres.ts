import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import express from 'express'
import cookieParser from 'cookie-parser'
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '@workspace/db/schema'
import { pool } from '@workspace/db'
import { expressRequest } from './support/express-request'

const database = vi.hoisted(() => ({ db: null as any }))
vi.mock('@workspace/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/db')>()
  return {
    ...actual,
    db: new Proxy({}, {
      get: (_target, key) => {
        if (!database.db) throw new Error('Database used before the isolated PostgreSQL pool was configured')
        const value = database.db[key]
        return typeof value === 'function' ? value.bind(database.db) : value
      },
    }),
  }
})
import router from '../src/routes/marketplace'

const app = express()
app.use(express.json({ limit: '10mb' }))
app.use(cookieParser())
app.use((req: any, _res, next) => { req.log = { error: vi.fn() }; next() })
app.use(router)
const sameOriginHeaders = { host: 'test.local', origin: 'http://test.local' }
const ownerCookies = new Map<number, string>()
const request = (body: unknown, buyerId: number) =>
  expressRequest(app, 'POST', `/buyers/${buyerId}/orders`, body, {
    ...sameOriginHeaders,
    ...(ownerCookies.has(buyerId) ? { cookie: ownerCookies.get(buyerId)! } : {}),
  })
const testDb = drizzle(pool, { schema })
const fixtures: Array<{
  buyerId?: number
  sellerIds: number[]
  productIds: number[]
  cartIds: number[]
}> = []
let serverInfo: { version: string; database: string; host: string; port: number; is_loopback: boolean }

beforeAll(async () => {
  database.db = testDb
  const result = await pool.query(`
    SELECT current_setting('server_version') AS version,
           current_database() AS database,
           inet_server_addr()::text AS host,
           (inet_server_addr() <<= inet '127.0.0.0/8'
            OR inet_server_addr() <<= inet '::1/128') AS is_loopback,
           inet_server_port() AS port
  `)
  serverInfo = result.rows[0]
  const target = new URL(process.env.DATABASE_URL!)
  expect(serverInfo.database).toBe(decodeURIComponent(target.pathname.slice(1)))
  expect(serverInfo.database).toMatch(/_test(?:_|$)/)
  expect(serverInfo.is_loopback).toBe(true)
  expect(serverInfo.port).toBe(5432)
  console.info(
    `[postgres-check] PostgreSQL ${serverInfo.version}; isolated ${serverInfo.host}:${serverInfo.port}/${serverInfo.database}`,
  )
})

async function createFixture() {
  const fixture = { sellerIds: [] as number[], productIds: [] as number[], cartIds: [] as number[] }
  fixtures.push(fixture)
  const tag = `checkout-pg-${randomUUID()}`

  const buyerResponse = await expressRequest(
    app,
    'POST',
    '/buyers',
    { name: `${tag} Buyer`, whatsapp: '0771000000', location: 'Harare' },
    sameOriginHeaders,
  )
  expect(buyerResponse.status).toBe(201)
  fixture.buyerId = buyerResponse.body.buyer.id
  const setCookie = buyerResponse.headers['set-cookie']
  const ownerCookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(';', 1)[0]
  expect(ownerCookie).toMatch(/^sekayi_buyer_owner=.+$/)
  ownerCookies.set(fixture.buyerId, ownerCookie!)

  const sellers = await pool.query(
    `INSERT INTO sellers (name, whatsapp, location, product)
     VALUES ($1, $2, $3, $4), ($5, $6, $7, $8) RETURNING id`,
    [`${tag} Seller One`, '0771111111', 'Harare', 'Test goods',
      `${tag} Seller Two`, '0772222222', 'Bulawayo', 'Test goods'],
  )
  fixture.sellerIds = sellers.rows.map((row) => row.id)

  const productRows = await pool.query(
    `INSERT INTO products
       (seller_id, name, details, price, category, description, location, image)
     VALUES
       ($1, $2, '', '10.00', 'Other', 'test fixture', 'Harare', '📦'),
       ($3, $4, '', '20.00', 'Other', 'test fixture', 'Bulawayo', '📦')
     RETURNING id, seller_id`,
    [fixture.sellerIds[0], `${tag} Product One`, fixture.sellerIds[1], `${tag} Product Two`],
  )
  fixture.productIds = productRows.rows.map((row) => row.id)

  const cart = await pool.query(
    'INSERT INTO carts (buyer_id, status) VALUES ($1, $2) RETURNING id',
    [fixture.buyerId, 'open'],
  )
  fixture.cartIds.push(cart.rows[0].id)
  await pool.query(
    `INSERT INTO cart_items (cart_id, product_id, quantity)
     VALUES ($1, $2, 2), ($1, $3, 1)`,
    [fixture.cartIds[0], fixture.productIds[0], fixture.productIds[1]],
  )
  return fixture
}

async function cleanupFixture(fixture: (typeof fixtures)[number]) {
  if (fixture.buyerId === undefined) return
  ownerCookies.delete(fixture.buyerId)
  await pool.query(
    'DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE buyer_id = $1)',
    [fixture.buyerId],
  )
  await pool.query('DELETE FROM orders WHERE buyer_id = $1', [fixture.buyerId])
  if (fixture.cartIds.length) {
    await pool.query('DELETE FROM cart_items WHERE cart_id = ANY($1::int[])', [fixture.cartIds])
    await pool.query('DELETE FROM carts WHERE id = ANY($1::int[])', [fixture.cartIds])
  }
  if (fixture.productIds.length) {
    await pool.query('DELETE FROM products WHERE id = ANY($1::int[])', [fixture.productIds])
  }
  await pool.query('DELETE FROM buyers WHERE id = $1', [fixture.buyerId])
  if (fixture.sellerIds.length) {
    await pool.query('DELETE FROM sellers WHERE id = ANY($1::int[])', [fixture.sellerIds])
  }
}

afterAll(async () => {
  try {
    for (const fixture of [...fixtures].reverse()) await cleanupFixture(fixture)
    for (const fixture of fixtures) {
      if (fixture.buyerId === undefined) continue
      const [orders, carts, buyers] = await Promise.all([
        pool.query('SELECT count(*)::int AS count FROM orders WHERE buyer_id = $1', [fixture.buyerId]),
        pool.query('SELECT count(*)::int AS count FROM carts WHERE id = ANY($1::int[])', [fixture.cartIds]),
        pool.query('SELECT count(*)::int AS count FROM buyers WHERE id = $1', [fixture.buyerId]),
      ])
      expect(orders.rows[0].count).toBe(0)
      expect(carts.rows[0].count).toBe(0)
      expect(buyers.rows[0].count).toBe(0)
    }
  } finally {
    database.db = null
    await pool.end()
  }
})

describe('checkout idempotency and transaction safety on real PostgreSQL', () => {
  it('serializes simultaneous retries, preserves NULL legacy orders, enforces uniqueness, and accepts a new attempt', async () => {
    const fixture = await createFixture()
    const buyerId = fixture.buyerId!
    const attemptId = randomUUID()
    const nextAttemptId = randomUUID()

    const legacy = await pool.query(
      `INSERT INTO orders (buyer_id, checkout_attempt_id, status, total, delivery_location)
       VALUES ($1, NULL, 'pending', '9.99', 'Legacy delivery') RETURNING id`,
      [buyerId],
    )
    const legacyOrderId = legacy.rows[0].id
    await pool.query(
      `INSERT INTO order_items (order_id, product_id, seller_id, quantity, unit_price)
       VALUES ($1, $2, $3, 1, '9.99')`,
      [legacyOrderId, fixture.productIds[0], fixture.sellerIds[0]],
    )

    const body = { checkoutAttemptId: attemptId }
    const [first, second] = await Promise.all([
      request(body, buyerId),
      request(body, buyerId),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 201])
    const created = [first, second].find((response) => response.status === 201)!
    const replay = [first, second].find((response) => response.status === 200)!
    expect(created.body).toMatchObject({ buyerId, replayed: false, status: 'pending' })
    expect(replay.body).toMatchObject({
      id: created.body.id,
      buyerId,
      replayed: true,
      items: created.body.items,
    })

    const attemptOrders = await pool.query(
      'SELECT id, buyer_id, checkout_attempt_id, status FROM orders WHERE buyer_id = $1 AND checkout_attempt_id = $2',
      [buyerId, attemptId],
    )
    expect(attemptOrders.rowCount).toBe(1)
    expect(attemptOrders.rows[0]).toMatchObject({
      id: created.body.id,
      buyer_id: buyerId,
      checkout_attempt_id: attemptId,
      status: 'pending',
    })
    const createdItems = await pool.query(
      'SELECT product_id, seller_id, quantity FROM order_items WHERE order_id = $1 ORDER BY product_id',
      [created.body.id],
    )
    expect(createdItems.rows).toEqual([
      { product_id: fixture.productIds[0], seller_id: fixture.sellerIds[0], quantity: 2 },
      { product_id: fixture.productIds[1], seller_id: fixture.sellerIds[1], quantity: 1 },
    ])
    const firstCart = await pool.query('SELECT status FROM carts WHERE id = $1', [fixture.cartIds[0]])
    expect(firstCart.rows[0].status).toBe('checked_out')

    const index = await pool.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = current_schema() AND indexname = 'orders_buyer_checkout_attempt_unique'`,
    )
    expect(index.rowCount).toBe(1)
    expect(index.rows[0].indexdef).toMatch(/CREATE UNIQUE INDEX/i)
    expect(index.rows[0].indexdef).toMatch(/checkout_attempt_id IS NOT NULL/i)
    let uniqueError: any
    try {
      await pool.query(
        `INSERT INTO orders (buyer_id, checkout_attempt_id, status, total, delivery_location)
         VALUES ($1, $2, 'pending', '1.00', 'duplicate probe')`,
        [buyerId, attemptId],
      )
    } catch (error) {
      uniqueError = error
    }
    expect(uniqueError?.code).toBe('23505')
    expect((await pool.query(
      'SELECT count(*)::int AS count FROM orders WHERE buyer_id = $1 AND checkout_attempt_id = $2',
      [buyerId, attemptId],
    )).rows[0].count).toBe(1)

    const nextCart = await pool.query(
      'INSERT INTO carts (buyer_id, status) VALUES ($1, $2) RETURNING id',
      [buyerId, 'open'],
    )
    const nextCartId = nextCart.rows[0].id
    fixture.cartIds.push(nextCartId)
    await pool.query(
      'INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1, $2, 3)',
      [nextCartId, fixture.productIds[0]],
    )
    const next = await request({ checkoutAttemptId: nextAttemptId }, buyerId)
    expect(next.status).toBe(201)
    expect(next.body).toMatchObject({ buyerId, replayed: false, status: 'pending' })
    expect(next.body.id).not.toBe(created.body.id)

    const attemptCounts = await pool.query(
      `SELECT checkout_attempt_id, count(*)::int AS count
       FROM orders WHERE buyer_id = $1 AND checkout_attempt_id IS NOT NULL
       GROUP BY checkout_attempt_id ORDER BY checkout_attempt_id`,
      [buyerId],
    )
    expect(attemptCounts.rows).toHaveLength(2)
    expect(attemptCounts.rows.every((row) => row.count === 1)).toBe(true)
    for (const orderId of [created.body.id, next.body.id]) {
      expect((await pool.query(
        'SELECT count(*)::int AS count FROM order_items WHERE order_id = $1',
        [orderId],
      )).rows[0].count).toBe(orderId === created.body.id ? 2 : 1)
      expect((await pool.query('SELECT status FROM carts WHERE id = $1', [
        orderId === created.body.id ? fixture.cartIds[0] : nextCartId,
      ])).rows[0].status).toBe('checked_out')
    }

    const preservedLegacyOrder = await pool.query(
      'SELECT id, checkout_attempt_id, status, total, delivery_location FROM orders WHERE id = $1',
      [legacyOrderId],
    )
    expect(preservedLegacyOrder.rows[0]).toEqual({
      id: legacyOrderId,
      checkout_attempt_id: null,
      status: 'pending',
      total: '9.99',
      delivery_location: 'Legacy delivery',
    })
    expect((await pool.query(
      'SELECT order_id, product_id, seller_id, quantity, unit_price FROM order_items WHERE order_id = $1',
      [legacyOrderId],
    )).rows).toEqual([{
      order_id: legacyOrderId,
      product_id: fixture.productIds[0],
      seller_id: fixture.sellerIds[0],
      quantity: 1,
      unit_price: '9.99',
    }])
  })

  it('rolls the entire checkout back when PostgreSQL rejects an order item insert', async () => {
    const fixture = await createFixture()
    const buyerId = fixture.buyerId!
    const attemptId = randomUUID()
    const failingProductId = Number(fixture.productIds[0])
    if (!Number.isSafeInteger(failingProductId) || failingProductId < 1) {
      throw new Error('Unexpected product ID in disposable PostgreSQL fixture')
    }
    const constraint = `checkout_test_reject_item_${failingProductId}`
    await pool.query(
      `ALTER TABLE order_items ADD CONSTRAINT "${constraint}"
       CHECK (product_id <> ${failingProductId}) NOT VALID`,
    )

    try {
      const result = await request({ checkoutAttemptId: attemptId }, buyerId)
      expect(result.status).toBe(500)
      expect((await pool.query(
        'SELECT count(*)::int AS count FROM orders WHERE buyer_id = $1 AND checkout_attempt_id = $2',
        [buyerId, attemptId],
      )).rows[0].count).toBe(0)
      expect((await pool.query(
        'SELECT count(*)::int AS count FROM order_items WHERE product_id = $1',
        [failingProductId],
      )).rows[0].count).toBe(0)
      expect((await pool.query(
        'SELECT status FROM carts WHERE id = $1',
        [fixture.cartIds[0]],
      )).rows[0].status).toBe('open')
    } finally {
      await pool.query(`ALTER TABLE order_items DROP CONSTRAINT IF EXISTS "${constraint}"`)
    }
  })
})
