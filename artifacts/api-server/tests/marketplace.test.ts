import { beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import { makeProducts, photos, seller } from '../../../tests/fixtures/catalogue.mjs'
import { schema, memoryDb } from './support/memory-db'

const isolated = vi.hoisted(() => ({ db: null as any }))
vi.mock('@workspace/db', () => ({ db: new Proxy({}, {
  get: (_, key) => isolated.db[key],
}) }))
vi.mock('@workspace/db/schema', async () => (await import('./support/memory-db')).schema)
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...await importOriginal<any>(),
  ...Object.fromEntries(Object.entries(await import('./support/memory-db'))
    .filter(([key]) => ['eq', 'and', 'or', 'ilike', 'desc', 'count', 'sql'].includes(key))),
}))
import router from '../src/routes/marketplace'
import { CreateProductBody, UpdateProductBody, ListProductsQueryParams } from '@workspace/api-zod'

let state: any
const app = express()
app.use(express.json({ limit: '10mb' }))
app.use((req: any, _res, next) => { req.log = { error: vi.fn() }; next() })
app.use(router)

// Dispatch actual Express handlers without opening a network port or importing server startup.
async function request(method: string, path: string, body?: any) {
  const { Readable } = await import('node:stream')
  const req: any = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  req.method = method
  req.url = path
  req.headers = { ...(body === undefined ? {} : {
    'content-type': 'application/json', 'content-length': String(Buffer.byteLength(JSON.stringify(body))),
  }) }
  req.socket = {}
  const { ServerResponse } = await import('node:http')
  const res: any = new ServerResponse(req)
  return new Promise<any>((resolve, reject) => {
    res.end = (chunk: any) => {
      resolve({ status: res.statusCode, headers: res.getHeaders(),
        body: chunk ? JSON.parse(String(chunk)) : undefined })
      return res
    }
    app.handle(req, res, reject)
  })
}

beforeEach(() => {
  const memory = memoryDb()
  isolated.db = memory.db
  state = memory.state
  state.products = makeProducts()
  state.sellers = [{ ...seller }]
})

describe('real marketplace route catalogue contracts with isolated Drizzle fixtures', () => {
  it('limits homepage selection to 20 while reporting the complete total', async () => {
    const result = await request('GET', '/products?popular=true')
    expect(result.status).toBe(200)
    expect(result.body).toHaveLength(20)
    expect(result.headers['x-total-count']).toBe('87')
    expect(new Set(result.body.map((p: any) => p.id)).size).toBe(20)
    expect(result.body.map((p: any) => p.id)).toEqual(Array.from({ length: 20 }, (_, i) => 87 - i))
  })

  it.each([
    ['', 87], ['search=Camera', 67], ['category=Electronics', 67],
    ['search=cAmErA&category=Electronics', 67],
  ])('returns every match beyond page three: %s', async (filter, total) => {
    const seen: number[] = []
    const highest = total === 87 ? 87 : 67
    for (let offset = 0; offset < total; offset += 20) {
      const result = await request('GET', `/products?${filter}&limit=20&offset=${offset}`)
      expect(result.status).toBe(200)
      expect(result.headers['x-total-count']).toBe(String(total))
      expect(result.body.map((p: any) => p.id)).toEqual(
        Array.from({ length: Math.min(20, total - offset) }, (_, i) => highest - offset - i))
      seen.push(...result.body.map((p: any) => p.id))
    }
    expect(new Set(seen).size).toBe(total)
    const empty = await request('GET', `/products?${filter}&limit=20&offset=${total}`)
    expect(empty.body).toEqual([])
    expect(empty.headers['x-total-count']).toBe(String(total))
  })

  it('keeps listing JSON and its database projection lightweight, but detail retains the entire gallery', async () => {
    const listing = await request('GET', '/products?limit=20')
    expect(JSON.stringify(listing.body)).not.toContain('data:image')
    for (const p of listing.body) {
      expect(p.images).toEqual([])
      expect(p.image).toBe('')
      expect(p.imageUrl).toMatch(new RegExp(`^/products/${p.id}/image\\?v=`))
    }
    const projection = state.selections.find((s: any) => s?.product)?.product
    expect(projection).not.toHaveProperty('images')
    expect(projection).not.toBe(schema.products)
    const detail = await request('GET', '/products/1')
    expect(detail.status).toBe(200)
    expect(detail.body.images).toEqual(photos)
    expect(detail.body.image).toBe(photos[0])
  })

  it('does not paginate the seller inventory down to the homepage sample', async () => {
    const result = await request('GET', '/products?sellerId=1')
    expect(result.body).toHaveLength(87)
    const noMatches = await request('GET', '/products?search=not-a-fixture')
    expect(noMatches.body).toEqual([])
    expect(noMatches.headers['x-total-count']).toBe('0')
  })
})

