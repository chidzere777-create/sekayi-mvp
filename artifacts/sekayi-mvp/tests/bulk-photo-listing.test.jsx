// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BulkPhotoListing, { getDraftStatus } from '../src/components/market/BulkPhotoListing.jsx'

const mocks = vi.hoisted(() => ({
  listAllSellers: vi.fn(),
  listAllBulkListingSellers: vi.fn(),
  markBulkPhotoDraftsCleared: vi.fn(),
  publishBulkPhotoProduct: vi.fn(),
  saveBulkPhotoDraft: vi.fn(),
  saveBulkPhotoDrafts: vi.fn(),
  saveBulkPhotoDraftWithImages: vi.fn(),
  getBulkPhotoDrafts: vi.fn(),
  getBulkPhotoDraftImages: vi.fn(),
  metadata: new Map(),
  photos: new Map(),
}))
vi.mock('../src/api.js', () => ({ marketplaceApi: mocks }))
vi.mock('../src/bulkPhotoDrafts.js', () => ({
  markBulkPhotoDraftsCleared: mocks.markBulkPhotoDraftsCleared,
  saveBulkPhotoDraft: mocks.saveBulkPhotoDraft,
  saveBulkPhotoDrafts: mocks.saveBulkPhotoDrafts,
  saveBulkPhotoDraftWithImages: mocks.saveBulkPhotoDraftWithImages,
  getBulkPhotoDrafts: mocks.getBulkPhotoDrafts,
  getBulkPhotoDraftImages: mocks.getBulkPhotoDraftImages,
  isStorageQuotaError: (error) => error?.name === 'QuotaExceededError',
}))

