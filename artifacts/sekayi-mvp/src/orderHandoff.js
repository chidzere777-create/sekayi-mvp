export const normalizeWhatsapp = (value) => {
  let digits = String(value || '').trim().replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)

  let normalized = digits
  if (/^0?7\d{8}$/.test(digits)) {
    normalized = `263${digits.replace(/^0/, '')}`
  }

  if (!/^[1-9]\d{7,14}$/.test(normalized)) return ''
  if (normalized.startsWith('263') && !/^2637\d{8}$/.test(normalized)) return ''
  return normalized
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
