// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import QuickImport from '../src/components/market/QuickImport.jsx'
import {
  findPotentialDuplicate,
  MAX_QUICK_IMPORT_IMAGE_BYTES,
  MAX_QUICK_IMPORT_IMAGES,
  MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM,
  parsePastedProducts,
} from '../src/quickImport.js'

const api = vi.hoisted(() => ({
  previewCatalogueLink: vi.fn(),
  catalogueImagePreviewUrl: vi.fn((url) => `/api/imports/catalogue-image?url=${encodeURIComponent(url)}`),
  importCatalogueImage: vi.fn(),
  createProduct: vi.fn(),
}))

vi.mock('../src/api.js', () => ({ marketplaceApi: api }))

const seller = { id: 12, location: 'Harare' }
const categories = ['Groceries', 'Home', 'Other']

beforeEach(() => {
  api.previewCatalogueLink.mockReset()
  api.catalogueImagePreviewUrl.mockClear()
  api.importCatalogueImage.mockReset()
  api.createProduct.mockReset()
})

afterEach(() => cleanup())

describe('Sekayi Quick Import parsing and duplicate checks', () => {
  it('parses labeled multi-line product blocks with currency and category', () => {
    const products = parsePastedProducts(`Product: Garden Spade
Price: USD 12.50
Category: Garden & Outdoor
Description: Steel hand tool

Name: Blue Notebook
Price: $3.25
Description: Ruled exercise book`)

    expect(products).toHaveLength(2)
    expect(products[0]).toMatchObject({
      name: 'Garden Spade',
      price: 12.5,
      currency: 'USD',
      category: 'Garden & Outdoor',
      description: 'Steel hand tool',
    })
    expect(products[1]).toMatchObject({
      name: 'Blue Notebook',
      price: 3.25,
      currency: 'USD',
      description: 'Ruled exercise book',
    })
  })

  it('parses pipe-delimited products and retains non-USD currency for review', () => {
    expect(parsePastedProducts('Handmade Basket | ZWL 18.00 | Woven reed basket | Home | ZWL')[0])
      .toMatchObject({ name: 'Handmade Basket', price: 18, currency: 'ZWL', category: 'Home' })
  })

  it('parses a simple name and price line', () => {
    expect(parsePastedProducts('Cooking Oil - $4.75 - 2 litre bottle')[0])
      .toMatchObject({ name: 'Cooking Oil', price: 4.75, currency: 'USD', description: '2 litre bottle' })
  })

  it('flags a potential duplicate by normalized product name without overwriting it', () => {
    const duplicate = { id: 42, name: '  BLUE   Notebook ', price: 2 }
    expect(findPotentialDuplicate({ name: 'Blue Notebook' }, [duplicate])).toBe(duplicate)
    expect(findPotentialDuplicate({ name: 'Green Notebook' }, [duplicate])).toBeNull()
  })

  it('exports conservative upload and confirmation limits', () => {
    expect(MAX_QUICK_IMPORT_IMAGE_BYTES).toBe(2 * 1024 * 1024)
    expect(MAX_QUICK_IMPORT_IMAGES).toBe(20)
    expect(MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM).toBe(10)
  })
})

