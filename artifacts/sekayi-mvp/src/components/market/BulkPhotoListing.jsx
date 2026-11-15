import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, Check, CheckCheck, ChevronLeft, ChevronRight, ImagePlus,
  LoaderCircle, LockKeyhole, Plus, Upload, X,
} from 'lucide-react'
import { marketplaceApi } from '../../api.js'
import {
  getBulkPhotoDraftImages, getBulkPhotoDrafts, isStorageQuotaError, markBulkPhotoDraftsCleared,
  saveBulkPhotoDraft, saveBulkPhotoDrafts, saveBulkPhotoDraftWithImages,
} from '../../bulkPhotoDrafts.js'
import Modal from './Modal.jsx'
import './BulkPhotoListing.css'

const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_PHOTOS_PER_DRAFT = 3
const CHUNK_SIZE = 50
const MAX_PUBLISH_BATCH_SIZE = 50
const PAGE_SIZE = 10
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']
const createId = () => crypto.randomUUID()
const readableError = (error) => error?.message || 'Something went wrong. Try again.'

async function hasImageSignature(file) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const text = (start, end) => String.fromCharCode(...bytes.slice(start, end))
  if (file.type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (file.type === 'image/png') return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value)
  if (file.type === 'image/gif') return /^GIF8[79]a$/.test(text(0, 6))
  if (file.type === 'image/bmp') return text(0, 2) === 'BM'
  if (file.type === 'image/webp') return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP'
  if (file.type === 'image/avif') return text(4, 8) === 'ftyp' && ['avif', 'avis'].includes(text(8, 12))
  return false
}

export function getDraftStatus(draft, categories = []) {
  if (draft.publishedProductId != null) return 'Published'
  const price = Number(draft.price)
  const ready = Boolean(
    Number(draft.imageCount) > 0 &&
    String(draft.name || '').trim() &&
    String(draft.description || '').trim() &&
    draft.price !== '' && Number.isFinite(price) && price > 0 && price <= 99_999_999.99 &&
    draft.category && categories.includes(draft.category) &&
    Number.isSafeInteger(Number(draft.sellerId)) && Number(draft.sellerId) > 0,
  )
  return ready ? 'Ready to Publish' : 'Needs Information'
}

function imageDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read a photo for publishing.'))
    reader.readAsDataURL(blob)
  })
}

function PhotoPreview({ blob, alt, testId }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return undefined
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url ? <img src={url} alt={alt} data-testid={testId} /> : <div className="bp-skeleton" data-testid={testId} aria-label="Loading photo" />
}

