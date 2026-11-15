import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ImagePlus,
  Link2,
  LoaderCircle,
  MessageCircle,
  PackagePlus,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { marketplaceApi } from '../../api.js'
import {
  findPotentialDuplicate,
  MAX_QUICK_IMPORT_IMAGE_BYTES,
  MAX_QUICK_IMPORT_IMAGES,
  MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM,
  parsePastedProducts,
  PRODUCT_IMAGE_MIME_TYPES,
} from '../../quickImport.js'
import Modal from './Modal.jsx'
import './QuickImport.css'

const makeId = (prefix, index) => `${prefix}-${Date.now().toString(36)}-${index}`
const errorMessage = (error) => error?.message || 'Something went wrong. Please try again.'

function normalizeCandidate(raw, id) {
  const imageUrls = Array.isArray(raw.imageUrls) ? raw.imageUrls.filter(Boolean).slice(0, 3) : []
  return {
    id,
    name: String(raw.name || ''),
    description: String(raw.description || ''),
    price: raw.price == null ? '' : String(raw.price),
    currency: String(raw.currency || '').toUpperCase(),
    category: String(raw.category || ''),
    imageUrls,
    sourceUrl: String(raw.sourceUrl || ''),
    sourceId: raw.sourceId || null,
    uploadedImageIds: [],
    selected: true,
    importStatus: 'ready',
    importError: '',
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })
}