describe('Quick Import seller review flow', () => {
  it('previews a public product link and imports only after explicit confirmation', async () => {
    const user = userEvent.setup()
    const onImported = vi.fn()
    api.previewCatalogueLink.mockResolvedValue([{
      name: 'Handwoven Basket',
      description: 'Made in Harare',
      price: 18,
      currency: 'USD',
      category: 'Home',
      imageUrls: [],
      sourceUrl: 'https://shop.example.com/basket',
      sourceId: 'BASKET-1',
    }])
    api.createProduct.mockResolvedValue({ id: 81, name: 'Handwoven Basket', sellerId: seller.id })
    render(<QuickImport seller={seller} existingProducts={[]} categories={categories} onClose={vi.fn()} onImported={onImported} />)

    await user.type(screen.getByTestId('input-product-links'), 'https://shop.example.com/basket')
    await user.click(screen.getByTestId('button-preview-links'))
    expect(await screen.findByTestId(/^candidate-link-/)).toBeTruthy()
    expect(api.previewCatalogueLink).toHaveBeenCalledWith('https://shop.example.com/basket')
    expect(api.createProduct).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('button-confirm-import'))
    await waitFor(() => expect(api.createProduct).toHaveBeenCalledTimes(1))
    expect(api.createProduct).toHaveBeenCalledWith(expect.objectContaining({
      sellerId: seller.id,
      name: 'Handwoven Basket',
      price: 18,
      category: 'Home',
      location: 'Harare',
    }))
    expect(onImported).toHaveBeenCalledWith([{ id: 81, name: 'Handwoven Basket', sellerId: seller.id }])
    expect(screen.getByTestId(/^status-imported-/)).toBeTruthy()
  })

  it('previews catalogue pictures through the safe API path and copies them only on confirmation', async () => {
    const user = userEvent.setup()
    const sourcePhoto = 'https://cdn.example.com/basket.jpg'
    const storedPhoto = 'data:image/jpeg;base64,c2FmZQ=='
    api.previewCatalogueLink.mockResolvedValue([{
      name: 'Market Basket',
      description: 'Woven reed',
      price: 15,
      currency: 'USD',
      category: 'Home',
      imageUrls: [sourcePhoto],
      sourceUrl: 'https://shop.example.com/basket',
      sourceId: 'MK-15',
    }])
    api.importCatalogueImage.mockResolvedValue(storedPhoto)
    api.createProduct.mockResolvedValue({ id: 83, name: 'Market Basket', sellerId: seller.id })
    render(<QuickImport seller={seller} existingProducts={[]} categories={categories} onClose={vi.fn()} />)

    await user.type(screen.getByTestId('input-product-links'), 'https://shop.example.com/basket')
    await user.click(screen.getByTestId('button-preview-links'))
    const candidate = await screen.findByTestId(/^candidate-link-/)
    expect(candidate.querySelector('img').getAttribute('src')).toContain('/api/imports/catalogue-image?url=')
    expect(api.importCatalogueImage).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('button-confirm-import'))
    await waitFor(() => expect(api.createProduct).toHaveBeenCalledTimes(1))
    expect(api.importCatalogueImage).toHaveBeenCalledWith(sourcePhoto)
    expect(api.createProduct.mock.calls[0][0].images).toEqual([storedPhoto])
  })

  it('keeps duplicate listings unselected until the seller explicitly selects them', async () => {
    const user = userEvent.setup()
    const existing = [{ id: 2, name: 'Blue Notebook', price: 4 }]
    render(<QuickImport seller={seller} existingProducts={existing} categories={categories} onClose={vi.fn()} />)
    await user.click(screen.getByTestId('source-paste-tab'))
    await user.type(screen.getByTestId('input-pasted-products'), 'Name: Blue Notebook\nPrice: USD 4\nCategory: Home\nDescription: Ruled pages')
    await user.click(screen.getByTestId('button-parse-paste'))
    const warning = await screen.findByTestId(/^warning-duplicate-/)
    expect(warning.textContent).toContain('will not overwrite')
    const candidateId = warning.closest('article').dataset.testid.replace('candidate-', '')
    expect(screen.getByTestId(`checkbox-select-${candidateId}`).checked).toBe(false)
    expect(api.createProduct).not.toHaveBeenCalled()
  })

  it('keeps non-USD candidates out of the import until manually changed to USD', async () => {
    const user = userEvent.setup()
    render(<QuickImport seller={seller} existingProducts={[]} categories={categories} onClose={vi.fn()} />)
    await user.click(screen.getByTestId('source-paste-tab'))
    await user.type(screen.getByTestId('input-pasted-products'), 'Name: Woven Basket\nPrice: ZWL 20\nCategory: Home')
    await user.click(screen.getByTestId('button-parse-paste'))
    const warning = await screen.findByTestId(/^warning-currency-/)
    expect(warning.textContent).toContain('no conversion')
    expect(screen.getByTestId('button-confirm-import').disabled).toBe(true)
  })

  it('assigns validated local photo data only when the seller confirms', async () => {
    const user = userEvent.setup()
    api.createProduct.mockResolvedValue({ id: 82, name: 'Canvas Bag', sellerId: seller.id })
    render(<QuickImport seller={seller} existingProducts={[]} categories={categories} onClose={vi.fn()} />)
    await user.click(screen.getByTestId('source-paste-tab'))
    await user.type(screen.getByTestId('input-pasted-products'), 'Name: Canvas Bag\nPrice: USD 12\nCategory: Home')
    await user.click(screen.getByTestId('button-parse-paste'))

    await user.click(screen.getByTestId('source-photos-tab'))
    await user.upload(screen.getByTestId('input-local-photos'), new File(['image-bytes'], 'bag.png', { type: 'image/png' }))
    expect(await screen.findByTestId(/^photo-local-/)).toBeTruthy()

    const attach = await screen.findByTestId(/^checkbox-attach-/)
    await user.click(attach)
    expect(api.createProduct).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('button-confirm-import'))
    await waitFor(() => expect(api.createProduct).toHaveBeenCalledTimes(1))
    expect(api.createProduct.mock.calls[0][0].images[0]).toMatch(/^data:image\/png;base64,/)
  })

  it('explains that Meta catalogue access is unavailable until authorized setup exists', async () => {
    const user = userEvent.setup()
    render(<QuickImport seller={seller} existingProducts={[]} categories={categories} onClose={vi.fn()} />)
    await user.click(screen.getByTestId('source-whatsapp-tab'))
    expect(screen.getByTestId('panel-whatsapp').textContent).toContain('nothing is being imported')
    expect(screen.getByTestId('panel-whatsapp').textContent).toContain('whatsapp_business_management')
  })
})