export default function BulkPhotoListing({ initialSellerId = null, initialSellers = null, categories = [], onClose, onProductsPublished }) {
  const [drafts, setDrafts] = useState([])
  const [clearedPublishedCount, setClearedPublishedCount] = useState(0)
  const [selected, setSelected] = useState(() => new Set())
  const [sellers, setSellers] = useState(() => Array.isArray(initialSellers) ? initialSellers : [])
  const [loading, setLoading] = useState(true)
  const [sellerError, setSellerError] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(null)
  const [visibleImages, setVisibleImages] = useState({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const liveDrafts = useRef(drafts)
  liveDrafts.current = drafts
  const pages = Math.max(1, Math.ceil(drafts.length / PAGE_SIZE))
  const visibleDrafts = useMemo(() => drafts.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), [drafts, page])
  const visibleDraftKeys = useMemo(() => visibleDrafts.map((draft) => draft.id).join('|'), [visibleDrafts])
  const statuses = useMemo(() => drafts.map((draft) => getDraftStatus(draft, categories)), [drafts, categories])
  const clearablePublished = drafts.filter((draft) =>
    getDraftStatus(draft, categories) === 'Published' && draft.publishedProductId != null,
  )
  const readySelected = drafts.filter((draft) => selected.has(draft.id) && getDraftStatus(draft, categories) === 'Ready to Publish')
  const totals = useMemo(() => ({
    photos: drafts.reduce((sum, draft) => sum + (Number(draft.imageCount) || 0), 0),
    complete: statuses.filter((status) => status === 'Ready to Publish').length,
    incomplete: statuses.filter((status) => status === 'Needs Information').length,
    published: statuses.filter((status) => status === 'Published').length + clearedPublishedCount,
  }), [drafts, statuses, clearedPublishedCount])

  const loadSellers = useCallback(() => {
    setSellerError('')
    marketplaceApi.listAllBulkListingSellers().then(setSellers).catch((cause) => setSellerError(readableError(cause)))
  }, [])

  useEffect(() => {
    let active = true
    getBulkPhotoDrafts()
      .then((saved) => {
        if (!active) return
        const cleared = saved.filter((draft) => draft.clearedAt && draft.publishedProductId != null)
        const sorted = saved
          .filter((draft) => !draft.clearedAt || draft.publishedProductId == null)
          .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
        liveDrafts.current = sorted
        setClearedPublishedCount(cleared.length)
        setDrafts(sorted)
        setLoading(false)
      })
      .catch((cause) => {
        if (!active) return
        setError(`Could not restore this device's drafts. ${readableError(cause)}`)
        setLoading(false)
      })
    if (Array.isArray(initialSellers)) {
      setSellers(initialSellers)
    } else {
      marketplaceApi.listAllBulkListingSellers()
        .then((availableSellers) => { if (active) setSellers(availableSellers) })
        .catch((cause) => { if (active) setSellerError(readableError(cause)) })
    }
    return () => { active = false }
  }, [initialSellers])

  useLayoutEffect(() => {
    if (loading) return undefined
    let active = true
    const ids = visibleDraftKeys ? visibleDraftKeys.split('|') : []
    setVisibleImages({})
    Promise.all(ids.map(async (id) => [id, await getBulkPhotoDraftImages(id)]))
      .then((entries) => {
        if (active) setVisibleImages(Object.fromEntries(entries))
      })
      .catch((cause) => {
        if (active) setError(`Could not load photos for this page. ${readableError(cause)}`)
      })
    return () => { active = false }
  }, [loading, visibleDraftKeys])

  async function persist(next) {
    try {
      await saveBulkPhotoDraft(next)
      return true
    } catch (cause) {
      setError(isStorageQuotaError(cause)
        ? 'This device is low on storage. Remove some drafts or photos before adding more.'
        : `Draft could not be saved on this device. ${readableError(cause)}`)
      return false
    }
  }

  async function addFiles(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setError('')
    const accepted = []
    const rejected = []
    for (const file of files) {
      if (!ALLOWED_TYPES.includes(file.type)) rejected.push(`${file.name}: unsupported image type.`)
      else if (file.size > MAX_IMAGE_BYTES) rejected.push(`${file.name}: larger than 2 MB.`)
      else accepted.push(file)
    }
    if (rejected.length) setError(rejected.slice(0, 5).join(' ') + (rejected.length > 5 ? ` ${rejected.length - 5} more files were rejected.` : ''))
    if (!accepted.length) return

    files.length = 0
    const totalAccepted = accepted.length
    const batchId = createId()
    let processed = 0
    let savedCount = 0
    setBusy(true)
    setUploadProgress({ total: totalAccepted, processed: 0 })
    try {
      while (accepted.length) {
        const chunkFiles = accepted.splice(0, CHUNK_SIZE)
        const chunkDrafts = []
        for (const file of chunkFiles) {
          if (!await hasImageSignature(file)) {
            rejected.push(`${file.name}: file contents do not match the selected image format.`)
            continue
          }
          chunkDrafts.push({
            id: createId(), batchId, imageCount: 1,
            fileNames: [file.name], name: '', description: '', price: '',
            category: '', sellerId: initialSellerId ?? null, publishedProductId: null,
            state: 'draft', lastError: '', createdAt: new Date().toISOString(),
            images: [file.slice(0, file.size, file.type)],
          })
        }
        try {
          if (chunkDrafts.length) await saveBulkPhotoDrafts(chunkDrafts)
        } catch (cause) {
          if (isStorageQuotaError(cause)) throw new Error('Storage quota reached. Earlier 50-photo chunks were saved; this chunk and remaining photos were not added.')
          throw cause
        }
        const metadata = chunkDrafts.map(({ images, ...draft }) => draft)
        if (metadata.length) {
          liveDrafts.current = [...liveDrafts.current, ...metadata]
          setDrafts((current) => [...current, ...metadata])
          savedCount += metadata.length
        }
        processed += chunkFiles.length
        setUploadProgress({ total: totalAccepted, processed })
      }
      if (rejected.length) setError(rejected.slice(0, 5).join(' ') + (rejected.length > 5 ? ` ${rejected.length - 5} more files were rejected.` : ''))
      if (savedCount) {
        setPage(Math.max(0, Math.ceil((liveDrafts.current.length) / PAGE_SIZE) - 1))
        setMessage(`${savedCount} photo${savedCount === 1 ? '' : 's'} saved as resumable drafts on this device.`)
      }
    } catch (cause) {
      setError(readableError(cause))
    } finally {
      setBusy(false)
      setUploadProgress(null)
    }
  }

  async function updateDraft(draft, changes) {
    const next = { ...draft, ...changes, lastError: changes.lastError ?? '' }
    liveDrafts.current = liveDrafts.current.map((item) => item.id === next.id ? next : item)
    setDrafts((current) => current.map((item) => item.id === draft.id ? next : item))
    await persist(next)
  }

  async function attachPhotos(draft, event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    const remaining = MAX_PHOTOS_PER_DRAFT - (Number(draft.imageCount) || 0)
    const accepted = []
    const rejected = []
    for (const file of files) {
      if (!ALLOWED_TYPES.includes(file.type)) rejected.push(`${file.name}: unsupported image type.`)
      else if (file.size > MAX_IMAGE_BYTES) rejected.push(`${file.name}: larger than 2 MB.`)
      else if (accepted.length >= remaining) rejected.push(`${file.name}: a listing can have at most three photos.`)
      else accepted.push(file)
    }
    const validFiles = []
    for (const file of accepted) {
      if (await hasImageSignature(file)) validFiles.push(file)
      else rejected.push(`${file.name}: file contents do not match the selected image format.`)
    }
    if (rejected.length) setError(rejected.join(' '))
    if (validFiles.length) {
      try {
        const existing = await getBulkPhotoDraftImages(draft.id)
        const images = [...existing, ...validFiles.map((file) => file.slice(0, file.size, file.type))]
        const next = { ...draft, imageCount: images.length, fileNames: [...draft.fileNames, ...validFiles.map((file) => file.name)], lastError: '' }
        await saveBulkPhotoDraftWithImages(next, images)
        liveDrafts.current = liveDrafts.current.map((item) => item.id === next.id ? next : item)
        setDrafts((current) => current.map((item) => item.id === next.id ? next : item))
        setVisibleImages((current) => ({ ...current, [next.id]: images }))
      } catch (cause) {
        setError(isStorageQuotaError(cause) ? 'This device is low on storage. Remove some drafts or photos before adding more.' : readableError(cause))
      }
    }
  }

  async function removePhoto(draft, index) {
    if (statusFor(draft) === 'Published') return
    try {
      const images = await getBulkPhotoDraftImages(draft.id)
      images.splice(index, 1)
      const next = {
        ...draft,
        imageCount: images.length,
        fileNames: draft.fileNames.filter((_, photoIndex) => photoIndex !== index),
        lastError: '',
      }
      await saveBulkPhotoDraftWithImages(next, images)
      liveDrafts.current = liveDrafts.current.map((item) => item.id === next.id ? next : item)
      setDrafts((current) => current.map((item) => item.id === next.id ? next : item))
      setVisibleImages((current) => ({ ...current, [next.id]: images }))
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  function statusFor(draft) {
    return getDraftStatus(draft, categories)
  }

  async function publishSelected() {
    if (!readySelected.length || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    const successful = []
    const batch = readySelected.slice(0, MAX_PUBLISH_BATCH_SIZE)
    for (const original of batch) {
      const current = liveDrafts.current.find((draft) => draft.id === original.id) || original
      try {
        const seller = sellers.find((entry) => Number(entry.id) === Number(current.sellerId))
        if (!seller) throw new Error('Choose an available seller before publishing.')
        const blobs = await getBulkPhotoDraftImages(current.id)
        const images = await Promise.all(blobs.map(imageDataUrl))
        const result = await marketplaceApi.publishBulkPhotoProduct({
          bulkImportKey: current.id,
          product: {
            sellerId: Number(current.sellerId),
            name: current.name.trim(),
            details: seller.location,
            price: Number(current.price),
            category: current.category,
            description: current.description.trim(),
            location: seller.location,
            images,
          },
        })
        const published = { ...current, publishedProductId: result.productId, state: 'published', lastError: '' }
        await saveBulkPhotoDraft(published)
        liveDrafts.current = liveDrafts.current.map((item) => item.id === published.id ? published : item)
        setDrafts((items) => items.map((item) => item.id === published.id ? published : item))
        setSelected((items) => { const next = new Set(items); next.delete(published.id); return next })
        successful.push(result)
      } catch (cause) {
        const failed = { ...current, state: 'draft', lastError: readableError(cause) }
        try { await saveBulkPhotoDraft(failed) } catch (storageCause) {
          setError(isStorageQuotaError(storageCause) ? 'Publish failed and this device could not save the error because storage is full.' : readableError(storageCause))
        }
        liveDrafts.current = liveDrafts.current.map((item) => item.id === failed.id ? failed : item)
        setDrafts((items) => items.map((item) => item.id === failed.id ? failed : item))
      }
    }
    if (successful.length) onProductsPublished?.(successful)
    const failedCount = batch.length - successful.length
    const remainingCount = readySelected.length - batch.length
    setMessage(
      `${successful.length} published${failedCount ? ` · ${failedCount} need retry` : ''}${remainingCount ? ` · ${remainingCount} remain selected for the next batch` : ''}.`,
    )
    setBusy(false)
  }

  async function clearPublished() {
    const candidates = liveDrafts.current.filter((draft) =>
      getDraftStatus(draft, categories) === 'Published' &&
      draft.publishedProductId != null &&
      !draft.clearedAt,
    )
    if (!candidates.length || busy) return

    const confirmed = window.confirm(
      `Clear ${candidates.length} successfully published ${candidates.length === 1 ? 'product' : 'products'} from this workspace? Your products will remain live on Sekayi.`,
    )
    if (!confirmed) return

    setBusy(true)
    setError('')
    setMessage('')
    try {
      const clearedIds = await markBulkPhotoDraftsCleared(
        candidates.map((draft) => draft.id),
        new Date().toISOString(),
      )
      if (!Array.isArray(clearedIds)) throw new Error('The local workspace could not verify which published cards were cleared.')

      const cleared = new Set(clearedIds)
      const removed = candidates.filter((draft) => cleared.has(draft.id))
      const remaining = liveDrafts.current.filter((draft) => !cleared.has(draft.id))
      liveDrafts.current = remaining
      setDrafts(remaining)
      setSelected((current) => new Set([...current].filter((id) => !cleared.has(id))))
      setVisibleImages((current) => {
        const next = { ...current }
        cleared.forEach((id) => { delete next[id] })
        return next
      })
      setClearedPublishedCount((count) => count + removed.length)
      setPage((current) => Math.min(current, Math.max(0, Math.ceil(remaining.length / PAGE_SIZE) - 1)))
      setMessage(
        `${removed.length} successfully published ${removed.length === 1 ? 'product' : 'products'} cleared from this workspace. Your products remain live on Sekayi.`,
      )
      if (removed.length < candidates.length) {
        setError('Some cards could not be confirmed in local storage and were kept in the workspace.')
      }
    } catch (cause) {
      setError(`Could not clear published cards; nothing else was removed. ${readableError(cause)}`)
    } finally {
      setBusy(false)
    }
  }

  function toggleSelected(id) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function selectReady() {
    setSelected(new Set(drafts.filter((draft) => getDraftStatus(draft, categories) === 'Ready to Publish').map((draft) => draft.id)))
  }

  return (
    <Modal title="Bulk photo listing" onClose={() => { if (!busy) onClose?.() }} wide>
      <div className="bulk-photo" data-testid="bulk-photo-listing">
        <aside className="bp-security" role="note" data-testid="warning-preview-security">
          Administrator-only publishing. Your drafts and photos stay in this browser on this device.
        </aside>
        <header className="bp-intro" data-testid="bulk-photo-intro">
          <div><span className="bp-kicker">SEKAYI · PREVIEW WORKFLOW</span><h2>From camera roll to listings.</h2><p>One first photo, one draft. Fill gaps at your pace; publish only when each row is ready.</p></div>
          <span className="bp-local-note" data-testid="text-local-storage-note"><LockKeyhole size={14} /> Drafts auto-save in this browser on this device; they do not automatically transfer to another device.</span>
        </header>

        <section className="bp-upload" data-testid="section-photo-upload">
          <div className="bp-upload-copy"><span className="bp-upload-mark"><ImagePlus size={19} /></span><div><h3>Add a phone-gallery batch</h3><p>JPEG, PNG, WebP, GIF, AVIF or BMP · 2 MB max each · any batch size</p></div></div>
          <input ref={inputRef} className="bp-file" type="file" accept={ALLOWED_TYPES.join(',')} multiple onChange={addFiles} data-testid="input-batch-photos" />
          <button type="button" className="bp-button primary" onClick={() => inputRef.current?.click()} disabled={busy} data-testid="button-choose-batch"><Upload size={16} /> Choose photos</button>
        </section>
        {uploadProgress && <div className="bp-progress" role="status" data-testid="status-upload-progress"><div>Saving batch · {uploadProgress.processed} of {uploadProgress.total} photos</div><div className="bp-progress-line"><span style={{ width: `${uploadProgress.total ? uploadProgress.processed / uploadProgress.total * 100 : 0}%` }} /></div></div>}
        {error && <p className="bp-alert" role="alert" data-testid="status-bulk-error"><AlertTriangle size={14} /> {error}</p>}
        {message && <p className="bp-alert" role="status" data-testid="status-bulk-message">{message}</p>}

        <section className="bp-stats" aria-label="Draft totals" data-testid="section-draft-totals">
          <div className="bp-stat" data-testid="total-uploaded-photos"><strong>{totals.photos}</strong><span>Uploaded photos</span></div>
          <div className="bp-stat" data-testid="total-complete"><strong>{totals.complete}</strong><span>Ready to publish</span></div>
          <div className="bp-stat" data-testid="total-incomplete"><strong>{totals.incomplete}</strong><span>Needs information</span></div>
          <div className="bp-stat" data-testid="total-published"><strong>{totals.published}</strong><span>Published{clearedPublishedCount ? ` · ${clearedPublishedCount} cleared` : ''}</span></div>
        </section>

        <section aria-labelledby="bp-review-title" data-testid="section-draft-review">
          <div className="bp-review-head"><h3 id="bp-review-title" data-testid="text-review-heading">Review drafts <span data-testid="text-draft-count">{drafts.length}</span></h3><div className="bp-selection-tools"><span>{readySelected.length} ready selected</span><button type="button" className="bp-button quiet" onClick={selectReady} disabled={!totals.complete || busy} data-testid="button-select-ready"><CheckCheck size={14} /> Select ready</button><button type="button" className="bp-button quiet" onClick={clearPublished} disabled={!clearablePublished.length || busy} data-testid="button-clear-published">Clear Published</button></div></div>
          {loading ? <div className="bp-loading" data-testid="status-drafts-loading"><div className="bp-skeleton" /><div className="bp-skeleton" /></div> :
             drafts.length === 0 && !sellerError ? <div className="bp-empty" data-testid="empty-photo-drafts"><ImagePlus size={23} /><strong>Your review queue starts here</strong><p>Choose a batch above. Every accepted image becomes its own local draft, ready to resume whenever you return.</p></div> :
             drafts.length === 0 && sellerError ? <div className="bp-empty" data-testid="status-seller-error"><AlertTriangle size={21} /><strong>Seller list unavailable</strong><p>{sellerError}</p><button type="button" className="bp-button" onClick={loadSellers} data-testid="button-retry-sellers">Retry seller list</button></div> :
               <>
                 {sellerError && <p className="bp-alert" role="alert" data-testid="status-seller-error"><AlertTriangle size={14} /> Seller list unavailable: {sellerError} <button type="button" className="bp-button quiet" onClick={loadSellers} data-testid="button-retry-sellers">Retry</button></p>}
                 <div className="bp-list" data-testid="list-photo-drafts">
                {visibleDrafts.map((draft, visibleIndex) => {
                  const status = getDraftStatus(draft, categories)
                  const absoluteIndex = page * PAGE_SIZE + visibleIndex + 1
                  const cardImages = visibleImages[draft.id] || []
                  return <article className={`bp-card${status === 'Published' ? ' published' : ''}`} key={draft.id} data-testid={`card-photo-draft-${draft.id}`}>
                    <div className="bp-card-photo">{draft.imageCount > 0 ? <div className="bp-primary-photo"><PhotoPreview blob={cardImages[0]} alt={draft.fileNames?.[0] || 'Listing photo'} testId={`image-primary-${draft.id}`} />{status !== 'Published' && <button type="button" className="bp-remove-photo" aria-label="Remove primary photo" onClick={() => removePhoto(draft, 0)} data-testid={`button-remove-photo-${draft.id}-0`}><X size={13} /></button>}</div> : <div className="bp-no-photo" data-testid={`empty-photo-${draft.id}`}><ImagePlus size={18} /><span>No photo attached</span></div>}<span className="bp-photo-index">Photo {absoluteIndex}</span>{cardImages.length > 1 && <div className="bp-thumb-strip">{cardImages.slice(1).map((blob, index) => <div className="bp-extra-photo" key={`${draft.id}-${index}`}><PhotoPreview blob={blob} alt={draft.fileNames?.[index + 1] || `Additional photo ${index + 2}`} testId={`image-extra-${draft.id}-${index}`} />{status !== 'Published' && <button type="button" className="bp-remove-extra" aria-label={`Remove photo ${index + 2}`} onClick={() => removePhoto(draft, index + 1)} data-testid={`button-remove-photo-${draft.id}-${index + 1}`}><X size={11} /></button>}</div>)}</div>}</div>
                    <div className="bp-card-content">
                      <div className="bp-card-head">
                        <input className="bp-select" type="checkbox" checked={selected.has(draft.id)} disabled={status !== 'Ready to Publish' || busy} onChange={() => toggleSelected(draft.id)} aria-label={`Select ${draft.name || draft.fileNames?.[0]}`} data-testid={`checkbox-select-draft-${draft.id}`} />
                        <span className="bp-card-number" data-testid={`text-draft-number-${draft.id}`}>Draft {absoluteIndex}</span>
                        <span className={`bp-status ${status === 'Ready to Publish' ? 'ready' : status === 'Published' ? 'published' : ''}`} data-testid={`status-draft-${draft.id}`}>{status}</span>
                      </div>
                      <div className="bp-fields">
                        <label className="bp-field">Name<input value={draft.name} maxLength={160} disabled={status === 'Published' || busy} onChange={(event) => updateDraft(draft, { name: event.target.value })} data-testid={`input-name-${draft.id}`} /></label>
                        <label className="bp-field">Price<input type="number" min="0.01" max="99999999.99" step="0.01" inputMode="decimal" value={draft.price} disabled={status === 'Published' || busy} onChange={(event) => updateDraft(draft, { price: event.target.value })} data-testid={`input-price-${draft.id}`} /></label>
                        <label className="bp-field bp-category">Category<select value={draft.category} disabled={status === 'Published' || busy} onChange={(event) => updateDraft(draft, { category: event.target.value })} data-testid={`select-category-${draft.id}`}><option value="">Choose category</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
                        <label className="bp-field">Seller<select value={draft.sellerId ?? ''} disabled={status === 'Published' || busy} onChange={(event) => updateDraft(draft, { sellerId: event.target.value ? Number(event.target.value) : null })} data-testid={`select-seller-${draft.id}`}><option value="">Choose seller</option>{sellers.map((seller) => <option key={seller.id} value={seller.id}>{seller.name}</option>)}</select></label>
                        <label className="bp-field bp-description">Description<textarea rows="2" maxLength={2000} value={draft.description} disabled={status === 'Published' || busy} onChange={(event) => updateDraft(draft, { description: event.target.value })} data-testid={`input-description-${draft.id}`} /></label>
                      </div>
                      <div className="bp-card-actions"><span data-testid={`text-photo-count-${draft.id}`}>{draft.imageCount} of 3 photos</span><div><label className="bp-button quiet" data-testid={`button-add-photo-label-${draft.id}`}><Plus size={13} /> Add photo<input className="bp-file" type="file" accept={ALLOWED_TYPES.join(',')} multiple disabled={status === 'Published' || busy || draft.imageCount >= 3} onChange={(event) => attachPhotos(draft, event)} data-testid={`input-add-photo-${draft.id}`} /></label></div></div>
                      {draft.lastError && <p className="bp-card-error" role="alert" data-testid={`status-publish-error-${draft.id}`}>{draft.lastError}</p>}
                      {status === 'Published' && <p className="bp-card-error" data-testid={`text-published-id-${draft.id}`}>Published listing {draft.publishedProductId}</p>}
                    </div>
                  </article>
                })}
                 </div>
               </>}
          {!loading && drafts.length > PAGE_SIZE && <nav className="bp-pager" aria-label="Draft pages" data-testid="nav-draft-pages"><button type="button" className="bp-button quiet" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))} data-testid="button-page-previous"><ChevronLeft size={15} /> Previous</button><span data-testid="text-page-count">Page {page + 1} of {pages} · showing {visibleDrafts.length} of {drafts.length}</span><button type="button" className="bp-button quiet" disabled={page >= pages - 1} onClick={() => setPage((current) => Math.min(pages - 1, current + 1))} data-testid="button-page-next">Next <ChevronRight size={15} /></button></nav>}
        </section>

        <footer className="bp-confirm" data-testid="section-publish-confirm">
          <p>Only selected, complete listings publish. Up to 50 are processed per batch; each retry keeps its original key.</p>
          <button type="button" className="bp-button primary" onClick={publishSelected} disabled={busy || readySelected.length === 0 || Boolean(sellerError)} data-testid="button-publish-selected">
            {busy ? <><LoaderCircle size={15} /> Publishing…</> : <><Check size={15} /> Publish {Math.min(readySelected.length, MAX_PUBLISH_BATCH_SIZE)} selected</>}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
