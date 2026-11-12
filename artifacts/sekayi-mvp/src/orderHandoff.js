const normalizeWhatsapp = (value) => {
  const digits = String(value || '').replace(/\D/g, '')
  const normalized = digits.startsWith('0') ? `263${digits.slice(1)}` : digits
  return /^[1-9]\d{7,14}$/.test(normalized) ? normalized : ''
}

export function buildOrderHandoffs(order, buyer) {
  const sellers = new Map()

  for (const item of order?.items || []) {
    if (!sellers.has(item.sellerId)) {
      sellers.set(item.sellerId, {
        sellerId: item.sellerId,
        sellerName: item.sellerName || 'Seller',
        whatsapp: normalizeWhatsapp(item.sellerWhatsapp),
        products: [],
      })
    }
    sellers.get(item.sellerId).products.push({
      name: item.productName,
      quantity: item.quantity,
    })
  }

  return [...sellers.values()].map((seller) => {
    const productLines = seller.products
      .map((product) => `• ${product.name} × ${product.quantity}`)
      .join('\n')
    const buyerName = buyer?.name?.trim()
    const buyerLine = buyerName ? `Buyer: ${buyerName}\n` : ''
    const message = [
      `Sekayi customer enquiry #${order.id}`,
      `Hello ${seller.sellerName},`,
      `${buyerLine}I'm contacting you about a customer enquiry from Sekayi.`,
      '',
      'Products and quantities:',
      productLines,
      '',
      'Please confirm availability and next steps. This is an enquiry, not a confirmed or completed sale.',
    ].join('\n')

    return {
      sellerId: seller.sellerId,
      sellerName: seller.sellerName,
      productCount: seller.products.length,
      whatsapp: seller.whatsapp,
      message,
      url: seller.whatsapp
        ? `https://wa.me/${seller.whatsapp}?text=${encodeURIComponent(message)}`
        : '',
    }
  })
}
