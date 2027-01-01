// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../src/App.jsx'
import { marketplaceApi, productImageSrc } from '../src/api.js'
import FeaturedProductCarousel from '../src/components/market/FeaturedProductCarousel.jsx'
import { Thumb } from '../src/components/market/ProductCard.jsx'
import WelcomeSplash, { shouldShowWelcomeSplash } from '../src/components/market/WelcomeSplash.jsx'
import { lightweight, makeProducts, photos, seller } from '../../../tests/fixtures/catalogue.mjs'

let products, shops, requests, pendingDetail, detailFailure, navigatorDescriptors
const respond = (body, status = 200, headers = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers }))

beforeEach(() => {
  products = makeProducts()
  shops = [{ ...seller }]
  requests = []
  pendingDetail = null
  detailFailure = false
  navigatorDescriptors = new Map(['clipboard', 'share', 'canShare'].map((key) =>
    [key, Object.getOwnPropertyDescriptor(navigator, key)]))
  localStorage.clear()
  sessionStorage.clear()
  sessionStorage.setItem('sekayiWelcomeSeen', 'true')
  vi.stubGlobal('alert', vi.fn())
  vi.stubGlobal('scrollTo', vi.fn())
  // Fail closed: even unexpected requests cannot reach a live API.
  vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
    if (typeof input === 'string' && input.startsWith('data:image/')) {
      return Promise.resolve(new Response(new Blob(['synthetic-image'], { type: 'image/png' }), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }))
    }
    const url = new URL(input, 'http://fixture.invalid')
    const path = url.pathname.replace(/^\/api/, '')
    const method = options.method || 'GET'
    requests.push({ path, method, query: url.searchParams, body: options.body })
    if (path === '/products' && method === 'GET') {
      const q = url.searchParams
      const matches = products.filter((p) =>
        (!q.get('sellerId') || p.sellerId === Number(q.get('sellerId'))) &&
        (!q.get('category') || p.category === q.get('category')) &&
        (!q.get('search') || p.name.toLowerCase().includes(q.get('search').toLowerCase())))
      const offset = Number(q.get('offset') || 0)
      // A popular sample is deliberately different from the full catalogue.
      const ordered = q.get('popular') === 'true' ? [...matches].reverse() : matches
      const limit = Number(q.get('limit') || ordered.length)
      return respond(ordered.slice(offset, offset + limit).map((product) => ({
        ...lightweight(product),
        seller: shops.find((item) => item.id === product.sellerId) || seller,
      })), 200, { 'X-Total-Count': String(matches.length) })
    }
    if (path === '/products' && method === 'POST') {
      const body = JSON.parse(options.body)
      const product = {
        id: Math.max(...products.map((item) => item.id), 0) + 1,
        ...body,
        image: body.images?.[0] ?? body.image ?? '📦',
        images: body.images ?? [],
        seller,
      }
      products.push(product)
      return respond(product, 201)
    }
    if (path === '/sellers' && method === 'GET') {
      const offset = Number(url.searchParams.get('offset') || 0)
      const limit = Number(url.searchParams.get('limit') || 20)
      const result = shops.slice(offset, offset + limit).map((item) => ({
        id: item.id,
        name: item.name,
        location: item.location,
        product: item.product || '',
        productCount: products.filter((product) => product.sellerId === item.id).length,
      }))
      return respond(result, 200, { 'X-Total-Count': String(shops.length) })
    }
    if (path === '/sellers/1/orders/count') return respond({ count: 0 })
    if (path === '/buyers/me' && method === 'GET') {
      const stored = JSON.parse(localStorage.getItem('sekayiBuyer') || 'null')
      if (!stored?.id) return respond({ error: 'A valid account ownership session is required.' }, 401)
      return respond({ id: Number(stored.id), name: 'Fixture Buyer', whatsapp: '000', location: 'Fixture Town' })
    }
    if (path === '/sellers/me' && method === 'GET') {
      const stored = JSON.parse(localStorage.getItem('sekayiSeller') || 'null')
      if (!stored?.id) return respond({ error: 'A valid account ownership session is required.' }, 401)
      const record = shops.find((item) => item.id === Number(stored.id))
      return record ? respond(record) : respond({ error: 'Seller not found' }, 404)
    }
    const publicShopPath = path.match(/^\/sellers\/(\d+)\/shop$/)
    if (publicShopPath && method === 'GET') {
      const id = Number(publicShopPath[1])
      const record = shops.find((item) => item.id === id)
      return record
        ? respond({ ...record, productCount: products.filter((product) => product.sellerId === id).length })
        : respond({ error: 'Seller not found' }, 404)
    }
    if (/^\/buyers\/\d+$/.test(path) && method === 'GET') {
      return respond({ id: Number(path.split('/').pop()), name: 'Fixture Buyer', whatsapp: '000', location: 'Fixture Town' })
    }
    if (/^\/buyers\/\d+\/cart$/.test(path) && method === 'GET') {
      return respond({ id: 1, items: [] })
    }
    if (/^\/buyers\/\d+\/cart\/items$/.test(path) && method === 'POST') {
      const body = JSON.parse(options.body)
      const product = products.find((item) => item.id === body.productId)
      return respond({ id: 1, items: [{ productId: body.productId, quantity: body.quantity, product: lightweight(product) }] })
    }
    const sellerPath = path.match(/^\/sellers\/(\d+)$/)
    if (sellerPath) {
      const id = Number(sellerPath[1])
      const record = shops.find((item) => item.id === id)
      if (method === 'GET') return record ? respond(record) : respond({ error: 'Seller not found' }, 404)
      if (method === 'PATCH' && record) {
        Object.assign(record, JSON.parse(options.body))
        return respond(record)
      }
    }
    if (path === '/riders' && method === 'GET') return respond([])
    if (/^\/products\/\d+$/.test(path)) {
      const id = Number(path.split('/').pop())
      const p = products.find((p) => p.id === id)
      if (method === 'GET') {
        if (detailFailure) return respond({ error: 'Gallery unavailable' }, 503)
        if (pendingDetail) return pendingDetail
        return respond({ ...p, seller: shops.find((item) => item.id === p.sellerId) || seller })
      }
      if (method === 'PATCH') {
        const body = JSON.parse(options.body)
        Object.assign(p, body)
        if (body.images !== undefined) p.image = body.images[0] ?? body.image ?? '📦'
        return respond({ ...p, seller: shops.find((item) => item.id === p.sellerId) || seller })
      }
    }
    if (/^\/products\/\d+\/image$/.test(path)) {
      return Promise.resolve(new Response(new Blob(['synthetic-image'], { type: 'image/png' }), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }))
    }
    throw new Error(`Unexpected isolated test request: ${method} ${path}`)
  }))
})

