import { afterEach, describe, expect, it, vi } from 'vitest'
import { marketplaceApi } from '../src/api.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('marketplaceApi.listAllSellers', () => {
  it('uses the API limit of 50 and paginates until every seller is retrieved', async () => {
    const sellers = Array.from({ length: 117 }, (_, index) => ({
      id: index + 1,
      name: `Seller ${index + 1}`,
    }))
    const requests = []

    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = new URL(String(input), 'http://sekayi.test')
      const limit = Number(url.searchParams.get('limit'))
      const offset = Number(url.searchParams.get('offset'))
      requests.push({ limit, offset })

      if (limit > 50) {
        return new Response(JSON.stringify({ error: 'Number must be less than or equal to 50' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })
      }

      return new Response(JSON.stringify(sellers.slice(offset, offset + limit)), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'X-Total-Count': String(sellers.length),
        },
      })
    }))

    const result = await marketplaceApi.listAllSellers()

    expect(result).toHaveLength(117)
    expect(result[0]).toMatchObject({ id: 1, name: 'Seller 1' })
    expect(result[66]).toMatchObject({ id: 67, name: 'Seller 67' })
    expect(result[116]).toMatchObject({ id: 117, name: 'Seller 117' })
    expect(requests).toEqual([
      { limit: 50, offset: 0 },
      { limit: 50, offset: 50 },
      { limit: 50, offset: 100 },
    ])
  })
})

describe('marketplaceApi.listAllBulkListingSellers', () => {
  it('uses same-origin credentials and paginates the protected seller list', async () => {
    const sellers = Array.from({ length: 76 }, (_, index) => ({
      id: index + 1,
      name: `Seller ${index + 1}`,
      location: 'Harare',
      product: '',
      productCount: 0,
    }))
    const requests = []

    vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
      const url = new URL(String(input), 'http://sekayi.test')
      requests.push({
        path: url.pathname,
        limit: Number(url.searchParams.get('limit')),
        offset: Number(url.searchParams.get('offset')),
        credentials: options.credentials,
      })
      const limit = Number(url.searchParams.get('limit'))
      const offset = Number(url.searchParams.get('offset'))
      return new Response(JSON.stringify(sellers.slice(offset, offset + limit)), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'X-Total-Count': String(sellers.length),
        },
      })
    }))

    const result = await marketplaceApi.listAllBulkListingSellers()

    expect(result).toHaveLength(76)
    expect(result[66]).toMatchObject({ id: 67, name: 'Seller 67' })
    expect(requests).toEqual([
      { path: '/api/bulk-listings/sellers', limit: 50, offset: 0, credentials: 'same-origin' },
      { path: '/api/bulk-listings/sellers', limit: 50, offset: 50, credentials: 'same-origin' },
    ])
  })
})
