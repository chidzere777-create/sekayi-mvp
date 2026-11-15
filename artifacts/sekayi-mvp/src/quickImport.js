const MAX_PASTED_PRODUCTS = 30
const MONEY_PATTERN = /(?:([A-Z]{3})\s*)?(?:[$€£]\s*)?(\d[\d,]*(?:\.\d{1,4})?)/i

const currencyFromLine = (value) => {
  const code = value.match(/\b(USD|ZWL|ZWG|ZIG|ZAR|EUR|GBP)\b/i)?.[1]
  if (code) return code.toUpperCase()
  if (value.includes('$')) return 'USD'
  if (value.includes('€')) return 'EUR'
  if (value.includes('£')) return 'GBP'
  return null
}

const readPrice = (value) => {
  const match = value.match(MONEY_PATTERN)
  if (!match) return { price: null, currency: currencyFromLine(value) }
  const price = Number(match[2].replace(/,/g, ''))
  return {
    price: Number.isFinite(price) && price >= 0 && price <= 1_000_000_000 ? price : null,
    currency: match[1]?.toUpperCase() || currencyFromLine(value),
  }
}

const candidateFromLines = (lines, index) => {
  const fields = {}
  const freeLines = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    const label = line.match(/^(product|name|title|price|currency|description|category)\s*:\s*(.*)$/i)
    if (label) fields[label[1].toLowerCase()] = label[2].trim()
    else if (line) freeLines.push(line)
  }

  if (freeLines.length === 1 && freeLines[0].includes('|')) {
    const parts = freeLines[0].split('|').map((part) => part.trim())
    if (parts.length >= 2) {
      fields.name ||= parts[0]
      fields.price ||= parts[1]
      if (parts[2]) fields.description ||= parts[2]
      if (parts[3]) fields.category ||= parts[3]
      if (parts[4]) fields.currency ||= parts[4]
    }
  } else {
    for (const line of freeLines) {
      if (!fields.name && !fields.product && !fields.title && /[-–—]\s*(?:USD|ZWL|ZWG|ZIG|ZAR|[$€£])/i.test(line)) {
        const parts = line.split(/\s+[-–—]\s+/)
        if (parts.length >= 2) {
          fields.name = parts.shift()
          fields.price = parts.shift()
          if (parts.length) fields.description = parts.join(' — ')
          continue
        }
      }
      if (!fields.name && !fields.product && !fields.title && !MONEY_PATTERN.test(line)) fields.name = line
      else if (!fields.price && MONEY_PATTERN.test(line)) fields.price = line
      else if (!fields.description) fields.description = line
      else fields.description += ` ${line}`
    }
  }

  const name = String(fields.product || fields.name || fields.title || '').trim().slice(0, 160)
  if (!name) return null
  const priceLine = String(fields.price || '')
  const parsedPrice = readPrice(priceLine)
  const explicitCurrency = String(fields.currency || '').trim().toUpperCase()
  const currency = /^(USD|ZWL|ZWG|ZIG|ZAR|EUR|GBP)$/.test(explicitCurrency)
    ? explicitCurrency
    : parsedPrice.currency
  return {
    id: `paste-${index}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
    name,
    description: String(fields.description || '').trim().slice(0, 2_000),
    price: parsedPrice.price,
    currency,
    category: String(fields.category || '').trim().slice(0, 120) || null,
    imageUrls: [],
    sourceUrl: '',
    sourceId: null,
    uploadedImageIndexes: [],
    selected: true,
    importStatus: 'ready',
    importError: '',
  }
}

export const parsePastedProducts = (value) => {
  const blocks = String(value || '').slice(0, 100_000)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').map((line) => line.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0)
  const candidates = []
  for (const lines of blocks) {
    const candidate = candidateFromLines(lines, candidates.length + 1)
    if (candidate) candidates.push(candidate)
    if (candidates.length >= MAX_PASTED_PRODUCTS) break
  }
  return candidates
}

export const normalizeProductName = (value) =>
  String(value || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export const findPotentialDuplicate = (candidate, products = []) => {
  const normalizedName = normalizeProductName(candidate.name)
  if (!normalizedName && !candidate.sourceId) return null
  return products.find((product) => {
    const currentName = normalizeProductName(product.name)
    return (candidate.sourceId && product.sourceId && String(candidate.sourceId) === String(product.sourceId)) ||
      (normalizedName && currentName === normalizedName)
  }) || null
}

export const PRODUCT_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
]

export const MAX_QUICK_IMPORT_IMAGE_BYTES = 2 * 1024 * 1024
export const MAX_QUICK_IMPORT_IMAGES = 20
export const MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM = 10
