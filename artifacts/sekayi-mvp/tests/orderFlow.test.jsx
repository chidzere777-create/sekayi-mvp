// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../src/App.jsx'
import { lightweight, makeProducts, seller as fixtureSeller } from '../../../tests/fixtures/catalogue.mjs'

const buyer = { id: 1, name: 'Synthetic Buyer', whatsapp: '0771111003', location: 'Harare' }
let product
let cart
let order
let requests
let orderError
let orderResponsePromise
let loseFirstOrderResponse
let persistedOrders
let popup

const respond = (body, status = 200, headers = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers }))

beforeEach(() => {
  product = {
    ...makeProducts()[0],
    name: 'Synthetic Test Apples',
    seller: { ...fixtureSeller, whatsapp: '0771234567' },
  }
  cart = {
    id: 9,
    buyerId: buyer.id,
    status: 'open',
    items: [{
      id: 11,
      productId: product.id,
      quantity: 2,
      product: lightweight(product),
      subtotal: 50,
    }],
    total: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
  order = {
    id: 321,
    buyerId: buyer.id,
    status: 'pending',
    total: 50,
    deliveryLocation: 'Harare',
    items: [{
      id: 33,
      productId: product.id,
      sellerId: 1,
      quantity: 2,
      unitPrice: 25,
      subtotal: 50,
      productName: product.name,
      sellerName: product.seller.name,
      sellerWhatsapp: product.seller.whatsapp,
    }],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
  requests = []
  orderError = false
  orderResponsePromise = null
  loseFirstOrderResponse = false
  persistedOrders = new Map()
  popup = {
    closed: false,
    opener: {},
    document: { title: '', body: { textContent: '' } },
    location: { replace: vi.fn() },
    close: vi.fn(function close() { this.closed = true }),
  }
  localStorage.clear()
  sessionStorage.clear()
  sessionStorage.setItem('sekayiWelcomeSeen', 'true')
  localStorage.setItem('sekayiBuyer', JSON.stringify(buyer))
  vi.stubGlobal('alert', vi.fn())
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('open', vi.fn(() => popup))
  vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
    const url = new URL(input, 'http://fixture.invalid')
    const path = url.pathname.replace(/^\/api/, '')
    const method = options.method || 'GET'
    requests.push({ path, method, body: options.body })

    if (path === '/products' && method === 'GET') {
      return respond([lightweight(product)], 200, { 'X-Total-Count': '1' })
    }
    if (path === `/products/${product.id}` && method === 'GET') {
      return respond(product)
    }
    if (path === '/buyers/me' && method === 'GET') {
      return respond(buyer)
    }
    if (path === '/sellers/me' && method === 'GET') {
      return respond({ error: 'A valid account ownership session is required.' }, 401)
    }
    if (path === `/buyers/${buyer.id}` && method === 'GET') {
      return respond(buyer)
    }
    if (path === `/buyers/${buyer.id}/cart` && method === 'GET') {
      return respond(cart)
    }
    if (path === `/buyers/${buyer.id}/orders` && method === 'POST') {
      if (orderResponsePromise) return orderResponsePromise
      if (orderError) return respond({ error: 'Unable to create order' }, 500)
      const body = JSON.parse(options.body)
      const saved = persistedOrders.get(body.checkoutAttemptId)
      if (!saved) persistedOrders.set(body.checkoutAttemptId, { ...order })
      if (!saved && loseFirstOrderResponse) {
        loseFirstOrderResponse = false
        return Promise.reject(new TypeError('Network connection was interrupted'))
      }
      return respond(
        { ...persistedOrders.get(body.checkoutAttemptId), replayed: Boolean(saved) },
        saved ? 200 : 201,
      )
    }
    throw new Error(`Unexpected isolated request: ${method} ${path}`)
  }))
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function showCart(user) {
  render(<App />)
  const featuredCarousel = await screen.findByTestId('featured-carousel')
  await within(featuredCarousel).findByTestId(`product-card-${product.id}`)
  await waitFor(() => expect(requests.some((request) => request.path === `/buyers/${buyer.id}/cart`)).toBe(true))
  await waitFor(() =>
    expect(within(screen.getByRole('navigation', { name: 'Desktop primary' }))
      .getByRole('button', { name: 'Cart, 2 items' })).toBeTruthy(),
  )
  await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('button', { name: /Cart/ }))
  return screen.findByRole('dialog', { name: 'My Cart' })
}

