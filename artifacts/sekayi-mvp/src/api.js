const API_BASE = `${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/api`

async function request(path, options = {}, withTotal = false) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  })

  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const body = await response.json()
      message = body.error || message
    } catch {
      // Keep the HTTP status message when the server did not return JSON.
    }
    const error = new Error(message)
    error.status = response.status
    throw error
  }

  if (response.status === 204) return null
  const body = await response.json()
  return withTotal ? { items: body, total: Number(response.headers.get('X-Total-Count') ?? body.length) } : body
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read the catalogue image.'))
    reader.readAsDataURL(blob)
  })
}

const json = (method, body) => ({
  method,
  body: JSON.stringify(body),
})

function productQuery(params = {}) {
    const query = new URLSearchParams()
    if (params.search) query.set('search', params.search)
    if (params.category && params.category !== 'All') {
      query.set('category', params.category)
    }
    for (const key of ['sellerId', 'limit', 'offset', 'popular']) {
      if (params[key] !== undefined) query.set(key, String(params[key]))
    }
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return `/products${suffix}`
}

function sellerQuery(params = {}) {
  const query = new URLSearchParams()
  for (const key of ['limit', 'offset']) {
    if (params[key] !== undefined) query.set(key, String(params[key]))
  }
  return `/sellers${query.size ? `?${query.toString()}` : ''}`
}

export function productImageSrc(product) {
  return product.imageUrl ? `${API_BASE}${product.imageUrl}` : product.image
}

export const marketplaceApi = {
  listRiders: () => request('/riders'),
  createRider: (body) => request('/riders', json('POST', body)),
  updateRider: (id, body) => request(`/riders/${id}`, json('PATCH', body)),
  deleteRider: (id, managementToken) => request(`/riders/${id}`, json('DELETE', { managementToken })),
  listSellersPage: (params = {}, signal) => request(sellerQuery(params), { signal }, true),
  listProducts: (params = {}) => request(productQuery(params)),
  listProductsPage: (params = {}, signal) => request(productQuery(params), { signal }, true),
  getProduct: (productId) => request(`/products/${productId}`),
  createSeller: (body) => request('/sellers', json('POST', body)),
  getSeller: (sellerId) => request(`/sellers/${sellerId}`),
  updateSeller: (sellerId, body) =>
    request(`/sellers/${sellerId}`, json('PATCH', body)),
  deleteSeller: (sellerId) =>
    request(`/sellers/${sellerId}`, { method: 'DELETE' }),
  createBuyer: (body) => request('/buyers', json('POST', body)),
  getBuyer: (buyerId) => request(`/buyers/${buyerId}`),
  updateBuyer: (buyerId, body) =>
    request(`/buyers/${buyerId}`, json('PATCH', body)),
  deleteBuyer: (buyerId) =>
    request(`/buyers/${buyerId}`, { method: 'DELETE' }),
  createProduct: (body) => request('/products', json('POST', body)),
  previewCatalogueLink: (url) => request('/imports/catalogue-preview', json('POST', { url })),
  catalogueImagePreviewUrl: (url) => `${API_BASE}/imports/catalogue-image?url=${encodeURIComponent(url)}`,
  async importCatalogueImage(url) {
    const response = await fetch(`${API_BASE}/imports/catalogue-image?url=${encodeURIComponent(url)}`)
    if (!response.ok) {
      let message = `Image request failed (${response.status})`
      try {
        message = (await response.json()).error || message
      } catch {
        // Keep the HTTP status message when the API does not return JSON.
      }
      throw new Error(message)
    }
    const blob = await response.blob()
    if (blob.size > 2 * 1024 * 1024) throw new Error('The catalogue image exceeds the 2 MB limit.')
    return readBlobAsDataUrl(blob)
  },
  updateProduct: (productId, body) =>
    request(`/products/${productId}`, json('PATCH', body)),
  deleteProduct: (productId) => request(`/products/${productId}`, { method: 'DELETE' }),
  getCart: (buyerId) => request(`/buyers/${buyerId}/cart`),
  addCartItem: (buyerId, body) =>
    request(`/buyers/${buyerId}/cart/items`, json('POST', body)),
  updateCartItem: (buyerId, productId, quantity) =>
    request(
      `/buyers/${buyerId}/cart/items/${productId}`,
      json('PATCH', { quantity }),
    ),
  removeCartItem: (buyerId, productId) =>
    request(`/buyers/${buyerId}/cart/items/${productId}`, { method: 'DELETE' }),
  createOrder: (buyerId, deliveryLocation, checkoutAttemptId) =>
    request(`/buyers/${buyerId}/orders`, json('POST', { deliveryLocation, checkoutAttemptId })),
  getSellerOrderCount: (sellerId) =>
    request(`/sellers/${sellerId}/orders/count`),
}

export function cartItemsFromResponse(cart) {
  return (cart?.items || []).map((item) => ({
    ...item.product,
    id: item.productId,
    quantity: item.quantity,
  }))
}