import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import express from 'express'
import cookieParser from 'cookie-parser'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { drizzle } from 'drizzle-orm/node-postgres'
import { eq } from 'drizzle-orm'
import { products, sellers } from '@workspace/db/schema'
import {
  CreateProductBody, CreateProductResponse, GetProductResponse,
  ListProductsQueryParams, ListProductsResponse, UpdateProductBody, UpdateProductResponse,
} from '@workspace/api-zod'
import { expressRequest } from './support/express-request'

// Only bind the router to one transaction connection. This is NOT a Drizzle
// double: all builders, schema, SQL predicates, joins and writes are real.
const transaction = vi.hoisted(() => ({ db: null as any }))
vi.mock('@workspace/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@workspace/db')>()
  return { ...actual, db: new Proxy({}, {
    get: (_target, key) => {
      if (!transaction.db) throw new Error('Database used outside the rollback-only test transaction')
      const value = transaction.db[key]
      return typeof value === 'function' ? value.bind(transaction.db) : value
    },
  }) }
})
import { db, pool } from '@workspace/db'
import router from '../src/routes/marketplace'

// Tiny valid PNG/GIF files, not fake base64 placeholders. JPEG and the other
// supported types below also exercise exact byte decoding (not image rendering).
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9])
const dataUri = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`
const photos = [dataUri('image/png', png), dataUri('image/gif', gif), dataUri('image/jpeg', jpeg)]
const tag = `postgres-check-${randomUUID()}`
const app = express()
app.use(express.json({ limit: '10mb' }))
app.use(cookieParser())
app.use((req: any, _res, next) => { req.log = { error: vi.fn() }; next() })
app.use(router)
const ownerCookies = new Map<number, string>()
let defaultOwnerId: number | undefined
const request = (method: string, path: string, body?: unknown, ownerId: number | null = defaultOwnerId) => {
  const ownerCookie = ownerId === null || ownerId === undefined ? undefined : ownerCookies.get(ownerId)
  return expressRequest(app, method, path, body, {
    host: 'test.local',
    origin: 'http://test.local',
    ...(ownerCookie ? { cookie: ownerCookie } : {}),
  })
}

let client: Awaited<ReturnType<typeof pool.connect>> | undefined
let sellerId: number
let otherSellerId: number
let inventory: typeof products.$inferSelect[] = []
let sellerIds: number[] = []
let began = false

beforeAll(async () => {
  // Missing schema is an explicit failure. Never push/reset/seed schema here.
  pool.options.connectionTimeoutMillis = 5000
  client = await pool.connect()
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
  began = true
  await client.query("SET LOCAL statement_timeout = '5s'")
  await client.query("SET LOCAL idle_in_transaction_session_timeout = '60s'")
  transaction.db = drizzle(client)
  async function createSeller(label: string) {
    const response = await request('POST', '/sellers', {
      name: `${tag} ${label}`,
      whatsapp: 'test-only',
      location: 'Fixture Town',
      product: 'Test inventory',
    }, null)
    expect(response.status).toBe(201)
    const id = response.body.seller.id as number
    const setCookie = response.headers['set-cookie']
    const cookieValue = (Array.isArray(setCookie) ? setCookie[0] : setCookie)
      ?.split(';', 1)[0]
    expect(cookieValue).toMatch(/^sekayi_seller_owner=.+$/)
    ownerCookies.set(id, cookieValue!)
    return id
  }
  sellerId = await createSeller('MerchantProbe')
  otherSellerId = await createSeller('Other')
  sellerIds = [sellerId, otherSellerId]
  defaultOwnerId = sellerId
  // Insertion ID order disagrees with date order; several dates tie. A route
  // that sorts only by ID, only by date, or in ascending order must fail.
  inventory = await db.insert(products).values(Array.from({ length: 87 }, (_, index) => ({
    sellerId,
    name: index < 67 ? `Camera ${index}` : `Table ${index}`,
    details: 'DetailsProbe',
    price: (10 + index / 100).toFixed(2),
    category: index < 67 ? 'Electronics' : 'Furniture',
    description: 'DescriptionProbe',
    location: 'LocationProbe',
    image: photos[0],
    images: photos,
    createdAt: new Date(Date.UTC(2024, 0, 1 + index % 7)),
  }))).returning()
  await db.insert(products).values({
    sellerId: otherSellerId, name: 'Camera from another seller', details: '',
    price: '99.00', category: 'Electronics', description: '', location: '',
    image: photos[0], images: photos,
  })
})

afterAll(async () => {
  try {
    if (client) {
      try {
        if (began) await client.query('ROLLBACK')
      } finally {
        transaction.db = null
        client.release()
      }
    }
    if (sellerIds.length) {
      // Independent reads after rollback verify that both setup records and
      // route-created products vanished. Never delete by a broad predicate.
      const remainingProducts = await pool.query(
        'SELECT count(*)::int AS count FROM products WHERE seller_id = ANY($1::int[])', [sellerIds])
      const remainingSellers = await pool.query(
        'SELECT count(*)::int AS count FROM sellers WHERE id = ANY($1::int[])', [sellerIds])
      expect(remainingProducts.rows[0].count).toBe(0)
      expect(remainingSellers.rows[0].count).toBe(0)
    }
  } finally {
    await pool.end()
  }
})

const sorted = (rows: typeof inventory) => [...rows].sort(
  (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
const scoped = (query = '') => `/products?sellerId=${sellerId}${query ? `&${query}` : ''}`
async function create(overrides: Record<string, unknown> = {}) {
  const body = {
    sellerId, name: `${tag} Created`, details: 'Fixture Town', price: 15.25,
    category: 'Other', description: 'Fixture', location: 'Fixture Town', images: photos,
    ...overrides,
  }
  CreateProductBody.parse(body)
  const response = await request('POST', '/products', body)
  expect(response.status).toBe(201)
  CreateProductResponse.parse(response.body)
  return response.body
}
async function stored(id: number) {
  const [row] = await db.select().from(products).where(eq(products.id, id))
  return row
}

describe('catalogue SQL against real PostgreSQL', () => {
  it.each([
    ['', 87],
    ['search=cAmErA', 67],
    ['category=Electronics', 67],
    ['search=cAmErA&category=Electronics', 67],
    ['search=Camera&category=Furniture', 0],
    ['category=All', 87],
  ])('filters, orders and counts every page: %s', async (filter, total) => {
    const expected = sorted(total === 67 ? inventory.slice(0, 67) : total === 0 ? [] : inventory)
    const seen: number[] = []
    for (let offset = 0; offset < Math.max(total, 1); offset += 20) {
      const response = await request('GET', scoped(`${filter}&limit=20&offset=${offset}`))
      expect(response.status).toBe(200)
      ListProductsResponse.parse(response.body)
      expect(response.headers['x-total-count']).toBe(String(total))
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.body.map((p: any) => p.id)).toEqual(expected.slice(offset, offset + 20).map((p) => p.id))
      for (const product of response.body) {
        expect(product.images).toEqual([])
        expect(product.image).toBe('')
        expect(product.imageUrl).toMatch(new RegExp(`^/products/${product.id}/image\\?v=\\d+$`))
      }
      expect(JSON.stringify(response.body)).not.toContain('data:image')
      seen.push(...response.body.map((p: any) => p.id))
    }
    expect(new Set(seen).size).toBe(total)
    const beyond = await request('GET', scoped(`${filter}&limit=20&offset=${total + 20}`))
    expect(beyond.status).toBe(200)
    expect(beyond.body).toEqual([])
    expect(beyond.headers['x-total-count']).toBe(String(total))
  })

  it.each(['DetailsProbe', 'descriptionprobe', 'LOCATIONPROBE', 'electronics', 'merchantprobe'])(
    'ILIKE searches product fields and joined seller name: %s', async (search) => {
      const response = await request('GET', scoped(`search=${search}`))
      expect(response.status).toBe(200)
      const expected = search === 'electronics' ? 67 : 87
      expect(response.body).toHaveLength(expected)
      expect(response.headers['x-total-count']).toBe(String(expected))
    })

  it('seller inventory has no implicit limit; popular uses real random SQL without assuming an order', async () => {
    const complete = await request('GET', scoped())
    expect(complete.status).toBe(200)
    expect(complete.body.map((p: any) => p.id)).toEqual(sorted(inventory).map((p) => p.id))
    for (const query of ['popular=true', 'popular=true&limit=7']) {
      const response = await request('GET', scoped(query))
      expect(response.status).toBe(200)
      expect(response.body).toHaveLength(query.includes('limit') ? 7 : 20)
      expect(response.headers['x-total-count']).toBe('87')
      const ids = response.body.map((p: any) => p.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids.every((id: number) => inventory.some((p) => p.id === id))).toBe(true)
    }
  })

  it.each(['limit=0', 'limit=101', 'offset=-1', 'sellerId=0', 'popular=yes'])(
    'rejects invalid query contract: %s', async (query) => {
      expect((await request('GET', `/products?${query}`)).status).toBe(400)
    })
})

describe('gallery writes and reads through PostgreSQL JSONB', () => {
  it('creates three photos, then preserves them on omitted-gallery text/price PATCH', async () => {
    const product = await create()
    expect(product.images).toEqual(photos)
    expect(product.image).toBe(photos[0])
    expect(await stored(product.id)).toMatchObject({ images: photos, image: photos[0], price: '15.25' })
    const response = await request('PATCH', `/products/${product.id}`, {
      name: `${tag} Changed`, price: 37.25, description: 'Updated text',
    })
    expect(response.status).toBe(200)
    UpdateProductResponse.parse(response.body)
    const reloaded = await request('GET', `/products/${product.id}`)
    GetProductResponse.parse(reloaded.body)
    expect(reloaded.body).toMatchObject({ price: 37.25, images: photos, image: photos[0], description: 'Updated text' })
    expect(await stored(product.id)).toMatchObject({ price: '37.25', images: photos, image: photos[0] })
  })

  it.each([
    ['unchanged', photos], ['remove first', photos.slice(1)],
    ['remove middle', [photos[0], photos[2]]], ['remove all', []],
  ])('persists explicit gallery updates: %s', async (_label, images) => {
    const product = await create()
    const response = await request('PATCH', `/products/${product.id}`, { images })
    expect(response.status).toBe(200)
    const expected = { images, image: images[0] || '📦' }
    expect(response.body).toMatchObject(expected)
    expect(await stored(product.id)).toMatchObject(expected)
    const detail = await request('GET', `/products/${product.id}`)
    expect(detail.status).toBe(200)
    expect(detail.body).toMatchObject(expected)
    const primary = await request('GET', `/products/${product.id}/image`)
    expect(primary.status).toBe(images.length ? 200 : 404)
    if (images.length) {
      expect(primary.bytes).toEqual(Buffer.from(images[0].split(',')[1], 'base64'))
    }
  })

  it('rejects galleries over three photos without changing a test record', async () => {
    const product = await create()
    const response = await request('PATCH', `/products/${product.id}`, { images: [...photos, photos[0]] })
    expect(response.status).toBe(400)
    expect(await stored(product.id)).toMatchObject({ images: photos, image: photos[0] })
    expect((await request('POST', '/products', {
      sellerId, name: 'Invalid', details: '', price: 10, category: 'Other',
      description: '', location: '', images: [...photos, photos[0]],
    })).status).toBe(400)
  })
})

describe('primary image binary responses and missing records', () => {
  it.each([
    ['image/png', png], ['image/gif', gif], ['image/jpeg', jpeg],
    ['image/webp', Buffer.from('RIFF-test-WEBP')], ['image/avif', Buffer.from('ftypavif-test')],
    ['image/bmp', Buffer.from('BM-test')], ['image/PNG', png],
  ])('decodes exact bytes and supplies MIME/cache headers: %s', async (mime, bytes) => {
    const product = await create({ images: [dataUri(mime, bytes)] })
    const response = await request('GET', `/products/${product.id}/image`)
    expect(response.status).toBe(200)
    expect(response.bytes).toEqual(bytes)
    // MIME types are case-insensitive; Express preserves a supplied subtype.
    expect(String(response.headers['content-type']).toLowerCase()).toBe(mime.toLowerCase())
    expect(Number(response.headers['content-length'])).toBe(bytes.length)
    expect(response.headers['cache-control']).toBe('public, max-age=3600')
    expect(response.headers['x-content-type-options']).toBe('nosniff')
  })

  it.each(['📦', 'https://example.invalid/photo.png', 'data:image/png;base64,', 'data:image/png,not-base64',
    'data:image/svg+xml;base64,PHN2Zy8+', 'data:text/plain;base64,aGVsbG8='])(
    'returns JSON 404 for absent/non-supported primary image: %s', async (image) => {
      const product = await create({ images: [], image })
      const response = await request('GET', `/products/${product.id}/image`)
      expect(response.status).toBe(404)
      expect(response.headers['content-type']).toContain('application/json')
      expect(response.body.error).toEqual(expect.any(String))
      expect(response.headers['cache-control']).toBeUndefined()
    })

  it('returns 404 for a guaranteed-missing test-created ID, never a guessed existing ID', async () => {
    const product = await create()
    expect((await request('DELETE', `/products/${product.id}`)).status).toBe(204)
    for (const [method, path, body] of [
      ['GET', `/products/${product.id}`, undefined],
      ['GET', `/products/${product.id}/image`, undefined],
      ['PATCH', `/products/${product.id}`, { name: 'Missing' }],
      ['DELETE', `/products/${product.id}`, undefined],
    ] as const) {
      const response = await request(method, path, body)
      expect(response.status).toBe(404)
      expect(response.body.error).toEqual(expect.any(String))
    }
  })
})

describe('source OpenAPI contract and generated runtime validators', () => {
  it('keeps pagination, lightweight listings, gallery and binary-image contracts aligned', () => {
    const spec = parse(readFileSync('lib/api-spec/openapi.yaml', 'utf8'))
    const listing = spec.paths['/products'].get
    const params = Object.fromEntries(listing.parameters.map((p: any) => [p.name, p.schema]))
    expect(params.limit).toMatchObject({ type: 'integer', minimum: 1, maximum: 100 })
    expect(params.offset).toMatchObject({ type: 'integer', minimum: 0 })
    expect(listing.responses['200'].headers['X-Total-Count'].schema.type).toBe('integer')
    const schemas = spec.components.schemas
    for (const name of ['Product', 'ProductInput', 'ProductUpdate']) {
      expect(schemas[name].properties.images).toMatchObject({ type: 'array', maxItems: 3, items: { type: 'string' } })
    }
    for (const name of ['ProductInput', 'ProductUpdate']) {
      expect(schemas[name].required || []).not.toContain('images')
      expect(schemas[name].required || []).not.toContain('image')
    }
    expect(schemas.Product.properties.imageUrl.type).toBe('string')
    const image = spec.paths['/products/{productId}/image'].get.responses
    expect(image['200'].content['image/*'].schema).toEqual({ type: 'string', format: 'binary' })
    expect(image['404'].$ref).toBe('#/components/responses/NotFound')
    expect(ListProductsQueryParams.parse({ limit: '20', offset: '60' })).toMatchObject({ limit: 20, offset: 60 })
    expect(UpdateProductBody.parse({ name: 'Text only' })).not.toHaveProperty('images')
    expect(UpdateProductBody.parse({ images: [] }).images).toEqual([])
  })
})