describe('buyer place-order handoff', () => {
  it('keeps the order pending, builds a WhatsApp handoff, and clears the cart only after success', async () => {
    const user = userEvent.setup()
    const cartDialog = await showCart(user)

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))

    const savedDialog = await screen.findByRole('dialog', { name: 'Enquiry #321 saved' })
    expect(within(savedDialog).getByText(/press Send yourself/i)).toBeTruthy()
    const whatsappLink = within(savedDialog).getByRole('link', { name: 'Open WhatsApp with Fixture Shop' })
    expect(whatsappLink.getAttribute('href')).toContain('https://wa.me/263771234567?text=')
    const message = new URL(whatsappLink.getAttribute('href')).searchParams.get('text')
    expect(message).toContain('Buyer: Synthetic Buyer')
    expect(message).toContain('Synthetic Test Apples × 2')
    expect(message).toContain('Sekayi customer enquiry #321')
    expect(message).toContain('not a confirmed or completed sale')
    expect(popup.location.replace).toHaveBeenCalledWith(whatsappLink.getAttribute('href'))
    const requestBody = JSON.parse(requests.find((request) => request.path.endsWith('/orders')).body)
    expect(requestBody).toMatchObject({ deliveryLocation: buyer.location })
    expect(requestBody.checkoutAttemptId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
    expect(localStorage.getItem(`sekayiCheckoutAttempt:${buyer.id}`)).toBeNull()
    expect(persistedOrders.size).toBe(1)

    await user.click(within(savedDialog).getByRole('button', { name: 'Close' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('button', { name: /Cart/ }))
    const emptyCart = await screen.findByRole('dialog', { name: 'My Cart' })
    expect(within(emptyCart).getByText('Your cart is empty')).toBeTruthy()
  })

  it('retains the cart and closes the blank handoff tab when persistence fails', async () => {
    orderError = true
    const user = userEvent.setup()
    const cartDialog = await showCart(user)

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(expect.stringContaining("We couldn't confirm this checkout")),
    )
    expect(within(cartDialog).getByText('Synthetic Test Apples')).toBeTruthy()
    expect(within(cartDialog).getByRole('button', { name: 'Place Order' }).disabled).toBe(false)
    expect(screen.queryByRole('dialog', { name: /Enquiry #/ })).toBeNull()
    expect(popup.location.replace).not.toHaveBeenCalled()
    expect(popup.close).toHaveBeenCalledOnce()
  })

  it('keeps a saved enquiry when the seller has no valid WhatsApp number', async () => {
    order.items[0].sellerWhatsapp = ''
    const user = userEvent.setup()
    const cartDialog = await showCart(user)

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))

    const savedDialog = await screen.findByRole('dialog', { name: 'Enquiry #321 saved' })
    expect(within(savedDialog).getByText(/This enquiry is saved, but Fixture Shop has no valid WhatsApp number listed/i)).toBeTruthy()
    expect(within(savedDialog).queryByRole('link', { name: /Open WhatsApp/ })).toBeNull()
    expect(popup.close).toHaveBeenCalledOnce()
    expect(requests.some((request) => request.path.endsWith('/orders') && request.method === 'POST')).toBe(true)

    await user.click(within(savedDialog).getByRole('button', { name: 'Close' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('button', { name: /Cart/ }))
    const emptyCart = await screen.findByRole('dialog', { name: 'My Cart' })
    expect(within(emptyCart).getByText('Your cart is empty')).toBeTruthy()
  })

  it('recovers the same enquiry after its first response is lost', async () => {
    loseFirstOrderResponse = true
    const user = userEvent.setup()
    const cartDialog = await showCart(user)

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(expect.stringContaining("We couldn't confirm this checkout")),
    )
    const attemptKey = `sekayiCheckoutAttempt:${buyer.id}`
    const storedAttempt = JSON.parse(localStorage.getItem(attemptKey))
    expect(persistedOrders.size).toBe(1)
    expect(within(cartDialog).getByText('Synthetic Test Apples')).toBeTruthy()

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))
    const recoveredDialog = await screen.findByRole('dialog', { name: 'Enquiry #321 saved' })

    expect(within(recoveredDialog).getByText(/recovered the enquiry saved by your previous checkout attempt/i)).toBeTruthy()
    expect(requests.filter((request) => request.path.endsWith('/orders') && request.method === 'POST'))
      .toHaveLength(2)
    expect(requests
      .filter((request) => request.path.endsWith('/orders'))
      .map((request) => JSON.parse(request.body).checkoutAttemptId))
      .toEqual([storedAttempt.id, storedAttempt.id])
    expect(persistedOrders.size).toBe(1)
    expect(localStorage.getItem(attemptKey)).toBeNull()

    await user.click(within(recoveredDialog).getByRole('button', { name: 'Close' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('button', { name: /Cart/ }))
    const emptyCart = await screen.findByRole('dialog', { name: 'My Cart' })
    expect(within(emptyCart).getByText('Your cart is empty')).toBeTruthy()
  })

  it('keeps the saved enquiry and manual link when WhatsApp navigation throws', async () => {
    popup.location.replace.mockImplementation(() => {
      throw new Error('WhatsApp navigation blocked')
    })
    const user = userEvent.setup()
    const cartDialog = await showCart(user)

    await user.click(within(cartDialog).getByRole('button', { name: 'Place Order' }))

    const savedDialog = await screen.findByRole('dialog', { name: 'Enquiry #321 saved' })
    expect(persistedOrders.size).toBe(1)
    expect(within(savedDialog).getByRole('link', { name: 'Open WhatsApp with Fixture Shop' })).toBeTruthy()
    expect(popup.close).toHaveBeenCalledOnce()
  })

  it('sends only one order request for a rapid repeated click', async () => {
    let finishOrder
    orderResponsePromise = new Promise((resolve) => { finishOrder = resolve })
    const user = userEvent.setup()
    const cartDialog = await showCart(user)
    const placeOrderButton = within(cartDialog).getByRole('button', { name: 'Place Order' })

    await user.click(placeOrderButton)
    await user.click(placeOrderButton)
    expect(requests.filter((request) => request.path.endsWith('/orders') && request.method === 'POST')).toHaveLength(1)

    finishOrder(new Response(JSON.stringify(order), { status: 201 }))
    await screen.findByRole('dialog', { name: 'Enquiry #321 saved' })
  })
})