export default function QuickImport({ seller, existingProducts = [], categories = [], onClose, onImported }) {
  const [source, setSource] = useState('links')
  const [linkText, setLinkText] = useState('')
  const [pasteText, setPasteText] = useState('')
  const [candidates, setCandidates] = useState([])
  const [localImages, setLocalImages] = useState([])
  const [sourceError, setSourceError] = useState('')
  const [importError, setImportError] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [readingPhotos, setReadingPhotos] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [parseNotice, setParseNotice] = useState('')
  const imageInputRef = useRef(null)
  const nextId = useRef(0)

  const selectedCandidates = useMemo(
    () => candidates.filter((candidate) => candidate.selected && candidate.importStatus !== 'imported'),
    [candidates],
  )
  const eligibleCount = useMemo(
    () => selectedCandidates.filter((candidate) => getCandidateIssue(candidate, categories, localImages) === '').length,
    [selectedCandidates, categories, localImages],
  )

  function addCandidates(items, prefix, selectionLimit) {
    const normalized = items.map((item) => normalizeCandidate(item, makeId(prefix, ++nextId.current)))
    const currentProducts = Array.isArray(existingProducts) ? existingProducts : []
    let availableSlots = Math.max(0, selectionLimit ?? (MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM - selectedCandidates.length))
    const seen = [...currentProducts, ...candidates]
    let selectedCount = 0
    const marked = normalized.map((candidate) => {
      const duplicate = findPotentialDuplicate(candidate, seen)
      const result = duplicate
        ? { ...candidate, selected: false, duplicateName: duplicate.name || candidate.name }
        : { ...candidate, selected: availableSlots > 0 }
      if (result.selected) {
        availableSlots -= 1
        selectedCount += 1
      }
      seen.push(candidate)
      return result
    })
    setCandidates((current) => [...current, ...marked])
    return { added: marked.length, selectedCount }
  }

  async function previewLinks(event) {
    event.preventDefault()
    setSourceError('')
    const entries = linkText.split(/\n/).map((url) => url.trim()).filter(Boolean)
    if (!entries.length) {
      setSourceError('Add at least one product link.')
      return
    }
    if (entries.length > 5) {
      setSourceError('Use up to five links at a time.')
      return
    }
    const invalid = entries.find((url) => {
      try {
        return new URL(url).protocol !== 'https:'
      } catch {
        return true
      }
    })
    if (invalid) {
      setSourceError('Each link must be a complete HTTPS URL.')
      return
    }
    setPreviewBusy(true)
    let added = 0
    let selectionSlots = Math.max(0, MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM - selectedCandidates.length)
    const pendingCount = candidates.filter((candidate) => candidate.importStatus !== 'imported').length
    let candidateSlots = Math.max(0, MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM - pendingCount)
    let skippedCount = 0
    const errors = []
    try {
      for (const url of entries) {
        if (candidateSlots <= 0) {
          skippedCount += 1
          continue
        }
        try {
          const result = await marketplaceApi.previewCatalogueLink(url)
          if (!Array.isArray(result) || result.length === 0) {
            errors.push(`${url}: no products could be read from this page.`)
            continue
          }
          const batch = result.slice(0, candidateSlots)
          skippedCount += Math.max(0, result.length - batch.length)
          const addedResult = addCandidates(batch, 'link', selectionSlots)
          added += addedResult.added
          selectionSlots -= addedResult.selectedCount
          candidateSlots -= addedResult.added
        } catch (error) {
          errors.push(`${url}: ${errorMessage(error)} This page may be inaccessible or unsupported.`)
        }
      }
      setLinkText('')
      if (errors.length) setSourceError(errors.join(' '))
      else if (added) setParseNotice(`${added} ${added === 1 ? 'product is' : 'products are'} ready to review.${skippedCount ? ` ${skippedCount} additional products or links were left for the next batch.` : ''}`)
      else setSourceError('No products could be read from those pages. Check that the links point to supported product listings.')
    } finally {
      setPreviewBusy(false)
    }
  }

  function parsePaste(event) {
    event.preventDefault()
    setSourceError('')
    setParseNotice('')
    const parsed = parsePastedProducts(pasteText)
    if (!parsed.length) {
      setSourceError('No product names found. Try separate product blocks or use Product:, Price:, and Description: labels.')
      return
    }
    const added = addCandidates(parsed, 'paste').added
    setPasteText('')
    setParseNotice(`${added} ${added === 1 ? 'product was' : 'products were'} parsed locally. Select up to ${MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM} at a time; nothing is published until you confirm.`)
  }

  async function pickPhotos(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setSourceError('')
    const remaining = MAX_QUICK_IMPORT_IMAGES - localImages.length
    const accepted = []
    const issues = []
    files.forEach((file) => {
      if (!PRODUCT_IMAGE_MIME_TYPES.includes(file.type)) issues.push(`${file.name}: unsupported image type.`)
      else if (file.size > MAX_QUICK_IMPORT_IMAGE_BYTES) issues.push(`${file.name}: larger than 2 MB.`)
      else if (accepted.length >= remaining) issues.push(`${file.name}: the limit is ${MAX_QUICK_IMPORT_IMAGES} photos.`)
      else accepted.push(file)
    })
    if (issues.length) setSourceError(issues.join(' '))
    if (!accepted.length) return
    setReadingPhotos(true)
    try {
      const loaded = await Promise.all(accepted.map(async (file) => ({
        id: makeId('photo', ++nextId.current),
        name: file.name,
        dataUrl: await readAsDataUrl(file),
      })))
      setLocalImages((current) => [...current, ...loaded].slice(0, MAX_QUICK_IMPORT_IMAGES))
      setParseNotice(`${loaded.length} photo${loaded.length === 1 ? '' : 's'} stored on this device for review.`)
    } catch (error) {
      setSourceError(errorMessage(error))
    } finally {
      setReadingPhotos(false)
    }
  }

  function updateCandidate(id, changes) {
    setCandidates((current) => current.map((candidate) => candidate.id === id ? { ...candidate, ...changes } : candidate))
  }

  function toggleSelection(candidate) {
    if (candidate.importStatus === 'imported') return
    if (!candidate.selected && selectedCandidates.length >= MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM) {
      setSourceError(`Select up to ${MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM} products for one confirmation.`)
      return
    }
    setSourceError('')
    updateCandidate(candidate.id, { selected: !candidate.selected })
  }

  function toggleImage(candidate, imageId) {
    const assigned = candidate.uploadedImageIds || []
    if (assigned.includes(imageId)) {
      updateCandidate(candidate.id, { uploadedImageIds: assigned.filter((id) => id !== imageId) })
      return
    }
    if (candidate.imageUrls.length + assigned.length >= 3) {
      setSourceError('A product can have up to three pictures total, including catalogue pictures.')
      return
    }
    setSourceError('')
    updateCandidate(candidate.id, { uploadedImageIds: [...assigned, imageId] })
  }

  function removeCandidate(id) {
    setCandidates((current) => current.filter((candidate) => candidate.id !== id))
  }

  function removeLocalImage(id) {
    setLocalImages((current) => current.filter((image) => image.id !== id))
    setCandidates((current) => current.map((candidate) => ({
      ...candidate,
      uploadedImageIds: candidate.uploadedImageIds.filter((imageId) => imageId !== id),
    })))
  }

  async function confirmImport() {
    setImportError('')
    const selected = candidates.filter((candidate) => candidate.selected && candidate.importStatus !== 'imported')
    if (!selected.length) {
      setImportError('Select at least one product to import.')
      return
    }
    if (selected.length > MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM) {
      setImportError(`Select up to ${MAX_QUICK_IMPORT_PRODUCTS_PER_CONFIRM} products for one confirmation.`)
      return
    }
    const invalid = selected.find((candidate) => getCandidateIssue(candidate, categories, localImages))
    if (invalid) {
      setImportError(`${invalid.name || 'A selected product'} needs attention before it can be imported: ${getCandidateIssue(invalid, categories, localImages)}`)
      return
    }
    if (!seller?.id || !seller?.location) {
      setImportError('Seller details are missing. Close this dialog and check your seller profile.')
      return
    }

    setImportBusy(true)
    const successful = []
    let failedCount = 0
    for (const candidate of selected) {
      updateCandidate(candidate.id, { importStatus: 'saving', importError: '' })
      const uploaded = candidate.uploadedImageIds
        .map((id) => localImages.find((image) => image.id === id)?.dataUrl)
        .filter(Boolean)
      let sourceImages = []
      try {
        for (const url of candidate.imageUrls) {
          sourceImages.push(await marketplaceApi.importCatalogueImage(url))
        }
      } catch (error) {
        failedCount += 1
        updateCandidate(candidate.id, {
          importStatus: 'failed',
          importError: `${errorMessage(error)} Remove the source photo or attach a local photo, then retry.`,
        })
        continue
      }
      const images = [...sourceImages, ...uploaded].slice(0, 3)
      const body = {
        sellerId: seller.id,
        name: candidate.name.trim(),
        details: seller.location,
        price: Number(candidate.price),
        category: candidate.category,
        description: candidate.description.trim(),
        location: seller.location,
        images,
        ...(images[0] ? { image: images[0] } : {}),
      }
      try {
        const created = await marketplaceApi.createProduct(body)
        successful.push(created)
        updateCandidate(candidate.id, { importStatus: 'imported', selected: false, importError: '' })
      } catch (error) {
        failedCount += 1
        updateCandidate(candidate.id, { importStatus: 'failed', importError: errorMessage(error) })
      }
    }
    if (successful.length) onImported?.(successful)
    if (failedCount) setImportError(`${successful.length} imported. ${failedCount} could not be imported; successful products are saved and will not be sent again.`)
    else if (successful.length) setParseNotice(`${successful.length} product${successful.length === 1 ? '' : 's'} imported. Your listings are now live.`)
    setImportBusy(false)
  }

  return (
    <Modal title="Quick Import" onClose={() => { if (!importBusy) onClose?.() }} wide>
      <div className="quick-import" data-testid="quick-import-content">
        <aside className="qi-preview-warning" data-testid="warning-preview-security">
          Preview-only prototype. The current seller ID workflow is not server-authenticated, so this import flow is not safe for production accounts and is hidden from production builds.
        </aside>
        <header className="qi-intro" data-testid="text-import-intro">
          <span className="qi-kicker">SELLER TOOLS · QUICK IMPORT</span>
          <p>Bring your catalogue together, then choose exactly what goes live.</p>
        </header>

        <div className="qi-source-tabs" role="tablist" aria-label="Choose an import source" data-testid="source-tabs">
          <button type="button" role="tab" aria-selected={source === 'links'} className={source === 'links' ? 'active' : ''} onClick={() => { setSource('links'); setSourceError('') }} data-testid="source-link-tab"><Link2 size={16} /> Product links</button>
          <button type="button" role="tab" aria-selected={source === 'paste'} className={source === 'paste' ? 'active' : ''} onClick={() => { setSource('paste'); setSourceError('') }} data-testid="source-paste-tab"><PackagePlus size={16} /> Paste details</button>
          <button type="button" role="tab" aria-selected={source === 'photos'} className={source === 'photos' ? 'active' : ''} onClick={() => { setSource('photos'); setSourceError('') }} data-testid="source-photos-tab"><ImagePlus size={16} /> Photos</button>
          <button type="button" role="tab" aria-selected={source === 'whatsapp'} className={source === 'whatsapp' ? 'active' : ''} onClick={() => { setSource('whatsapp'); setSourceError('') }} data-testid="source-whatsapp-tab"><MessageCircle size={16} /> WhatsApp</button>
        </div>

        {source === 'links' && (
          <form className="qi-source-panel" onSubmit={previewLinks} data-testid="panel-links">
            <label className="qi-label" htmlFor="qi-links">Product links <span>up to 5 HTTPS URLs, one per line</span></label>
            <textarea id="qi-links" value={linkText} maxLength={10_250} onChange={(event) => setLinkText(event.target.value)} placeholder={'https://your-store.example/item-one\nhttps://your-store.example/item-two'} rows={3} disabled={previewBusy} data-testid="input-product-links" />
            <div className="qi-panel-footer">
              <p>We’ll preview each page one at a time. Unsupported or blocked pages will be reported, not guessed.</p>
              <button type="submit" className="qi-button qi-button-primary" disabled={previewBusy || !linkText.trim()} data-testid="button-preview-links">
                {previewBusy ? <><LoaderCircle size={16} className="qi-spin" /> Reading…</> : <><Link2 size={16} /> Preview links</>}
              </button>
            </div>
          </form>
        )}

        {source === 'paste' && (
          <form className="qi-source-panel" onSubmit={parsePaste} data-testid="panel-paste">
            <label className="qi-label" htmlFor="qi-paste">Product details <span>parsed on this device — no AI</span></label>
            <textarea id="qi-paste" value={pasteText} maxLength={50_000} onChange={(event) => setPasteText(event.target.value)} placeholder={'Product: Woven market basket\nPrice: USD 18\nDescription: Handwoven in Mbare\nCategory: Home\n\nCanvas tote | 12 | Everyday carry | Fashion | USD'} rows={6} data-testid="input-pasted-products" />
            <div className="qi-panel-footer">
              <p>Use a blank line between products, labeled lines, or Name | Price | Description | Category | Currency.</p>
              <button type="submit" className="qi-button qi-button-primary" disabled={!pasteText.trim()} data-testid="button-parse-paste"><PackagePlus size={16} /> Parse products</button>
            </div>
          </form>
        )}

        {source === 'photos' && (
          <section className="qi-source-panel" data-testid="panel-photos">
            <div className="qi-photo-heading">
              <div><h3>Bring your own product photos</h3><p>Photos stay on this device until you confirm an import.</p></div>
              <span className="qi-count">{localImages.length}/{MAX_QUICK_IMPORT_IMAGES}</span>
            </div>
            <input ref={imageInputRef} className="qi-visually-hidden" type="file" accept={PRODUCT_IMAGE_MIME_TYPES.join(',')} multiple onChange={pickPhotos} data-testid="input-local-photos" />
            <button type="button" className="qi-upload-button" onClick={() => imageInputRef.current?.click()} disabled={readingPhotos || localImages.length >= MAX_QUICK_IMPORT_IMAGES} data-testid="button-choose-photos">
              {readingPhotos ? <LoaderCircle size={18} className="qi-spin" /> : <Upload size={18} />}
              {readingPhotos ? 'Reading photos…' : 'Choose photos'}
              <span>JPEG, PNG, WebP, GIF, AVIF or BMP · up to 2 MB each</span>
            </button>
            {localImages.length > 0 && (
              <div className="qi-photo-grid" aria-label="Selected local photos" data-testid="list-local-photos">
                {localImages.map((image) => (
                  <figure className="qi-photo-tile" key={image.id} data-testid={`photo-local-${image.id}`}>
                    <img src={image.dataUrl} alt={image.name} />
                    <figcaption title={image.name}>{image.name}</figcaption>
                    <button type="button" aria-label={`Remove ${image.name}`} onClick={() => removeLocalImage(image.id)} data-testid={`button-remove-photo-${image.id}`}><X size={14} /></button>
                  </figure>
                ))}
              </div>
            )}
            <p className="qi-photo-hint">To attach a photo, open its product below and select it under “Local photos”.</p>
          </section>
        )}

        {source === 'whatsapp' && (
          <section className="qi-meta-panel" data-testid="panel-whatsapp">
            <span className="qi-meta-mark"><MessageCircle size={19} /></span>
            <div>
              <span className="qi-status-pill">Not available yet</span>
              <h3>WhatsApp Business catalogue</h3>
              <p>Official import needs Meta OAuth, an App ID and server-side secret, WABA access, and whatsapp_business_management, whatsapp_business_messaging, catalog_management and public_profile permissions. Meta App Review, Advanced Access and business verification are required for third-party business accounts.</p>
              <p className="qi-meta-safety">Sekayi does not ask for or store your WhatsApp password or access tokens. This connection is not set up, so nothing is being imported.</p>
            </div>
          </section>
        )}

        {sourceError && <p className="qi-alert qi-alert-error" role="alert" data-testid="status-source-error"><AlertTriangle size={16} />{sourceError}</p>}
        {parseNotice && <p className="qi-alert qi-alert-success" role="status" data-testid="status-import-notice"><CheckCircle2 size={16} />{parseNotice}</p>}

        <section className="qi-review" aria-labelledby="qi-review-title" data-testid="section-review">
          <div className="qi-review-head">
            <div><span className="qi-kicker">CHECK BEFORE PUBLISHING</span><h3 id="qi-review-title">Review listings <span>{candidates.length}</span></h3></div>
            {selectedCandidates.length > 0 && <span className="qi-selected-count" data-testid="text-selected-count">{selectedCandidates.length} selected</span>}
          </div>
          <aside className="qi-image-notice" data-testid="text-image-hosting-note"><ImagePlus size={16} /><span>Catalogue pictures stay hosted at their original source. Local photos are copied through product creation only after you confirm.</span></aside>

          {candidates.length === 0 ? (
            <div className="qi-empty" data-testid="empty-candidates">
              <PackagePlus size={22} />
              <strong>Your review list is ready</strong>
              <p>Add product links, paste product details, or choose local photos above. Nothing is published automatically.</p>
            </div>
          ) : (
            <div className="qi-candidate-list" data-testid="list-candidates">
              {candidates.map((candidate) => {
                const issue = getCandidateIssue(candidate, categories, localImages)
                const duplicate = candidate.duplicateName
                const assigned = candidate.uploadedImageIds || []
                return (
                  <article className={`qi-candidate${duplicate ? ' has-duplicate' : ''}${candidate.importStatus === 'imported' ? ' is-imported' : ''}`} key={candidate.id} data-testid={`candidate-${candidate.id}`}>
                    <div className="qi-candidate-top">
                      <label className="qi-select">
                        <input type="checkbox" checked={candidate.selected} disabled={candidate.importStatus === 'imported' || importBusy} onChange={() => toggleSelection(candidate)} data-testid={`checkbox-select-${candidate.id}`} />
                        <span className="qi-checkmark"><Check size={13} /></span>
                        <span className="qi-sr-only">Select {candidate.name || 'unnamed product'}</span>
                      </label>
                      <div className="qi-candidate-label">
                        <span>{candidate.sourceUrl ? 'FROM LINK' : candidate.id.startsWith('paste-') ? 'PASTED DETAILS' : 'PRODUCT'}</span>
                        {candidate.sourceId && <span>Source ref {candidate.sourceId}</span>}
                      </div>
                      <ImportStatus candidate={candidate} />
                      <button type="button" className="qi-icon-button qi-remove-candidate" aria-label={`Remove ${candidate.name || 'product'}`} disabled={importBusy || candidate.importStatus === 'imported'} onClick={() => removeCandidate(candidate.id)} data-testid={`button-remove-candidate-${candidate.id}`}><Trash2 size={16} /></button>
                    </div>

                    {duplicate && <p className="qi-duplicate" data-testid={`warning-duplicate-${candidate.id}`}><AlertTriangle size={15} /><span>Possible duplicate of <strong>{duplicate}</strong>. Import will create a separate listing and will not overwrite it.</span></p>}

                    <div className="qi-edit-grid">
                      <label className="qi-field qi-field-name">Name
                        <input type="text" maxLength={160} value={candidate.name} disabled={candidate.importStatus === 'imported' || importBusy} onChange={(event) => updateCandidate(candidate.id, { name: event.target.value })} data-testid={`input-name-${candidate.id}`} />
                      </label>
                      <label className="qi-field">Price
                        <input type="number" min="0" step="0.01" inputMode="decimal" value={candidate.price} disabled={candidate.importStatus === 'imported' || importBusy} onChange={(event) => updateCandidate(candidate.id, { price: event.target.value })} data-testid={`input-price-${candidate.id}`} />
                      </label>
                      <label className="qi-field">Currency
                        <input type="text" maxLength={3} value={candidate.currency} placeholder="USD" disabled={candidate.importStatus === 'imported' || importBusy} onChange={(event) => updateCandidate(candidate.id, { currency: event.target.value.toUpperCase() })} data-testid={`input-currency-${candidate.id}`} />
                      </label>
                      <label className="qi-field qi-field-category">Category
                        <select value={candidate.category} disabled={candidate.importStatus === 'imported' || importBusy} onChange={(event) => updateCandidate(candidate.id, { category: event.target.value })} data-testid={`select-category-${candidate.id}`}>
                          <option value="">Choose category</option>
                          {candidate.category && !categories.includes(candidate.category) && <option value={candidate.category}>{candidate.category} (not in list)</option>}
                          {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                        </select>
                      </label>
                      <label className="qi-field qi-field-description">Description
                        <textarea rows={3} maxLength={2000} value={candidate.description} disabled={candidate.importStatus === 'imported' || importBusy} onChange={(event) => updateCandidate(candidate.id, { description: event.target.value })} data-testid={`input-description-${candidate.id}`} />
                      </label>
                    </div>

                    {candidate.currency !== 'USD' && <p className="qi-currency-warning" data-testid={`warning-currency-${candidate.id}`}><AlertTriangle size={15} />Sekayi stores listed prices in USD. Edit both the price and currency to USD before importing; no conversion will be made.</p>}
                    {candidate.imageUrls.length > 0 && (
                      <div className="qi-image-section">
                        <div className="qi-image-title">Catalogue pictures <span>hosted at source</span></div>
                        <div className="qi-image-strip" data-testid={`list-source-images-${candidate.id}`}>
                          {candidate.imageUrls.map((url, index) => <div key={`${candidate.id}-src-${index}`} className="qi-source-image" data-testid={`image-source-${candidate.id}-${index}`}><img src={marketplaceApi.catalogueImagePreviewUrl(url)} alt={`${candidate.name || 'Product'} source photo ${index + 1}`} /><span>Source photo</span><button type="button" aria-label={`Remove source photo ${index + 1}`} onClick={() => updateCandidate(candidate.id, { imageUrls: candidate.imageUrls.filter((_, imageIndex) => imageIndex !== index) })} data-testid={`button-remove-source-image-${candidate.id}-${index}`}><X size={12} /></button></div>)}
                        </div>
                      </div>
                    )}
                    {localImages.length > 0 && (
                      <fieldset className="qi-local-assignment" disabled={candidate.importStatus === 'imported' || importBusy}>
                        <legend>Local photos <span>{assigned.length + candidate.imageUrls.length}/3 attached</span></legend>
                        <div className="qi-assignment-grid">
                          {localImages.map((image) => {
                            const checked = assigned.includes(image.id)
                            const full = !checked && assigned.length + candidate.imageUrls.length >= 3
                            return (
                              <label className={`qi-assignment${checked ? ' checked' : ''}`} key={`${candidate.id}-${image.id}`}>
                                <input type="checkbox" checked={checked} disabled={full} onChange={() => toggleImage(candidate, image.id)} data-testid={`checkbox-attach-${candidate.id}-${image.id}`} />
                                <img src={image.dataUrl} alt="" />
                                <span>{checked ? 'Attached' : image.name}</span>
                              </label>
                            )
                          })}
                        </div>
                      </fieldset>
                    )}
                    {issue && candidate.selected && candidate.importStatus !== 'imported' && <p className="qi-validation" data-testid={`status-validation-${candidate.id}`}>{issue}</p>}
                    {candidate.importError && <p className="qi-row-error" role="alert" data-testid={`status-row-error-${candidate.id}`}>{candidate.importError}</p>}
                  </article>
                )
              })}
            </div>
          )}

          {importError && <p className="qi-alert qi-alert-error" role="alert" data-testid="status-import-error"><AlertTriangle size={16} />{importError}</p>}
          <div className="qi-confirm-row">
            <p data-testid="text-import-confirm-hint">Only selected, complete USD listings are published. Review each row before confirming.</p>
            <button type="button" className="qi-button qi-button-primary qi-confirm-button" onClick={confirmImport} disabled={importBusy || eligibleCount === 0} data-testid="button-confirm-import">
              {importBusy ? <><LoaderCircle size={16} className="qi-spin" /> Importing…</> : <><Plus size={17} /> Import {eligibleCount} {eligibleCount === 1 ? 'listing' : 'listings'}</>}
            </button>
          </div>
        </section>
      </div>
    </Modal>
  )
}

function getCandidateIssue(candidate, categories, localImages) {
  if (!candidate.name.trim()) return 'Add a product name.'
  if (candidate.price === '' || !Number.isFinite(Number(candidate.price)) || Number(candidate.price) <= 0 || Number(candidate.price) > 99_999_999.99) return 'Enter a price from 0.01 to 99,999,999.99.'
  if (candidate.currency.trim().toUpperCase() !== 'USD') return 'Set currency to USD.'
  if (!candidate.category || (!categories.includes(candidate.category) && candidate.category !== candidate.originalCategory)) return 'Choose a category from the list.'
  if (candidate.imageUrls.length + candidate.uploadedImageIds.filter((id) => localImages.some((image) => image.id === id)).length > 3) return 'A product can have up to three pictures.'
  return ''
}

function ImportStatus({ candidate }) {
  if (candidate.importStatus === 'imported') return <span className="qi-row-status imported" data-testid={`status-imported-${candidate.id}`}><CheckCircle2 size={14} /> Imported</span>
  if (candidate.importStatus === 'saving') return <span className="qi-row-status saving" data-testid={`status-saving-${candidate.id}`}><LoaderCircle size={14} className="qi-spin" /> Saving</span>
  if (candidate.importStatus === 'failed') return <span className="qi-row-status failed" data-testid={`status-failed-${candidate.id}`}><AlertTriangle size={14} /> Retry available</span>
  return <span className="qi-row-status ready" data-testid={`status-ready-${candidate.id}`}>Ready to review</span>
}
