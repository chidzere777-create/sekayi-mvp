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
    .filter(([key]) => ['eq', 'inArray', 'and', 'or', 'ilike', 'desc', 'count', 'sql'].includes(key))),
}))
import router from '../src/routes/marketplace'
import { CreateProductBody, UpdateProductBody, ListProductsQueryParams } from '@workspace/api-zod'

let state: any
const firstCheckoutAttemptId = '4b27ca7d-d1e4-4d73-9e12-278d92a10b0b'
const retryCheckoutAttemptId = '99176b4a-419b-4ef3-839c-8c06dce808f3'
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
  it('lists separate public seller shops with product counts and pagination', async () => {
    state.sellers = [
      { ...seller, id: 1, product: 'Stationery and school supplies', createdAt: new Date('2026-01-01') },
      { ...seller, id: 2, name: 'Second Shop', product: 'Outdoor goods', createdAt: new Date('2026-01-02') },
    ]
    state.products = makeProducts().slice(0, 3).map((product, index) => ({
      ...product,
      id: index + 1,
      sellerId: index < 2 ? 2 : 1,
    }))

    const firstPage = await request('GET', '/sellers?limit=1&offset=0')
    expect(firstPage.status).toBe(200)
    expect(firstPage.headers['x-total-count']).toBe('2')
    expect(firstPage.body).toEqual([{
      id: 2,
      name: 'Second Shop',
      location: 'Fixture Town',
      product: 'Outdoor goods',
      productCount: 2,
    }])
    expect(firstPage.body[0]).not.toHaveProperty('whatsapp')

    const secondPage = await request('GET', '/sellers?limit=1&offset=1')
    expect(secondPage.body).toEqual([{
      id: 1,
      name: 'Fixture Shop',
      location: 'Fixture Town',
      product: 'Stationery and school supplies',
      productCount: 1,
    }])
    expect(new Set([...firstPage.body, ...secondPage.body].map((shop: any) => shop.id)).size).toBe(2)
  })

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

  it.each([
    'Beauty & Personal Care',
    'Garden & Outdoor',
    'Baby & Kids',
    'Books & Stationery',
  ])('stores and filters products in the %s category', async (category: string) => {
    const body = {
      sellerId: 1,
      name: `${category} fixture`,
      details: 'Fixture Town',
      price: 19.5,
      category,
      description: 'Category fixture',
      location: 'Fixture Town',
    }
    const created = await request('POST', '/products', body)
    expect(created.status).toBe(201)
    expect(created.body.category).toBe(category)
    expect(state.products.find((product: any) => product.id === created.body.id).category).toBe(category)

    const filtered = await request('GET', `/products?category=${encodeURIComponent(category)}`)
    expect(filtered.status).toBe(200)
    expect(filtered.body.map((product: any) => product.category)).toEqual([category])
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
    const result = await request('POST', '/buyers/1/orders', {
      deliveryLocation: 'Harare CBD',
      checkoutAttemptId: firstCheckoutAttemptId,
    })

    expect(result.status).toBe(201)
    expect(result.body).toMatchObject({
      id: 1,
      buyerId: 1,
      replayed: false,
      status: 'pending',
      total: 75,
      deliveryLocation: 'Harare CBD',
      items: [
        { productId: 1, sellerId: 1, quantity: 2, sellerName: 'Fixture Shop', sellerWhatsapp: '0771234567' },
        { productId: 2, sellerId: 2, quantity: 1, sellerName: 'Second Shop', sellerWhatsapp: '' },
      ],
    })
    expect(state.orders).toHaveLength(1)
    expect(state.orders[0].checkoutAttemptId).toBe(firstCheckoutAttemptId)
    expect(state.orderItems.map(({ productId, sellerId, quantity }) => ({ productId, sellerId, quantity })))
      .toEqual([
        { productId: 1, sellerId: 1, quantity: 2 },
        { productId: 2, sellerId: 2, quantity: 1 },
      ])
    expect(state.carts[0].status).toBe('checked_out')
    expect(state.locks).toContainEqual({ table: 'carts', mode: 'update' })
    expect(state.locks).toContainEqual({ table: 'buyers', mode: 'update' })
  })

  it('rejects an empty cart without creating an order or checking out the cart', async () => {
    state.cartItems = []

    const result = await request('POST', '/buyers/1/orders', {
      checkoutAttemptId: firstCheckoutAttemptId,
    })

    expect(result.status).toBe(400)
    expect(result.body.error).toMatch(/empty cart/i)
    expect(state.orders).toEqual([])
    expect(state.orderItems).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })

  it('rolls back the order and keeps the cart open if item persistence fails', async () => {
    state.failOnInsertTable = 'orderItems'

    const result = await request('POST', '/buyers/1/orders', {
      checkoutAttemptId: firstCheckoutAttemptId,
    })

    expect(result.status).toBe(500)
    expect(state.orders).toEqual([])
    expect(state.orderItems).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })

  it('returns the original saved order for a repeated checkout attempt', async () => {
    const body = { checkoutAttemptId: firstCheckoutAttemptId }
    const first = await request('POST', '/buyers/1/orders', body)
    const retry = await request('POST', '/buyers/1/orders', body)

    expect(first.status).toBe(201)
    expect(retry.status).toBe(200)
    expect(retry.body).toMatchObject({
      id: first.body.id,
      buyerId: first.body.buyerId,
      replayed: true,
      items: first.body.items,
    })
    expect(state.orders).toHaveLength(1)
    expect(state.orderItems).toHaveLength(2)
  })

  it('serializes concurrent requests with the same checkout attempt', async () => {
    const body = { checkoutAttemptId: retryCheckoutAttemptId }
    const [first, second] = await Promise.all([
      request('POST', '/buyers/1/orders', body),
      request('POST', '/buyers/1/orders', body),
    ])

    expect([first.status, second.status].sort()).toEqual([200, 201])
    expect(first.body.id).toBe(second.body.id)
    expect(state.orders).toHaveLength(1)
    expect(state.orderItems).toHaveLength(2)
  })

  it('allows a genuinely new checkout after the previous cart was checked out', async () => {
    const first = await request('POST', '/buyers/1/orders', {
      checkoutAttemptId: firstCheckoutAttemptId,
    })
    state.carts.push({ id: 2, buyerId: 1, status: 'open' })
    state.cartItems.push({ id: 3, cartId: 2, productId: 2, quantity: 1 })

    const next = await request('POST', '/buyers/1/orders', {
      checkoutAttemptId: retryCheckoutAttemptId,
    })

    expect(first.status).toBe(201)
    expect(next.status, JSON.stringify(next.body)).toBe(201)
    expect(next.body.id).not.toBe(first.body.id)
    expect(next.body.replayed).toBe(false)
    expect(state.orders).toHaveLength(2)
    expect(state.orders.map((order: any) => order.checkoutAttemptId))
      .toEqual([firstCheckoutAttemptId, retryCheckoutAttemptId])
  })

  it('requires a valid checkout attempt identifier', async () => {
    const result = await request('POST', '/buyers/1/orders')

    expect(result.status).toBe(400)
    expect(state.orders).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })

  it('rejects unknown buyers without changing any order or cart data', async () => {
    const result = await request('POST', '/buyers/99/orders', {
      checkoutAttemptId: firstCheckoutAttemptId,
    })

    expect(result.status).toBe(404)
    expect(state.orders).toEqual([])
    expect(state.carts[0].status).toBe('open')
  })
})