const categories = ['Home', 'Fashion']
const seller = { id: 9, name: 'Mbare Finds', location: 'Harare' }
const sellerBeyondFirstPage = { id: 67, name: 'Mutare Crafts', location: 'Mutare' }
const signatures = {
  'image/jpeg': [0xff, 0xd8, 0xff, 0xdb],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/webp': [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
  'image/gif': [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
  'image/avif': [0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66],
  'image/bmp': [0x42, 0x4d],
}
const makeFile = (name = 'item.jpg', type = 'image/jpeg', bytes = null) =>
  new File([bytes ?? new Uint8Array(signatures[type] || [])], name, { type })

beforeEach(() => {
  mocks.listAllSellers.mockReset().mockResolvedValue([seller])
  mocks.listAllBulkListingSellers.mockReset().mockResolvedValue([seller])
  mocks.markBulkPhotoDraftsCleared.mockReset().mockImplementation(async (ids, clearedAt) => {
    const cleared = []
    ids.forEach((id) => {
      const draft = mocks.metadata.get(id)
      if (draft?.publishedProductId != null && !draft.clearedAt) {
        mocks.metadata.set(id, { ...draft, clearedAt })
        cleared.push(id)
      }
    })
    return cleared
  })
  mocks.publishBulkPhotoProduct.mockReset()
  mocks.metadata.clear()
  mocks.photos.clear()
  mocks.getBulkPhotoDrafts.mockReset().mockImplementation(async () => [...mocks.metadata.values()])
  mocks.getBulkPhotoDraftImages.mockReset().mockImplementation(async (id) => mocks.photos.get(id) || [])
  mocks.saveBulkPhotoDraft.mockReset().mockImplementation(async (draft) => {
    const { images, ...metadata } = draft
    mocks.metadata.set(draft.id, metadata)
  })
  mocks.saveBulkPhotoDrafts.mockReset().mockImplementation(async (drafts) => {
    drafts.forEach((draft) => {
      const { images, ...metadata } = draft
      mocks.metadata.set(draft.id, { ...metadata, imageCount: images.length })
      mocks.photos.set(draft.id, images)
    })
  })
  mocks.saveBulkPhotoDraftWithImages.mockReset().mockImplementation(async (draft, images) => {
    mocks.metadata.set(draft.id, { ...draft, imageCount: images.length })
    mocks.photos.set(draft.id, images)
  })
})
afterEach(() => cleanup())

async function loadEmpty(user = userEvent.setup(), props = {}) {
  render(<BulkPhotoListing categories={categories} onClose={vi.fn()} {...props} />)
  await screen.findByTestId('empty-photo-drafts')
  return user
}

async function upload(user, files) {
  await user.upload(screen.getByTestId('input-batch-photos'), files)
  await waitFor(() => expect(screen.queryByTestId('status-upload-progress')).toBeNull())
  return screen.getByTestId('list-photo-drafts')
}

async function completeCard(user, draftId) {
  await user.type(screen.getByTestId(`input-name-${draftId}`), 'Woven market basket')
  await user.type(screen.getByTestId(`input-price-${draftId}`), '18.50')
  await user.type(screen.getByTestId(`input-description-${draftId}`), 'Handwoven locally')
  await user.selectOptions(screen.getByTestId(`select-category-${draftId}`), 'Home')
  await user.selectOptions(screen.getByTestId(`select-seller-${draftId}`), '9')
}

describe('Bulk photo listing drafts', () => {
  it('creates one local card for every accepted image and shows totals', async () => {
    const user = await loadEmpty()
    const list = await upload(user, [makeFile('basket.jpg'), makeFile('chair.jpg')])
    expect(within(list).getAllByTestId(/^card-photo-draft-/)).toHaveLength(2)
    expect(screen.getByTestId('total-uploaded-photos').textContent).toContain('2')
    expect(mocks.publishBulkPhotoProduct).not.toHaveBeenCalled()
  })

  it('processes a batch larger than 50 sequentially and reports progress', async () => {
    const user = await loadEmpty()
    const files = Array.from({ length: 53 }, (_, index) => makeFile(`photo-${index}.jpg`))
    await upload(user, files)
    expect(mocks.saveBulkPhotoDrafts.mock.calls.map(([chunk]) => chunk.length)).toEqual([50, 3])
    expect(mocks.saveBulkPhotoDraft.mock.calls).toHaveLength(0)
    expect([...mocks.metadata.values()].every((draft) => draft.imageCount === 1 && !('images' in draft))).toBe(true)
    expect(screen.getByTestId('text-draft-count').textContent).toContain('53')
    expect(screen.getByTestId('nav-draft-pages')).toBeTruthy()
    expect(within(screen.getByTestId('list-photo-drafts')).getAllByTestId(/^card-photo-draft-/)).toHaveLength(3)
  })

  it('publishes at most 50 products per batch and keeps the remainder selected', async () => {
    const saved = Array.from({ length: 52 }, (_, index) => ({
      id: `ready-${index}`,
      batchId: 'large-publish',
      imageCount: 1,
      fileNames: [`ready-${index}.jpg`],
      name: `Product ${index}`,
      description: 'Ready listing',
      price: '10',
      category: 'Home',
      sellerId: 9,
      publishedProductId: null,
      state: 'draft',
      lastError: '',
    }))
    saved.forEach((draft) => {
      mocks.metadata.set(draft.id, draft)
      mocks.photos.set(draft.id, [makeFile(draft.fileNames[0])])
    })
    mocks.getBulkPhotoDrafts.mockResolvedValue(saved)
    mocks.publishBulkPhotoProduct.mockImplementation(async ({ bulkImportKey, product }) => ({
      productId: Number(bulkImportKey.replace('ready-', '')) + 1000,
      sellerId: product.sellerId,
      name: product.name,
      replayed: false,
    }))
    const user = userEvent.setup()

    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-ready-0')
    await user.click(screen.getByTestId('button-select-ready'))
    expect(screen.getByTestId('button-publish-selected').textContent).toContain('Publish 50 selected')

    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(mocks.publishBulkPhotoProduct).toHaveBeenCalledTimes(50), { timeout: 10000 })
    expect(screen.getByTestId('total-published').textContent).toContain('50')
    expect(screen.getByTestId('status-bulk-message').textContent).toContain('2 remain selected for the next batch')
    expect(screen.getByTestId('button-publish-selected').textContent).toContain('Publish 2 selected')

    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(mocks.publishBulkPhotoProduct).toHaveBeenCalledTimes(52), { timeout: 10000 })
    expect(screen.getByTestId('total-published').textContent).toContain('52')
  })

  it('loads metadata for the full queue but photo blobs only for the visible page', async () => {
    const saved = Array.from({ length: 12 }, (_, index) => ({
      id: `saved-${index}`, batchId: 'old-batch', imageCount: 1,
      fileNames: [`saved-${index}.jpg`], name: '', description: '', price: '',
      category: '', sellerId: null, publishedProductId: null, state: 'draft', lastError: '',
    }))
    mocks.getBulkPhotoDrafts.mockResolvedValue(saved)
    const user = userEvent.setup()
    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-saved-0')
    await waitFor(() => expect(mocks.getBulkPhotoDraftImages).toHaveBeenCalledTimes(10))
    const loadedMetadata = await mocks.getBulkPhotoDrafts.mock.results[0].value
    expect(loadedMetadata.every((draft) => !('images' in draft))).toBe(true)
    expect(loadedMetadata[0]).toMatchObject({ id: 'saved-0', imageCount: 1 })
    expect(mocks.getBulkPhotoDraftImages.mock.calls.map(([id]) => id)).toEqual(saved.slice(0, 10).map(({ id }) => id))

    await user.click(screen.getByTestId('button-page-next'))
    await screen.findByTestId('card-photo-draft-saved-10')
    await waitFor(() => expect(mocks.getBulkPhotoDraftImages).toHaveBeenCalledTimes(12))
    expect(mocks.getBulkPhotoDraftImages.mock.calls.slice(10).map(([id]) => id)).toEqual(['saved-10', 'saved-11'])
  })

  it('keeps an earlier 50-photo chunk committed when a later chunk runs out of quota', async () => {
    const user = await loadEmpty()
    mocks.saveBulkPhotoDrafts
      .mockImplementationOnce(async (drafts) => {
        drafts.forEach((draft) => {
          const { images, ...metadata } = draft
          mocks.metadata.set(draft.id, { ...metadata, imageCount: images.length })
          mocks.photos.set(draft.id, images)
        })
      })
      .mockRejectedValueOnce(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }))
    const files = Array.from({ length: 53 }, (_, index) => makeFile(`quota-${index}.jpg`))
    await user.upload(screen.getByTestId('input-batch-photos'), files)
    await screen.findByTestId('status-bulk-error')
    expect(mocks.saveBulkPhotoDrafts.mock.calls.map(([chunk]) => chunk.length)).toEqual([50, 3])
    expect(screen.getByTestId('text-draft-count').textContent).toContain('50')
    expect(screen.getByTestId('total-uploaded-photos').textContent).toContain('50')
  })

  it('rejects unsupported and oversized photos with clear feedback', async () => {
    const user = await loadEmpty()
    const tooLarge = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getByTestId('input-batch-photos'), { target: { files: [makeFile('notes.txt', 'text/plain'), tooLarge] } })
    expect((await screen.findByTestId('status-bulk-error')).textContent).toContain('unsupported image type')
    expect(screen.getByTestId('status-bulk-error').textContent).toContain('larger than 2 MB')
    expect(screen.getByTestId('text-draft-count').textContent).toContain('0')
  })

  it('allows attaching additional photos up to three total', async () => {
    const user = await loadEmpty()
    await upload(user, [makeFile()])
    const id = screen.getByTestId(/^card-photo-draft-/).dataset.testid.replace('card-photo-draft-', '')
    const input = screen.getByTestId(`input-add-photo-${id}`)
    fireEvent.change(input, { target: { files: [makeFile('side.png', 'image/png'), makeFile('detail.webp', 'image/webp')] } })
    await waitFor(() => expect(screen.getByTestId(`text-photo-count-${id}`).textContent).toContain('3 of 3'))
    expect(mocks.saveBulkPhotoDraftWithImages).toHaveBeenLastCalledWith(expect.objectContaining({ imageCount: 3 }), expect.arrayContaining([expect.any(Blob)]))
    expect(screen.getByTestId(`input-add-photo-${id}`).disabled).toBe(true)
    await user.click(screen.getByTestId(`button-remove-photo-${id}-1`))
    await waitFor(() => expect(screen.getByTestId(`text-photo-count-${id}`).textContent).toContain('2 of 3'))
    expect(mocks.saveBulkPhotoDraftWithImages).toHaveBeenLastCalledWith(expect.objectContaining({ imageCount: 2 }), expect.any(Array))
  })

  it('restores drafts, assigns a seller beyond the first page, and publishes to that seller', async () => {
    const saved = {
      id: 'persisted-key', batchId: 'batch', imageCount: 1, fileNames: ['persist.jpg'],
      name: 'Blue stool', description: 'Handmade stool', price: '24', category: 'Home', sellerId: null,
      publishedProductId: null, state: 'draft', lastError: '',
    }
    mocks.getBulkPhotoDrafts.mockResolvedValue([saved])
    mocks.photos.set(saved.id, [makeFile('persist.jpg')])
    mocks.listAllBulkListingSellers.mockResolvedValue([seller, sellerBeyondFirstPage])
    mocks.publishBulkPhotoProduct.mockResolvedValue({
      productId: 67,
      sellerId: sellerBeyondFirstPage.id,
      name: saved.name,
      replayed: false,
    })
    const user = userEvent.setup()
    render(<BulkPhotoListing categories={categories} />)
    const sellerSelect = await screen.findByTestId('select-seller-persisted-key')
    expect(within(sellerSelect).getByRole('option', { name: 'Mutare Crafts' })).toBeTruthy()
    await user.selectOptions(sellerSelect, '67')
    await waitFor(() => expect(mocks.saveBulkPhotoDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'persisted-key', sellerId: 67 })))
    expect(screen.getByTestId('status-draft-persisted-key').textContent).toContain('Ready to Publish')
    expect(screen.getByTestId('total-complete').textContent).toContain('1')

    await user.click(screen.getByTestId('checkbox-select-draft-persisted-key'))
    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(screen.getByTestId('status-draft-persisted-key').textContent).toContain('Published'))
    expect(mocks.publishBulkPhotoProduct).toHaveBeenCalledWith(expect.objectContaining({
      product: expect.objectContaining({
        sellerId: sellerBeyondFirstPage.id,
        location: sellerBeyondFirstPage.location,
      }),
    }))
    expect(mocks.photos.get(saved.id)).toHaveLength(1)
  })

  it('derives incomplete, ready, and published statuses only from required listing fields', () => {
    const draft = { imageCount: 1, name: 'Table', description: 'Wooden table', price: '7.5', category: 'Home', sellerId: 9, publishedProductId: null }
    expect(getDraftStatus({ ...draft, sellerId: null }, categories)).toBe('Needs Information')
    expect(getDraftStatus(draft, categories)).toBe('Ready to Publish')
    expect(getDraftStatus({ ...draft, publishedProductId: 22 }, categories)).toBe('Published')
  })

  it('publishes only complete selected cards and keeps success while failures retain their key and retry', async () => {
    const user = await loadEmpty()
    await upload(user, [makeFile('ok.jpg'), makeFile('retry.jpg')])
    const ids = screen.getAllByTestId(/^card-photo-draft-/).map((card) => card.dataset.testid.replace('card-photo-draft-', ''))
    await completeCard(user, ids[0])
    await completeCard(user, ids[1])
    await user.click(screen.getByTestId(`checkbox-select-draft-${ids[0]}`))
    await user.click(screen.getByTestId(`checkbox-select-draft-${ids[1]}`))
    mocks.publishBulkPhotoProduct
      .mockResolvedValueOnce({ productId: 51, sellerId: 9, name: 'Woven market basket', replayed: false })
      .mockRejectedValueOnce(new Error('Temporary failure'))
    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(screen.getByTestId(`status-draft-${ids[0]}`).textContent).toContain('Published'))
    await waitFor(() => expect(screen.getByTestId('status-bulk-message').textContent).toContain('need retry'))
    expect(screen.getByTestId(`status-publish-error-${ids[1]}`).textContent).toContain('Temporary failure')
    expect(mocks.publishBulkPhotoProduct.mock.calls.map(([payload]) => payload.bulkImportKey)).toEqual(ids)
    expect(mocks.publishBulkPhotoProduct.mock.calls[0][0].product).toMatchObject({ sellerId: 9, location: 'Harare', category: 'Home' })

    mocks.publishBulkPhotoProduct.mockResolvedValueOnce({ productId: 52, sellerId: 9, name: 'Woven market basket', replayed: true })
    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(screen.getByTestId(`status-draft-${ids[1]}`).textContent).toContain('Published'))
    expect(mocks.publishBulkPhotoProduct.mock.calls[2][0].bulkImportKey).toBe(ids[1])
    expect(mocks.publishBulkPhotoProduct.mock.calls[2][0].bulkImportKey).not.toBe(ids[0])
  })

  it('skips incomplete selected cards, and independent publish failures do not stop later rows', async () => {
    const user = await loadEmpty()
    await upload(user, [makeFile('a.jpg'), makeFile('b.jpg'), makeFile('c.jpg')])
    const ids = screen.getAllByTestId(/^card-photo-draft-/).map((card) => card.dataset.testid.replace('card-photo-draft-', ''))
    await completeCard(user, ids[0])
    await completeCard(user, ids[1])
    await user.click(screen.getByTestId(`checkbox-select-draft-${ids[0]}`))
    await user.click(screen.getByTestId(`checkbox-select-draft-${ids[1]}`))
    expect(screen.getByTestId(`checkbox-select-draft-${ids[2]}`).disabled).toBe(true)
    mocks.publishBulkPhotoProduct.mockRejectedValueOnce(new Error('First failed'))
    mocks.publishBulkPhotoProduct.mockResolvedValueOnce({ productId: 91, sellerId: 9, name: 'Woven market basket', replayed: false })
    await user.click(screen.getByTestId('button-publish-selected'))
    await waitFor(() => expect(mocks.publishBulkPhotoProduct).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId(`status-publish-error-${ids[0]}`).textContent).toContain('First failed')
    expect(screen.getByTestId(`status-draft-${ids[1]}`).textContent).toContain('Published')
    expect(mocks.publishBulkPhotoProduct.mock.calls[1][0].bulkImportKey).toBe(ids[1])
  })

  it('clears only confirmed published cards, preserves draft photos and count, and accepts the next batch', async () => {
    const published = {
      id: 'published-card', batchId: 'old', imageCount: 1, fileNames: ['published.jpg'],
      name: 'Wooden bowl', description: 'Turned locally', price: '12', category: 'Home', sellerId: 9,
      publishedProductId: 401, state: 'published', lastError: '', createdAt: '2026-01-01',
    }
    const failed = {
      id: 'failed-card', batchId: 'old', imageCount: 1, fileNames: ['retry.jpg'],
      name: 'Market basket', description: 'Handwoven', price: '18', category: 'Home', sellerId: 9,
      publishedProductId: null, state: 'draft', lastError: 'Temporary failure', createdAt: '2026-01-02',
    }
    const incomplete = {
      id: 'incomplete-card', batchId: 'old', imageCount: 1, fileNames: ['incomplete.jpg'],
      name: '', description: '', price: '', category: '', sellerId: null,
      publishedProductId: null, state: 'draft', lastError: '', createdAt: '2026-01-03',
    }
    const localPhotos = [makeFile('published.jpg')]
    mocks.metadata.set(published.id, published)
    mocks.metadata.set(failed.id, failed)
    mocks.metadata.set(incomplete.id, incomplete)
    mocks.photos.set(published.id, localPhotos)
    mocks.photos.set(failed.id, [makeFile('retry.jpg')])
    mocks.photos.set(incomplete.id, [makeFile('incomplete.jpg')])
    mocks.getBulkPhotoDrafts.mockResolvedValue([published, failed, incomplete])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()

    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-published-card')
    expect(screen.getByTestId('total-published').textContent).toContain('1')
    await user.click(screen.getByTestId('button-clear-published'))

    expect(confirm).toHaveBeenCalledWith(
      'Clear 1 successfully published product from this workspace? Your products will remain live on Sekayi.',
    )
    await waitFor(() => expect(screen.queryByTestId('card-photo-draft-published-card')).toBeNull())
    expect(screen.getByTestId('card-photo-draft-failed-card')).toBeTruthy()
    expect(screen.getByTestId('card-photo-draft-incomplete-card')).toBeTruthy()
    expect(mocks.markBulkPhotoDraftsCleared).toHaveBeenCalledWith(
      ['published-card'],
      expect.any(String),
    )
    expect(mocks.metadata.get('published-card')).toMatchObject({
      publishedProductId: 401,
      clearedAt: expect.any(String),
    })
    expect(mocks.photos.get('published-card')).toBe(localPhotos)
    expect(screen.getByTestId('total-published').textContent).toContain('1')
    expect(screen.getByTestId('total-published').textContent).toContain('1 cleared')
    expect(screen.getByTestId('button-clear-published').disabled).toBe(true)

    await upload(user, [makeFile('next-batch.jpg')])
    expect(screen.getByTestId('text-draft-count').textContent).toContain('3')
    expect(screen.getByTestId('card-photo-draft-failed-card')).toBeTruthy()
    expect(screen.getByTestId('card-photo-draft-incomplete-card')).toBeTruthy()
    expect(screen.getByTestId('total-published').textContent).toContain('1')

    cleanup()
    mocks.getBulkPhotoDrafts.mockImplementation(async () => [...mocks.metadata.values()])
    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-failed-card')
    expect(screen.queryByTestId('card-photo-draft-published-card')).toBeNull()
    expect(screen.getByTestId('total-published').textContent).toContain('1')
    expect(screen.getByTestId('total-published').textContent).toContain('1 cleared')
    expect(mocks.photos.get('published-card')).toBe(localPhotos)
  })

  it('keeps published cards when the confirmation is declined', async () => {
    const saved = {
      id: 'keep-published', imageCount: 1, fileNames: ['live.jpg'],
      name: 'Clay pot', description: 'Fired locally', price: '10', category: 'Home', sellerId: 9,
      publishedProductId: 402, state: 'published', lastError: '',
    }
    mocks.metadata.set(saved.id, saved)
    mocks.getBulkPhotoDrafts.mockResolvedValue([saved])
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-keep-published')
    await user.click(screen.getByTestId('button-clear-published'))
    expect(screen.getByTestId('card-photo-draft-keep-published')).toBeTruthy()
    expect(mocks.markBulkPhotoDraftsCleared).not.toHaveBeenCalled()
  })

  it('keeps a published card when local storage cannot re-confirm its saved result', async () => {
    const saved = {
      id: 'uncertain-published', imageCount: 1, fileNames: ['uncertain.jpg'],
      name: 'Wooden tray', description: 'Made locally', price: '14', category: 'Home', sellerId: 9,
      publishedProductId: 403, state: 'published', lastError: '',
    }
    mocks.getBulkPhotoDrafts.mockResolvedValue([saved])
    mocks.markBulkPhotoDraftsCleared.mockResolvedValueOnce([])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<BulkPhotoListing categories={categories} />)
    await screen.findByTestId('card-photo-draft-uncertain-published')
    await user.click(screen.getByTestId('button-clear-published'))
    await screen.findByTestId('status-bulk-error')
    expect(screen.getByTestId('card-photo-draft-uncertain-published')).toBeTruthy()
    expect(screen.getByTestId('total-published').textContent).toContain('1')
  })
})
