const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const storageKey = (buyerId) => `sekayiCheckoutAttempt:${buyerId}`

const signature = (items) =>
  JSON.stringify(
    (items || [])
      .map((item) => [Number(item.productId ?? item.id), Number(item.quantity)])
      .sort(([left], [right]) => left - right),
  )

const createUuid = () => {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    throw new Error('This browser cannot create a safe checkout retry identifier.')
  }

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function getOrCreateCheckoutAttempt(buyerId, cartId, cart) {
  const key = storageKey(buyerId)
  const storage = globalThis.localStorage
  const raw = storage.getItem(key)
  if (raw) {
    try {
      const existing = JSON.parse(raw)
      if (
        existing?.version === 1 &&
        UUID_PATTERN.test(existing.id) &&
        Number.isSafeInteger(Number(existing.cartId)) &&
        typeof existing.cartSignature === 'string'
      ) {
        return existing
      }
    } catch {
      // Replace malformed data with a new durable attempt identifier.
    }
  }

  const numericCartId = Number(cartId)
  if (!Number.isSafeInteger(numericCartId) || numericCartId < 1) {
    throw new Error('Your cart is still loading. Please try again in a moment.')
  }
  const attempt = {
    version: 1,
    id: createUuid(),
    cartId: numericCartId,
    cartSignature: signature(cart),
  }
  storage.setItem(key, JSON.stringify(attempt))
  return attempt
}

export function clearCheckoutAttempt(buyerId, attemptId) {
  try {
    const key = storageKey(buyerId)
    const current = JSON.parse(globalThis.localStorage.getItem(key) || 'null')
    if (current?.id === attemptId) globalThis.localStorage.removeItem(key)
  } catch {
    // A stale key can only replay its original order; it cannot create a duplicate.
  }
}

export function shouldClearCartAfterOrder(order, currentCartId, currentCart, attempt) {
  if (Number(currentCartId) !== Number(attempt.cartId)) return false
  const currentSignature = signature(currentCart)
  if (order.replayed) return currentSignature === attempt.cartSignature
  return currentSignature === signature(order.items)
}
