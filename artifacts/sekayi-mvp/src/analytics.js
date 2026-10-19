// Replit injects the tracker after analytics is enabled and the app is published.
// Never install a second tracker or put account/contact details in these events.
const category = (value) =>
  ['All', 'Groceries', 'Food', 'Electronics', 'Fashion', 'Home', 'Other'].includes(value)
const count = (value) => Number.isSafeInteger(value) && value >= 0
const eventFields = {
  product_viewed: { category },
  category_selected: { category },
  buyer_registered: {},
  seller_registered: {},
  product_published: { category, image_count: count },
  cart_item_added: { category },
  order_placed: { item_count: count },
  seller_contact_clicked: { category },
  rider_registered: { source: (value) => ['registration', 'saved_device'].includes(value) },
  rider_directory_opened: { source: (value) => value === 'cart' },
  rider_contact_clicked: {},
}

export function trackEvent(name, data = {}) {
  if (typeof window === 'undefined' || !Object.hasOwn(eventFields, name)) return
  try {
    const safeData = {}
    for (const [key, valid] of Object.entries(eventFields[name])) {
      if (valid(data[key])) safeData[key] = data[key]
    }
    const pending = window.umami?.track?.(name, safeData)
    // Some trackers return promises. Neither rejections nor synchronous errors
    // may interfere with registration, checkout, or contact actions.
    pending?.catch?.(() => {})
  } catch {
    // Analytics is optional and must never break marketplace behavior.
  }
}
