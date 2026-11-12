// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearCheckoutAttempt,
  getOrCreateCheckoutAttempt,
  shouldClearCartAfterOrder,
} from '../src/checkoutAttempt.js'

const buyerId = 42
const cart = [{ id: 10, quantity: 2 }, { id: 11, quantity: 1 }]
const order = {
  replayed: false,
  items: [
    { productId: 10, quantity: 2 },
    { productId: 11, quantity: 1 },
  ],
}

beforeEach(() => localStorage.clear())

describe('durable checkout attempts', () => {
  it('reuses the same identifier after a lost response and a page reload', () => {
    const first = getOrCreateCheckoutAttempt(buyerId, 7, cart)
    const retry = getOrCreateCheckoutAttempt(buyerId, 8, [])

    expect(retry.id).toBe(first.id)
    expect(retry.cartId).toBe(7)
    expect(retry.cartSignature).toBe(first.cartSignature)
  })

  it('clears a cart only when the saved attempt still represents that cart', () => {
    const attempt = getOrCreateCheckoutAttempt(buyerId, 7, cart)

    expect(shouldClearCartAfterOrder(order, 7, cart, attempt)).toBe(true)
    expect(shouldClearCartAfterOrder({ ...order, replayed: true }, 7, cart, attempt)).toBe(true)
    expect(shouldClearCartAfterOrder({ ...order, replayed: true }, 8, cart, attempt)).toBe(false)
    expect(shouldClearCartAfterOrder(
      { ...order, replayed: true },
      7,
      [...cart, { id: 12, quantity: 1 }],
      attempt,
    )).toBe(false)
  })

  it('allows a fresh identifier after a saved attempt is confirmed', () => {
    const first = getOrCreateCheckoutAttempt(buyerId, 7, cart)
    clearCheckoutAttempt(buyerId, first.id)
    const next = getOrCreateCheckoutAttempt(buyerId, 8, [{ id: 12, quantity: 1 }])

    expect(next.id).not.toBe(first.id)
    expect(next.cartId).toBe(8)
  })
})