describe('photo persistence through the real create/update routes', () => {
  it('preserves all three photos on text/price-only PATCH with omitted gallery', async () => {
    const result = await request('PATCH', '/products/1', { name: 'Changed', price: 37.25, description: 'Updated text' })
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ name: 'Changed', price: 37.25, description: 'Updated text', images: photos, image: photos[0] })
    expect((await request('GET', '/products/1')).body.images).toEqual(photos)
    expect(state.writes[0]).not.toHaveProperty('images')
  })

  it.each([
    ['unchanged gallery', photos],
    ['remove first', photos.slice(1)],
    ['remove middle', [photos[0], photos[2]]],
    ['remove all', []],
  ])('derives the primary image from images on PATCH: %s', async (_label, images) => {
    const body = { name: 'Changed', price: 31.5, images }
    expect(body).not.toHaveProperty('image')
    const result = await request('PATCH', '/products/1', body)
    expect(result.status).toBe(200)
    const primary = images[0] || '📦'
    expect(result.body).toMatchObject({ price: 31.5, images, image: primary })
    const reloaded = await request('GET', '/products/1')
    expect(reloaded.body.images).toEqual(images)
    expect(reloaded.body.image).toBe(primary)
  })

  it('creates a three-photo product without requiring a duplicate image field', async () => {
    const body = { sellerId: 1, name: 'Created fixture', details: 'Fixture Town', price: 15,
      category: 'Other', description: 'Fixture', location: 'Fixture Town', images: photos }
    expect(body).not.toHaveProperty('image')
    const result = await request('POST', '/products', body)
    expect(result.status).toBe(201)
    expect(result.body.images).toEqual(photos)
    expect(result.body.image).toBe(photos[0])
    expect((await request('GET', `/products/${result.body.id}`)).body.images).toEqual(photos)
  })

  it('the generated OpenAPI validators keep galleries optional, permit explicit removal, and enforce three-photo maximum', () => {
    expect(UpdateProductBody.parse({ name: 'Text only' })).not.toHaveProperty('images')
    expect(UpdateProductBody.parse({ images: [] }).images).toEqual([])
    expect(UpdateProductBody.parse({ images: photos }).images).toEqual(photos)
    expect(() => UpdateProductBody.parse({ images: [...photos, photos[0]] })).toThrow()
    expect(CreateProductBody.parse({ sellerId: 1, name: 'New', details: '', price: 10,
      category: 'Other', description: '', location: '', images: photos })).not.toHaveProperty('image')
    expect(ListProductsQueryParams.parse({ limit: '20', offset: '60', popular: 'true' }))
      .toMatchObject({ limit: 20, offset: 60, popular: 'true' })
    expect(() => ListProductsQueryParams.parse({ offset: '-1' })).toThrow()
  })
})

describe('order persistence through the real create route with isolated fixtures', () => {
  beforeEach(() => {
    state.buyers = [{ id: 1, name: 'Test Buyer', whatsapp: '0771111111', location: 'Harare' }]
    state.sellers = [
      { ...seller, whatsapp: '0771234567' },
      { ...seller, id: 2, name: 'Second Shop', whatsapp: '' },
    ]
    state.products = makeProducts().slice(0, 2).map((product, index) => ({
      ...product,
      sellerId: index + 1,
    }))
    state.carts = [{ id: 1, buyerId: 1, status: 'open' }]
    state.cartItems = [
      { id: 1, cartId: 1, productId: 1, quantity: 2 },
      { id: 2, cartId: 1, productId: 2, quantity: 1 },
    ]
    state.orders = []
    state.orderItems = []
  })

  it('saves one pending order with seller-specific quantities and contacts, then checks out the cart', async () => {
    const result = await request('POST', '/buyers/1/orders', { deliveryLocation: 'Harare CBD' })

    expect(result.status).toBe(201)
    expect(result.body).toMatchObject({
      id: 1,
      buyerId: 1,
      status: 'pending',
      total: 75,
      deliveryLocation: 'Harare CBD',
      items: [
        { productId: 1, sellerId: 1, quantity: 2, sellerName: 'Fixture Shop', sellerWhatsapp: '0771234567' },
        { productId: 2, sellerId: 2, quantity: 1, sellerName: 'Second Shop', sellerWhatsapp: '' },
      ],
    })
    expect(state.orders).toHaveLength(1)
    expect(state.orderItems.map(({ productId, sellerId, quantity }) => ({ productId, sellerId, quantity })))
      .toEqual([
        { productId: 1, sellerId: 1, quantity: 2 },
        { productId: 2, sellerId: 2, quantity: 1 },
      ])
    expect(state.carts[0].status).toBe('checked_out')
    expect(state.locks).toContainEqual({ table: 'carts', mode: 'update' })
  })

  it('rejects an empty cart without creating an order or checking out the cart', async () => {
    state.cartItems = []

    const result = await request('POST', '/buyers/1/orders')

    expect(result.status).toBe(400)
    expect(result.body.error).toMatch(/empty cart/i)
    expect(state.orders).toEqual([])
    expect(state.orderItems).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })

  it('rolls back the order and keeps the cart open if item persistence fails', async () => {
    state.failOnInsertTable = 'orderItems'

    const result = await request('POST', '/buyers/1/orders')

    expect(result.status).toBe(500)
    expect(state.orders).toEqual([])
    expect(state.orderItems).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })

  it('does not create a second order when the checked-out cart is submitted again', async () => {
    const first = await request('POST', '/buyers/1/orders')
    const retry = await request('POST', '/buyers/1/orders')

    expect(first.status).toBe(201)
    expect(retry.status).toBe(404)
    expect(state.orders).toHaveLength(1)
    expect(state.orderItems).toHaveLength(2)
  })

  it('rejects unknown buyers without changing any order or cart data', async () => {
    const result = await request('POST', '/buyers/99/orders')

    expect(result.status).toBe(404)
    expect(state.orders).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })
})
