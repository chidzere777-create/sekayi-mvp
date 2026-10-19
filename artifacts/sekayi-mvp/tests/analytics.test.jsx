// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackEvent } from '../src/analytics.js'

afterEach(() => { delete window.umami })
describe('optional privacy-safe marketplace analytics', () => {
  it('is harmless when the injected tracker is absent', () => {
    expect(() => trackEvent('buyer_registered')).not.toThrow()
  })
  it('accepts only declared events and safe, bounded dimensions', () => {
    const track = vi.fn()
    window.umami = { track }
    trackEvent('rider_registered', {
      source: 'registration', name: 'Private', whatsapp: 'private',
      location: 'private', managementToken: 'private', arbitrary: { nested: true },
    })
    trackEvent('category_selected', { category: 'personal free-form content' })
    trackEvent('order_placed', { item_count: 3, buyer_id: 1 })
    trackEvent('unknown_event', { email: 'private' })
    expect(track.mock.calls).toEqual([
      ['rider_registered', { source: 'registration' }],
      ['category_selected', {}],
      ['order_placed', { item_count: 3 }],
    ])
  })
  it('does not send invalid counts or unsupported event names', () => {
    const track = vi.fn()
    window.umami = { track }
    trackEvent('product_published', { image_count: Infinity, category: 'Food' })
    trackEvent('constructor', { name: 'private' })
    expect(track.mock.calls).toEqual([['product_published', { category: 'Food' }]])
  })
  it('isolates synchronous and asynchronous tracker failures', async () => {
    window.umami = { track: () => { throw new Error('Tracker failed') } }
    expect(() => trackEvent('buyer_registered')).not.toThrow()
    window.umami = { track: () => Promise.reject(new Error('Tracker failed')) }
    expect(() => trackEvent('buyer_registered')).not.toThrow()
    await Promise.resolve()
  })
})