afterEach(() => {
  cleanup()
  window.history.replaceState({}, '', '/')
  sessionStorage.clear()
  vi.useRealTimers()
  for (const [key, descriptor] of navigatorDescriptors) {
    if (descriptor) Object.defineProperty(navigator, key, descriptor)
    else delete navigator[key]
  }
  delete window.umami
  vi.unstubAllGlobals()
})

const cards = () => {
  const listing = document.querySelector('[data-testid="product-listing-results"]')
  return listing
    ? within(listing).queryAllByTestId(/^product-card-\d+$/)
    : screen.queryAllByTestId(/^product-card-\d+$/)
}
const ids = () => cards().map((card) => Number(card.dataset.testid.replace('product-card-', '')))
async function loaded(expected) {
  await waitFor(() => expect(ids()).toEqual(expected))
}
const popularProductIds = () => Array.from({ length: 20 }, (_, i) => 81 - i)
const openHeaderSearch = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Open search' }))
  return screen.getByRole('searchbox', { name: 'Search products' })
}

describe('catalogue rendered by the real App and API client', () => {
  it('floats the Services chooser above Market bottom navigation and exposes only service routes', () => {
    render(<App />)

    const bottomNav = document.querySelector('.bottom-nav')
    const toggle = screen.getByTestId('services-toggle-market-floating')
    expect(bottomNav.contains(toggle)).toBe(false)
    expect(toggle.parentElement.classList.contains('sekayi-service-switcher--floating')).toBe(true)
    expect(toggle.textContent.trim()).toBe('')
    expect(toggle.getAttribute('aria-label')).toBe('Open services')
    expect(toggle.getAttribute('title')).toBe('Open services')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(toggle)
    const chooser = screen.getByRole('navigation', { name: 'Choose a Sekayi service' })
    expect(chooser.querySelectorAll('a')).toHaveLength(3)
    expect(screen.getByTestId('service-switcher-market').getAttribute('href')).toBe('/market')
    expect(screen.getByTestId('service-switcher-workers').getAttribute('href')).toBe('/workers')
    expect(screen.getByTestId('service-switcher-jobs').getAttribute('href')).toBe('/jobs')
    expect(requests.some(({ path }) => path.startsWith('/jobs'))).toBe(false)

    fireEvent.click(screen.getByTestId('services-toggle-market-floating'))
    expect(screen.queryByRole('navigation', { name: 'Choose a Sekayi service' })).toBeNull()
  })

  it('offers SekayiWorkers from the existing marketplace side menu', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))

    expect(
      screen.getByRole('button', { name: 'SekayiWorkers — Work • Skills • Opportunities' }),
    ).toBeTruthy()
  })

  it('shows the welcome intro once per browsing session and completes it after 3.5 seconds', () => {
    vi.useFakeTimers()
    sessionStorage.removeItem('sekayiWelcomeSeen')
    const complete = vi.fn()
    render(<WelcomeSplash onComplete={complete} />)

    expect(screen.getByRole('status', { name: 'Welcome to Sekayi' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Welcome to Sekayi' })).toBeTruthy()
    expect(screen.getByText('Simple • Local • Trusted')).toBeTruthy()
    expect(shouldShowWelcomeSplash()).toBe(false)

    const splash = screen.getByRole('status', { name: 'Welcome to Sekayi' })
    act(() => vi.advanceTimersByTime(3259))
    expect(complete).not.toHaveBeenCalled()
    expect(splash.classList.contains('leaving')).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    expect(splash.classList.contains('leaving')).toBe(true)
    expect(complete).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(240))
    expect(complete).toHaveBeenCalledExactlyOnceWith()
    vi.useRealTimers()
  })

  it('advances the carousel every four seconds and pauses during pointer interaction', () => {
    vi.useFakeTimers()
    const productsForCarousel = makeProducts().slice(0, 3).map(lightweight)
    render(
      <FeaturedProductCarousel
        products={[...productsForCarousel, productsForCarousel[0]]}
        onOpen={vi.fn()}
        sellerShopHrefFor={() => ''}
        onAddToCart={vi.fn()}
      />,
    )
    const carousel = screen.getByTestId('featured-carousel')
    const track = carousel.querySelector('.featured-banner-track')
    const firstIndicator = within(carousel).getByRole('button', { name: 'Show featured product 1 of 3' })

    expect(within(carousel).getAllByTestId(/^product-card-\d+$/)).toHaveLength(3)
    expect(track.style.transform).toBe('translate3d(-0%, 0, 0)')
    fireEvent.mouseEnter(carousel)
    act(() => vi.advanceTimersByTime(4000))
    expect(firstIndicator.getAttribute('aria-pressed')).toBe('true')

    fireEvent.mouseLeave(carousel)
    act(() => vi.advanceTimersByTime(3999))
    expect(firstIndicator.getAttribute('aria-pressed')).toBe('true')
    act(() => vi.advanceTimersByTime(1))
    expect(within(carousel).getByRole('button', { name: 'Show featured product 2 of 3' }).getAttribute('aria-pressed')).toBe('true')
    expect(track.style.transform).toBe('translate3d(-100%, 0, 0)')
    vi.useRealTimers()
  })

  it('supports swiping, product details, shop links, and wishlist actions in the featured banner', () => {
    const productsForCarousel = makeProducts().slice(0, 2).map(lightweight)
    const onOpen = vi.fn()
    const onSellerOpen = vi.fn()
    const onAddToCart = vi.fn()
    productsForCarousel[0].seller = { name: 'Seller One' }
    productsForCarousel[0].sellerId = 12
    render(
      <FeaturedProductCarousel
        products={productsForCarousel}
        onOpen={onOpen}
        onSellerOpen={onSellerOpen}
        sellerShopHrefFor={() => ''}
        onAddToCart={onAddToCart}
      />,
    )

    const carousel = screen.getByTestId('featured-carousel')
    const viewport = carousel.querySelector('.featured-banner-viewport')
    const touchStart = new Event('touchstart', { bubbles: true })
    Object.defineProperty(touchStart, 'touches', { value: [{ clientX: 280 }] })
    fireEvent(viewport, touchStart)
    const touchEnd = new Event('touchend', { bubbles: true })
    Object.defineProperty(touchEnd, 'changedTouches', { value: [{ clientX: 80 }] })
    fireEvent(viewport, touchEnd)
    expect(within(carousel).getByRole('button', { name: 'Show featured product 2 of 2' }).getAttribute('aria-pressed')).toBe('true')

    const firstIndicator = within(carousel).getByRole('button', { name: 'Show featured product 1 of 2' })
    fireEvent.click(firstIndicator)
    fireEvent.click(within(carousel).getByRole('button', { name: 'View Product', exact: false }))
    expect(onOpen).toHaveBeenCalledWith(productsForCarousel[0])
    expect(within(carousel).queryByRole('button', { name: 'Share Camera fixture 1' })).toBeNull()
    fireEvent.click(within(carousel).getByRole('button', { name: 'View Seller One shop' }))
    expect(onSellerOpen).toHaveBeenCalledWith(12)
    fireEvent.click(within(carousel).getByRole('button', { name: 'Add to wishlist' }))
    expect(within(carousel).getByRole('button', { name: 'Remove from wishlist' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(carousel).getByRole('button', { name: 'Add Camera fixture 1 to cart' }))
    expect(onAddToCart).toHaveBeenCalledWith(productsForCarousel[0])
  })

  it('shows real hero product images and keeps the original homepage section order', async () => {
    render(<App />)
    await loaded(popularProductIds())
    const showcase = screen.getByTestId('hero-product-showcase')
    const showcaseImages = showcase.querySelectorAll('img')
    expect(showcaseImages.length).toBeGreaterThan(0)
    expect([...showcaseImages].every((image) => image.src.includes('/api/products/'))).toBe(true)
    const heroPrices = showcase.querySelectorAll('.hero-product-price')
    expect(heroPrices.length).toBe(showcaseImages.length)
    expect([...heroPrices].every((price) => price.textContent === '$25.00')).toBe(true)
    const productCard = screen.getByTestId('product-card-81')
    expect(within(productCard).getByTestId('price-badge-81').textContent).toBe('$25.00')
    expect(productCard.querySelector('.card-price')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Buy & Sell Local' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open search' })).toBeTruthy()
    expect(screen.queryByRole('searchbox', { name: 'Search products' })).toBeNull()

    const headings = ['Shop by Category', 'Featured for You', 'Popular Products', 'Recently Added']
      .map((title) => screen.getByRole('heading', { name: title }))
    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Shop by Category',
      'Featured for You',
      'Popular Products',
      'Recently Added',
    ])
    expect(headings.every((heading, index) => index === 0 || headings[index - 1].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(within(screen.getByTestId('featured-carousel')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(6)
    expect(requests.some((request) => request.path === '/products' && request.query.get('limit') === '20' && !request.query.has('popular'))).toBe(true)
  })

  it('opens and closes the header search without losing the current query', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())

    await user.type(await openHeaderSearch(user), 'camera')
    await user.click(screen.getByRole('button', { name: 'Close search' }))
    expect(screen.queryByRole('searchbox', { name: 'Search products' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Open search' }).getAttribute('aria-expanded')).toBe('false')

    await user.click(screen.getByRole('button', { name: 'Open search' }))
    expect(screen.getByRole('searchbox', { name: 'Search products' }).value).toBe('camera')
    expect(screen.getByRole('button', { name: 'Close search' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('shows a compact search preview before categories and opens the existing full results view', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())

    const searchInput = await openHeaderSearch(user)
    fireEvent.change(searchInput, { target: { value: 'Camera' } })
    const preview = await screen.findByTestId('search-preview')
    await waitFor(() => expect(within(preview).getAllByTestId(/^product-card-\d+$/)).toHaveLength(8))

    expect(within(preview).getAllByTestId(/^product-card-\d+$/)).toHaveLength(8)
    expect(within(preview).getByText('Showing 8 of 67 matching products')).toBeTruthy()
    expect(requests.some((request) =>
      request.path === '/products' &&
      request.query.get('search') === 'Camera' &&
      request.query.get('limit') === '8' &&
      request.query.get('offset') === '0')).toBe(true)
    expect(document.querySelector('.hero').compareDocumentPosition(preview) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(preview.compareDocumentPosition(screen.getByRole('heading', { name: 'Shop by Category' })) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Featured for You' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Popular Products' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Recently Added' })).toBeTruthy()

    await user.click(within(preview).getByRole('button', { name: 'View All Results' }))
    expect(screen.queryByTestId('search-preview')).toBeNull()
    await loaded(Array.from({ length: 20 }, (_, index) => index + 1))
    expect(screen.getByRole('heading', { name: 'Search Results' })).toBeTruthy()
    expect(screen.getByText('Page 1 of 4')).toBeTruthy()
    expect(requests.some((request) =>
      request.path === '/products' &&
      request.query.get('search') === 'Camera' &&
      request.query.get('limit') === '20' &&
      request.query.get('offset') === '0')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('searchbox', { name: 'Search products' }).value).toBe('')
    expect(screen.getByRole('heading', { name: 'Popular Products' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Featured for You' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Recently Added' })).toBeTruthy()
  })

  it('deduplicates compact search cards when the API returns a repeated product ID', async () => {
    render(<App />)
    await loaded(popularProductIds())
    products.splice(1, 0, { ...products[0] })

    fireEvent.click(screen.getByRole('button', { name: 'Open search' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search products' }), { target: { value: 'Camera' } })
    const preview = await screen.findByTestId('search-preview')
    await waitFor(() => expect(within(preview).getAllByTestId(/^product-card-\d+$/)).toHaveLength(7))

    expect(within(preview).getAllByTestId('product-card-1')).toHaveLength(1)
    expect(within(preview).getByText('Showing 7 of 68 matching products')).toBeTruthy()
  })

  it('shows a no-match state and clears search back to the normal homepage', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())

    const searchInput = await openHeaderSearch(user)
    fireEvent.change(searchInput, { target: { value: 'no matching item' } })
    const preview = await screen.findByTestId('search-preview')
    expect(await within(preview).findByRole('heading', { name: 'No products found for "no matching item"' })).toBeTruthy()

    const clearButtons = within(preview).getAllByRole('button', { name: 'Clear search' })
    await user.click(clearButtons.at(-1))
    expect(screen.queryByTestId('search-preview')).toBeNull()
    expect(screen.getByRole('searchbox', { name: 'Search products' }).value).toBe('')
    expect(screen.getByRole('heading', { name: 'Featured for You' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Popular Products' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Recently Added' })).toBeTruthy()
  })

  it('adds a featured product to the existing buyer cart without opening its details', async () => {
    const user = userEvent.setup()
    localStorage.setItem('sekayiBuyer', JSON.stringify({ id: 1, name: 'Fixture Buyer' }))
    render(<App />)
    await loaded(popularProductIds())

    await user.click(screen.getByTestId('product-card-add-87'))
    await waitFor(() => expect(requests.some((request) =>
      request.path === '/buyers/1/cart/items' &&
      request.method === 'POST' &&
      JSON.parse(request.body).productId === 87)).toBe(true))
    expect(screen.queryByRole('dialog', { name: 'Product', exact: true })).toBeNull()
    expect(window.alert).toHaveBeenCalledWith('Product added to cart!')
  })

  it('shows the About Sekayi footer after the homepage with working support links', () => {
    render(<App />)
    const main = screen.getByRole('main')
    const footer = screen.getByRole('contentinfo', { name: 'About Sekayi' })
    const navigation = screen.getByRole('navigation', { name: 'Primary' })

    expect(main.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(footer.compareDocumentPosition(navigation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(footer.textContent).toContain('Zimbabwean online marketplace connecting buyers, sellers and delivery riders')
    expect(footer.textContent).toContain('make it easier for local businesses and individuals to reach customers online')
    expect(footer.textContent).toContain('Discover and contact local sellers')
    expect(footer.textContent).toContain('List products and reach more potential customers')
    expect(footer.textContent).toContain('Connect with customers and support local deliveries')
    expect(screen.getByRole('link', { name: '+263 779 701 742' }).getAttribute('href')).toBe('tel:+263779701742')
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe('https://wa.me/263779701742')
    expect(screen.getByRole('link', { name: 'chidzere777@gmail.com' }).getAttribute('href')).toBe('mailto:chidzere777@gmail.com')
  })

  it('provides clear desktop navigation to the existing marketplace destinations', async () => {
    const user = userEvent.setup()
    render(<App />)
    const desktopNav = screen.getByRole('navigation', { name: 'Desktop primary' })
    const desktopButtons = within(desktopNav).getAllByRole('button')

    expect(desktopButtons.map((button) => button.textContent.replace(/\s+/g, ' ').trim()))
      .toEqual(['Home', 'Sell', 'Rider', 'Cart', 'Account'])
    expect(within(desktopNav).queryByRole('button', { name: 'Dashboard' })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('button')
      .map((button) => button.textContent.replace(/\s+/g, ' ').trim()))
      .toEqual(['Home', 'Sell', 'Rider', 'Cart', 'Account', 'Dashboard'])
    const services = screen.getByTestId('services-toggle-market-floating')
    expect(services.closest('.bottom-nav')).toBeNull()

    await user.click(within(desktopNav).getByRole('button', { name: 'Home' }))
    await user.click(within(desktopNav).getByRole('button', { name: 'Sell' }))
    let dialog = await screen.findByRole('dialog', { name: 'Sell on Sekayi' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    await user.click(within(desktopNav).getByRole('button', { name: 'Rider' }))
    dialog = await screen.findByRole('dialog', { name: 'Rider Registration' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    await user.click(within(desktopNav).getByRole('button', { name: 'Cart' }))
    dialog = await screen.findByRole('dialog', { name: 'My Cart' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    await user.click(within(desktopNav).getByRole('button', { name: 'Account' }))
    dialog = await screen.findByRole('dialog', { name: 'My Account' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  })

  it('tracks deliberate product views and category choices without tracking search text or fetches', async () => {
    window.umami = { track: vi.fn() }
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())
    expect(window.umami.track).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('product-card-87'))
    await screen.findByRole('dialog', { name: 'Product', exact: true })
    expect(window.umami.track).toHaveBeenCalledExactlyOnceWith('product_viewed', { category: products.find((p) => p.id === 87).category })
    await user.click(within(screen.getByRole('dialog', { name: 'Product', exact: true })).getByRole('button', { name: 'Close', exact: true }))
    await user.click(screen.getByRole('button', { name: 'Electronics', exact: true }))
    expect(window.umami.track).toHaveBeenCalledWith('category_selected', { category: 'Electronics' })
  })

  it('toggles the wishlist heart on every card without opening product details', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())

    const listing = within(screen.getByTestId('product-listing-results'))
    const hearts = listing.getAllByTestId(/^product-card-heart-/)
    expect(hearts).toHaveLength(cards().length)
    const heart = screen.getByTestId('product-card-heart-87')
    expect(heart.getAttribute('aria-label')).toBe('Add to wishlist')
    expect(heart.getAttribute('aria-pressed')).toBe('false')
    expect(heart.className).toContain('featured-banner-icon')
    await user.click(heart)
    expect(heart.getAttribute('aria-label')).toBe('Remove from wishlist')
    expect(heart.getAttribute('aria-pressed')).toBe('true')
    await user.keyboard('{Enter}')
    expect(heart.getAttribute('aria-label')).toBe('Add to wishlist')
    expect(heart.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('dialog', { name: 'Product', exact: true })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Electronics', exact: true }))
    await loaded(products.filter((product) => product.category === 'Electronics').slice(0, 20).map((product) => product.id))
    const filteredListing = within(screen.getByTestId('product-listing-results'))
    expect(filteredListing.getAllByTestId(/^product-card-heart-/)).toHaveLength(cards().length)
    expect(filteredListing.getAllByTestId(/^product-card-heart-/)).toHaveLength(20)
  })

  it.each([
    'Beauty & Personal Care',
    'Garden & Outdoor',
    'Baby & Kids',
    'Books & Stationery',
  ])('shows and filters the %s category', async (category) => {
    const product = { ...makeProducts()[0], id: 88, name: `${category} sample`, category }
    products.push(product)
    const user = userEvent.setup()
    render(<App />)

    const categoryButton = screen.getByRole('button', { name: category, exact: true })
    expect(categoryButton).toBeTruthy()
    await user.click(categoryButton)
    await loaded([88])
    expect(requests.some((request) =>
      request.path === '/products' && request.query.get('category') === category)).toBe(true)
    expect(screen.getByText(category, { selector: 'h3' })).toBeTruthy()

    const searchInput = await openHeaderSearch(user)
    await user.type(searchInput, 'sample')
    await loaded([88])
    await waitFor(() => expect(requests.some((request) =>
      request.path === '/products' &&
      request.query.get('category') === category &&
      request.query.get('search') === 'sample')).toBe(true))
  })

  it('keeps buyer categories in the requested order after All Products', () => {
    render(<App />)
    const categorySection = screen.getByRole('heading', { name: 'Shop by Category' }).closest('section')
    expect(Array.from(categorySection.querySelectorAll('.category-grid button'))
      .map((button) => button.textContent.replace(/\s+/g, ' ').trim()))
      .toEqual([
        'All Products',
        'Groceries',
        'Food',
        'Electronics',
        'Fashion',
        'Home',
        'Beauty & Personal Care',
        'Garden & Outdoor',
        'Baby & Kids',
        'Books & Stationery',
        'Other',
      ])
  })

  it('keeps categories in one horizontal row when See all is selected', async () => {
    const user = userEvent.setup()
    render(<App />)
    const categorySection = screen.getByRole('heading', { name: 'Shop by Category' }).closest('section')
    const categoryList = categorySection.querySelector('.category-grid')
    const scroller = within(categorySection).getByTestId('category-scroller')

    await user.click(within(categorySection).getByRole('button', { name: 'See all' }))
    expect(categoryList.classList.contains('expanded')).toBe(false)
    expect(categoryList.querySelectorAll('.category-icon-circle')).toHaveLength(11)
    expect(within(categorySection).getByRole('button', { name: 'Back to start' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(within(categorySection).getByRole('button', { name: 'Back to start' }))
    expect(categoryList.classList.contains('expanded')).toBe(false)
    expect(scroller.classList.contains('expanded')).toBe(false)
  })

  it('shows unique shops and opens the selected seller storefront', async () => {
    const secondShop = { id: 2, name: 'Second Shop', whatsapp: '263771111111', location: 'Harare', product: 'Garden goods' }
    shops = [secondShop, { ...seller }]
    products[0].sellerId = 2
    products[1].sellerId = 2
    const user = userEvent.setup()
    render(<App />)

    await loaded(popularProductIds())
    expect(await screen.findByText('Explore Shops')).toBeTruthy()
    const shopGrid = within(document.querySelector('.shop-grid'))
    expect(shopGrid.getByRole('heading', { name: 'Fixture Shop' })).toBeTruthy()
    expect(shopGrid.getAllByRole('heading', { name: 'Second Shop' })).toHaveLength(1)

    const card = shopGrid.getByRole('heading', { name: 'Second Shop' }).closest('.shop-card')
    await user.click(within(card).getByRole('link', { name: 'View Shop' }))
    expect(await screen.findByRole('heading', { name: 'Second Shop' })).toBeTruthy()
    await waitFor(() => expect(ids()).toEqual([1, 2]))
    expect(requests.some((request) => request.path === '/products' && request.query.get('sellerId') === '2')).toBe(true)
    expect(new URL(window.location.href).searchParams.get('shop')).toBe('2')
    expect(screen.getByText('2 products listed')).toBeTruthy()
    expect(screen.getAllByTestId(/^product-card-heart-/)).toHaveLength(cards().length)
    expect(screen.getAllByTestId(/^product-card-heart-/)).toHaveLength(2)
  })

  it('links a product-card seller name to the correct shop without opening product details', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())

    await user.click(screen.getAllByRole('link', { name: 'View Fixture Shop shop' })[0])
    expect(await screen.findByRole('heading', { name: 'Fixture Shop' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Product', exact: true })).toBeNull()
    expect(new URL(window.location.href).searchParams.get('shop')).toBe('1')
  })

  it('opens a shop directly from its stable link and shows an invalid-shop state', async () => {
    window.history.replaceState({}, '', '/?shop=2')
    shops.push({ id: 2, name: 'Second Shop', whatsapp: '263771111111', location: 'Harare', product: '' })
    const { unmount } = render(<App />)
    expect(await screen.findByRole('heading', { name: 'Second Shop' })).toBeTruthy()
    expect(requests.some((request) => request.path === '/sellers/2/shop' && request.method === 'GET')).toBe(true)
    expect(requests.some((request) => request.path === '/products' && request.query.get('sellerId') === '2')).toBe(true)

    unmount()
    window.history.replaceState({}, '', '/?shop=999')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Shop not found' })).toBeTruthy()
  })

  it('shares a shop with a stable link through WhatsApp and copy', async () => {
    shops.push({ id: 2, name: 'Second Shop', whatsapp: '263771111111', location: 'Harare', product: 'Garden goods' })
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<App />)

    await screen.findByRole('heading', { name: 'Explore Shops' })
    await waitFor(() =>
      expect(within(document.querySelector('.shop-grid')).getByRole('heading', { name: 'Second Shop' })).toBeTruthy(),
    )
    const card = within(document.querySelector('.shop-grid'))
      .getByRole('heading', { name: 'Second Shop' })
      .closest('.shop-card')
    await user.click(within(card).getByRole('button', { name: 'Share Second Shop' }))
    const dialog = await screen.findByRole('dialog', { name: 'Share shop' })
    const whatsappText = new URL(within(dialog).getByRole('link', { name: /Share on WhatsApp/ }).href).searchParams.get('text')
    expect(whatsappText).toContain('Second Shop')
    expect(whatsappText).toContain('Harare')
    expect(whatsappText).toContain('?shop=2')
    await user.click(within(dialog).getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?shop=2`)
    expect(within(dialog).getByText('Shop link copied.')).toBeTruthy()
  })

  it('paginates the full Explore Shops directory without repeating sellers', async () => {
    shops = Array.from({ length: 14 }, (_, index) => ({
      id: index + 1,
      name: `Shop ${index + 1}`,
      whatsapp: '263771111111',
      location: 'Harare',
      product: '',
    }))
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Explore Shops' })
    await waitFor(() => expect(within(document.querySelector('.shop-grid')).getAllByRole('heading')).toHaveLength(6))

    await user.click(screen.getByRole('button', { name: /View all shops/ }))
    await waitFor(() => expect(within(document.querySelector('.shop-grid')).getAllByRole('heading')).toHaveLength(12))
    expect(requests.some((request) => request.path === '/sellers' && request.query.get('limit') === '12' && request.query.get('offset') === '0')).toBe(true)
    await user.click(within(document.querySelector('.explore-shops')).getByRole('button', { name: /^Next/ }))
    await waitFor(() => expect(within(document.querySelector('.shop-grid')).getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['Shop 13', 'Shop 14']))
    expect(requests.some((request) => request.path === '/sellers' && request.query.get('limit') === '12' && request.query.get('offset') === '12')).toBe(true)
  })

  it('opens the correct storefront from the product detail View Shop action', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByTestId('product-card-87'))
    const dialog = await screen.findByRole('dialog', { name: 'Product', exact: true })
    await user.click(within(dialog).getByRole('link', { name: 'View Shop' }))
    expect(await screen.findByRole('heading', { name: 'Fixture Shop' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Product', exact: true })).toBeNull()
    expect(new URL(window.location.href).searchParams.get('shop')).toBe('1')
  })

  it('shows the existing empty state for a new category without listings', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Garden & Outdoor', exact: true }))
    expect(await screen.findByText('No products in this category yet')).toBeTruthy()
  })

  it('hides card sharing while keeping product sharing available in product details', async () => {
    const user = userEvent.setup()
    const product = products[86]
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    render(<App />)
    await loaded(popularProductIds())

    const card = screen.getByTestId(`product-card-${product.id}`)
    expect(within(card).queryByRole('button', { name: `Share ${product.name}` })).toBeNull()
    await user.click(card)
    const detailDialog = await screen.findByRole('dialog', { name: 'Product', exact: true })
    await user.click(within(detailDialog).getByRole('button', { name: 'Share Product' }))
    const shareDialog = await screen.findByRole('dialog', { name: 'Share product' })
    expect(within(shareDialog).getByText(product.name)).toBeTruthy()
    expect(within(shareDialog).getByText('$25.00')).toBeTruthy()
    expect(requests.some((request) => request.path === `/products/${product.id}` && request.method === 'GET')).toBe(true)

    const whatsapp = within(shareDialog).getByRole('link', { name: /Share on WhatsApp/ })
    const whatsappText = new URL(whatsapp.href).searchParams.get('text')
    expect(whatsapp.href).toContain('https://wa.me/?text=')
    expect(whatsappText).toContain(product.name)
    expect(whatsappText).toContain('$25.00 on Sekayi')
    expect(whatsappText).toContain(`?product=${product.id}`)

    await user.click(within(shareDialog).getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?product=${product.id}`)
    expect(within(shareDialog).getByText('Product link copied.')).toBeTruthy()
  })

  it('offers native device sharing with the selected product image when supported', async () => {
    const user = userEvent.setup()
    const share = vi.fn().mockResolvedValue(undefined)
    const canShare = vi.fn(({ files }) => Array.isArray(files) && files.length === 1)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare })
    render(<App />)
    await loaded(popularProductIds())
    const product = products[86]

    await user.click(screen.getByTestId(`product-card-${product.id}`))
    const detailDialog = await screen.findByRole('dialog', { name: 'Product', exact: true })
    await within(detailDialog).findByText('Photo 1 of 3')
    await user.click(within(detailDialog).getByRole('button', { name: 'Share Product' }))
    const shareDialog = await screen.findByRole('dialog', { name: 'Share product' })
    await user.click(within(shareDialog).getByRole('button', { name: 'Share using your device' }))

    await waitFor(() => expect(share).toHaveBeenCalledOnce())
    expect(share.mock.calls[0][0]).toMatchObject({
      title: `${product.name} | Sekayi`,
      text: `${product.name} — $25.00 on Sekayi`,
      url: `${window.location.origin}/?product=${product.id}`,
    })
    expect(share.mock.calls[0][0].files[0].type).toBe('image/png')
  })

  it.each([1, 2])('opens product %s from its shared URL and keeps the ID after loading', async (productId) => {
    window.history.replaceState({}, '', `/?product=${productId}`)
    const user = userEvent.setup()
    render(<App />)
    const dialog = await screen.findByRole('dialog', { name: 'Product', exact: true })
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: products[productId - 1].name })).toBeTruthy())
    expect(requests.some((request) => request.path === `/products/${productId}` && request.method === 'GET')).toBe(true)

    await user.click(within(dialog).getByRole('button', { name: 'Share Product' }))
    const shareDialog = await screen.findByRole('dialog', { name: 'Share product' })
    expect(within(shareDialog).getByLabelText('Product link').value)
      .toBe(`${window.location.origin}/?product=${productId}`)
  })
  it('uses one random product request for featured and popular sections, not the entire inventory', async () => {
    render(<App />)
    await loaded(popularProductIds())
    const request = requests.find((r) => r.path === '/products' && r.query.get('popular') === 'true')
    expect(Object.fromEntries(request.query)).toEqual({ limit: '26', popular: 'true' })
    expect(within(screen.getByTestId('featured-carousel')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(6)
    expect(within(screen.getByTestId('product-listing-results')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(20)
    expect(within(screen.getByTestId('product-listing-results')).queryByRole('button', { name: /^Next/ })).toBeNull()
  })

  it('splits a small catalogue between featured and popular without emptying Recently Added', async () => {
    products = makeProducts().slice(0, 6)
    render(<App />)
    await waitFor(() =>
      expect(within(screen.getByTestId('featured-carousel')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(3),
    )
    expect(within(screen.getByTestId('product-listing-results')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(3)
    expect(within(screen.getByTestId('recently-added-products')).getAllByTestId(/^product-card-\d+$/)).toHaveLength(6)
  })

  it.each(['all', 'search', 'category'])('reaches every later-page %s result without gaps or duplicates', async (mode) => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())
    if (mode === 'all') await user.click(within(screen.getByTestId('product-listing-results')).getByRole('button', { name: /View all/ }))
    if (mode === 'search') {
      await openHeaderSearch(user)
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search products' }), { target: { value: 'Camera' } })
      const preview = await screen.findByTestId('search-preview')
      await waitFor(() => expect(within(preview).getAllByTestId(/^product-card-\d+$/)).toHaveLength(8))
      await user.click(within(preview).getByRole('button', { name: 'View All Results' }))
    }
    if (mode === 'category') await user.click(screen.getByRole('button', { name: 'Electronics', exact: true }))
    const total = mode === 'all' ? 87 : 67
    const seen = []
    for (let offset = 0; offset < total; offset += 20) {
      const expected = Array.from({ length: Math.min(20, total - offset) }, (_, i) => offset + i + 1)
      await loaded(expected)
      seen.push(...ids())
      expect(screen.getByText(`Page ${offset / 20 + 1} of ${Math.ceil(total / 20)}`)).toBeTruthy()
      if (offset + 20 < total) await user.click(screen.getByRole('button', { name: /^Next/ }))
    }
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => i + 1))
    expect(screen.getByRole('button', { name: /^Next/ }).disabled).toBe(true)
    const pageRequests = requests.filter((r) => r.path === '/products' && r.query.has('offset'))
    for (const offset of Array.from({ length: Math.ceil(total / 20) }, (_, i) => i * 20)) {
      expect(pageRequests.some((r) => r.query.get('offset') === String(offset) && r.query.get('limit') === '20' &&
        (mode !== 'search' || r.query.get('search') === 'Camera') &&
        (mode !== 'category' || r.query.get('category') === 'Electronics'))).toBe(true)
    }
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    await loaded(Array.from({ length: 20 }, (_, i) => (Math.ceil(total / 20) - 2) * 20 + i + 1))
    // Changing the category from a later page must start at offset zero.
    await user.click(screen.getByRole('button', { name: 'Groceries', exact: true }))
    if (mode === 'search') await user.clear(screen.getByRole('searchbox'))
    await loaded(Array.from({ length: 20 }, (_, i) => 68 + i))
  })

  it('renders a lightweight thumbnail URL but fetches all three photos for detail', async () => {
    const user = userEvent.setup()
    render(<App />)
    await loaded(popularProductIds())
    const card = screen.getByTestId('product-card-87')
    expect(within(card).getByRole('img').getAttribute('src')).toBe('/api/products/87/image?v=1')
    await user.click(card)
    const dialog = await screen.findByRole('dialog', { name: 'Product', exact: true })
    expect(new URL(window.location.href).searchParams.get('product')).toBe('87')
    await within(dialog).findByText('Photo 1 of 3')
    for (let index = 0; index < 3; index++) {
      expect(within(dialog).getByRole('img').getAttribute('src')).toBe(photos[index])
      await user.click(within(dialog).getByRole('button', { name: 'Next photo' }))
    }
    expect(requests.some((r) => r.path === '/products/87' && r.method === 'GET')).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Close', exact: true }))
    expect(new URL(window.location.href).searchParams.has('product')).toBe(false)
  })
})

async function dashboard(user) {
  localStorage.setItem('sekayiSeller', JSON.stringify(seller))
  render(<App />)
  await user.click(within(screen.getByRole('navigation', { name: 'Desktop primary' }))
    .getByRole('button', { name: 'Dashboard', exact: true }))
  const dialog = await screen.findByRole('dialog', { name: 'Seller Dashboard' })
  await waitFor(() => expect(within(dialog).getAllByRole('button', { name: /^Edit$/ })).toHaveLength(87))
  return dialog
}

describe('administrator Bulk Photo Listing entry point', () => {
  it('links from the seller dashboard to the protected administrator route', async () => {
    const user = userEvent.setup()
    const dashboardDialog = await dashboard(user)
    const link = within(dashboardDialog).getByTestId('button-open-bulk-photo-listing')
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('/admin/bulk-listings')
  })
})

describe('seller photo editing', () => {
  it('waits for the full gallery before exposing an edit form', async () => {
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    let resolveDetail
    pendingDetail = new Promise((resolve) => { resolveDetail = resolve })
    await user.click(within(dialog).getAllByRole('button', { name: /^Edit$/ })[0])
    expect(screen.queryByRole('dialog', { name: 'Edit Product' })).toBeNull()
    expect(requests.some((r) => r.path === '/products/1' && r.method === 'GET')).toBe(true)
    await act(async () => { resolveDetail(new Response(JSON.stringify({ ...products[0], seller }))) })
    const form = await screen.findByRole('dialog', { name: 'Edit Product' })
    expect(within(form).getAllByRole('img').map((img) => img.getAttribute('src'))).toEqual(photos)
  })

  it('does not allow a lightweight listing to be saved when full-gallery fetch fails', async () => {
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    detailFailure = true
    await user.click(within(dialog).getAllByRole('button', { name: /^Edit$/ })[0])
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Gallery unavailable'))
    expect(screen.queryByRole('dialog', { name: 'Edit Product' })).toBeNull()
    expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })

  it('preserves an expanded category when editing an existing listing', async () => {
    products[0].category = 'Beauty & Personal Care'
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    await user.click(within(dialog).getAllByRole('button', { name: /^Edit$/ })[0])
    const form = await screen.findByRole('dialog', { name: 'Edit Product' })
    expect(within(form).getByLabelText('Category').value).toBe('Beauty & Personal Care')
    await user.click(within(form).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Product' })).toBeNull())
    expect(JSON.parse(requests.find((request) => request.method === 'PATCH').body).category)
      .toBe('Beauty & Personal Care')
  })

  it('lets sellers publish products in each newly supported category', async () => {
    const categories = [
      'Beauty & Personal Care',
      'Garden & Outdoor',
      'Baby & Kids',
      'Books & Stationery',
    ]
    const user = userEvent.setup()
    const dialog = await dashboard(user)

    for (const [index, category] of categories.entries()) {
      await user.click(within(dialog).getByRole('button', { name: 'Add Product' }))
      const form = await screen.findByRole('dialog', { name: 'Add Product' })
      if (index === 0) {
        expect(Array.from(within(form).getByLabelText('Category').options)
          .slice(1).map((option) => option.textContent)).toEqual([
          'Groceries',
          'Food',
          'Electronics',
          'Fashion',
          'Home',
          'Beauty & Personal Care',
          'Garden & Outdoor',
          'Baby & Kids',
          'Books & Stationery',
          'Other',
        ])
      }
      await user.type(within(form).getByLabelText('Product name'), `New listing ${index + 1}`)
      await user.type(within(form).getByLabelText('Price (USD)'), '12')
      await user.selectOptions(within(form).getByLabelText('Category'), category)
      await user.type(within(form).getByLabelText('Description'), 'Category test listing')
      await user.type(within(form).getByLabelText('Location'), 'Harare')
      await user.click(within(form).getByRole('button', { name: 'Publish Product' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add Product' })).toBeNull())
      const saved = products.at(-1)
      expect(saved.category).toBe(category)
      expect(saved.sellerId).toBe(seller.id)
    }

    expect(requests.filter((request) => request.method === 'POST' && request.path === '/products')
      .map((request) => JSON.parse(request.body).category)).toEqual(categories)
  }, 30_000)

  it.each(['preserve', 'remove-first', 'remove-middle', 'remove-all'])('%s: saves exactly the intended photos without duplicating the primary base64', async (mode) => {
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    await user.click(within(dialog).getAllByRole('button', { name: /^Edit$/ })[0])
    const form = await screen.findByRole('dialog', { name: 'Edit Product' })
    await user.clear(within(form).getByLabelText('Product name'))
    await user.type(within(form).getByLabelText('Product name'), 'Updated camera')
    await user.clear(within(form).getByLabelText('Price (USD)'))
    await user.type(within(form).getByLabelText('Price (USD)'), '31.50')
    if (mode === 'remove-first') await user.click(within(form).getByRole('button', { name: 'Remove photo 1' }))
    if (mode === 'remove-middle') await user.click(within(form).getByRole('button', { name: 'Remove photo 2' }))
    if (mode === 'remove-all') {
      for (let i = 0; i < 3; i++) await user.click(within(form).getByRole('button', { name: 'Remove photo 1' }))
    }
    const expected = mode === 'preserve' ? photos : mode === 'remove-first' ? photos.slice(1) : mode === 'remove-middle' ? [photos[0], photos[2]] : []
    await user.click(within(form).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Product' })).toBeNull())
    const patch = requests.find((r) => r.method === 'PATCH')
    const body = JSON.parse(patch.body)
    expect(body).toMatchObject({ name: 'Updated camera', price: 31.5, images: expected })
    if (expected.length) expect(body).not.toHaveProperty('image')
    else expect(body.image).toBe('📦')
    for (const photo of expected) expect(patch.body.split(photo)).toHaveLength(2)
    const reloaded = await marketplaceApi.getProduct(1)
    expect(reloaded.images).toEqual(expected)
    expect(reloaded.image).toBe(expected[0] || '📦')
    // Reopening must use the saved gallery, including an intentional empty gallery.
    await user.click(within(dialog).getAllByRole('button', { name: /^Edit$/ })[0])
    const reopened = await screen.findByRole('dialog', { name: 'Edit Product' })
    expect(within(reopened).queryAllByRole('img').map((img) => img.getAttribute('src'))).toEqual(expected)
  })

  it('keeps API-relative image paths inside the artifact API and falls back to legacy images', () => {
    expect(productImageSrc(lightweight(products[0]))).toBe('/api/products/1/image?v=1')
    render(<Thumb product={{ name: 'Legacy', image: photos[0] }} />)
    expect(screen.getByRole('img').getAttribute('src')).toBe(photos[0])
  })
})

describe('seller storefront profile editing', () => {
  it('closes the dashboard before showing the seller public shop', async () => {
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    await user.click(within(dialog).getByRole('button', { name: 'View public shop' }))

    expect(await screen.findByRole('heading', { name: 'Fixture Shop' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Seller Dashboard' })).toBeNull()
    expect(new URL(window.location.href).searchParams.get('shop')).toBe('1')
  })

  it('lets sellers update the existing optional shop description', async () => {
    const user = userEvent.setup()
    const dialog = await dashboard(user)
    await user.click(within(dialog).getByRole('button', { name: 'Edit shop details' }))
    await user.clear(within(dialog).getByLabelText('Shop description (optional)'))
    await user.type(within(dialog).getByLabelText('Shop description (optional)'), 'Books and school supplies')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(requests.some((request) =>
      request.path === '/sellers/1' &&
      request.method === 'PATCH' &&
      JSON.parse(request.body).product === 'Books and school supplies')).toBe(true))
    expect(await within(dialog).findByText('Books and school supplies')).toBeTruthy()
  })
})
