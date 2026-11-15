const DB_NAME = 'sekayi-bulk-photo-drafts'
const DRAFT_STORE = 'drafts'
const PHOTO_STORE = 'photos'
const DB_VERSION = 2
let databasePromise

function makePhotoKey(draftId, index) {
  return `${draftId}:${index}`
}

function stripPhotoBlobs(draft, imageCount = draft.imageCount ?? draft.images?.length ?? 0) {
  const { images, ...metadata } = draft
  return { ...metadata, imageCount }
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Local draft storage is unavailable in this browser.'))
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = (event) => {
        const db = request.result
        const tx = request.transaction
        const hadDraftStore = db.objectStoreNames.contains(DRAFT_STORE)
        const drafts = hadDraftStore
          ? tx.objectStore(DRAFT_STORE)
          : db.createObjectStore(DRAFT_STORE, { keyPath: 'id' })
        const photos = db.objectStoreNames.contains(PHOTO_STORE)
          ? tx.objectStore(PHOTO_STORE)
          : db.createObjectStore(PHOTO_STORE, { keyPath: 'key' })

        // Upgrade existing v1 device drafts once, moving blobs out of metadata rows.
        if (hadDraftStore && event.oldVersion < 2) {
          const cursorRequest = drafts.openCursor()
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result
            if (!cursor) return
            const draft = cursor.value
            const blobs = Array.isArray(draft.images) ? draft.images : []
            blobs.forEach((blob, index) => photos.put({
              key: makePhotoKey(draft.id, index),
              draftId: draft.id,
              index,
              blob,
            }))
            cursor.update(stripPhotoBlobs(draft, blobs.length))
            cursor.continue()
          }
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          databasePromise = undefined
        }
        resolve(db)
      }
      request.onerror = () => {
        databasePromise = undefined
        reject(request.error || new Error('Could not open local draft storage.'))
      }
      request.onblocked = () => {
        databasePromise = undefined
        reject(new Error('Local draft storage is busy in another tab.'))
      }
    })
  }
  return databasePromise
}

function runTransaction(storeNames, mode, action) {
  return openDatabase().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode)
    let result
    try {
      result = action(Object.fromEntries(storeNames.map((name) => [name, tx.objectStore(name)])))
    } catch (error) {
      tx.abort()
      reject(error)
      return
    }
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error || new Error('Local draft storage failed.'))
    tx.onabort = () => reject(tx.error || new Error('Local draft storage transaction was interrupted.'))
  }))
}

function putDraftAndPhotos(draftStore, photoStore, draft, images) {
  const blobs = images || []
  draftStore.put(stripPhotoBlobs(draft, blobs.length))
  for (let index = 0; index < 3; index += 1) photoStore.delete(makePhotoKey(draft.id, index))
  blobs.forEach((blob, index) => photoStore.put({
    key: makePhotoKey(draft.id, index),
    draftId: draft.id,
    index,
    blob,
  }))
}

/** Writes a single 50-image (or smaller) chunk atomically with its photo blobs. */
export function saveBulkPhotoDrafts(drafts) {
  if (!Array.isArray(drafts) || drafts.length > 50) {
    return Promise.reject(new Error('A draft transaction can contain at most 50 photos.'))
  }
  return runTransaction([DRAFT_STORE, PHOTO_STORE], 'readwrite', ({ drafts: draftStore, photos: photoStore }) => {
    drafts.forEach((draft) => putDraftAndPhotos(draftStore, photoStore, draft, draft.images || []))
  })
}

/** Saves metadata only, leaving separately stored photos untouched. */
export function saveBulkPhotoDraft(draft) {
  return runTransaction([DRAFT_STORE], 'readwrite', ({ drafts }) => {
    drafts.put(stripPhotoBlobs(draft))
  })
}

/** Marks only already-published local drafts as cleared, without deleting their photos. */
export function markBulkPhotoDraftsCleared(ids, clearedAt) {
  const uniqueIds = [...new Set(ids)]
  return runTransaction([DRAFT_STORE], 'readwrite', ({ drafts }) => new Promise((resolve, reject) => {
    const clearedIds = []
    let pending = uniqueIds.length
    if (pending === 0) {
      resolve(clearedIds)
      return
    }

    uniqueIds.forEach((id) => {
      const request = drafts.get(id)
      request.onsuccess = () => {
        const draft = request.result
        if (draft?.publishedProductId != null && !draft.clearedAt) {
          drafts.put({ ...draft, clearedAt })
          clearedIds.push(id)
        }
        pending -= 1
        if (pending === 0) resolve(clearedIds)
      }
      request.onerror = () => reject(request.error || new Error('Could not verify a published draft before clearing.'))
    })
  }))
}

/** Replaces a draft's small photo set and metadata atomically (attach/remove). */
export function saveBulkPhotoDraftWithImages(draft, images) {
  return runTransaction([DRAFT_STORE, PHOTO_STORE], 'readwrite', ({ drafts, photos }) => {
    putDraftAndPhotos(drafts, photos, draft, images)
  })
}

export function getBulkPhotoDrafts() {
  return runTransaction([DRAFT_STORE], 'readonly', ({ drafts }) => new Promise((resolve, reject) => {
    const request = drafts.getAll()
    request.onsuccess = () => resolve((request.result || []).map((draft) => stripPhotoBlobs(draft)))
    request.onerror = () => reject(request.error || new Error('Could not read local drafts.'))
  }))
}

/** Reads only the requested draft's (maximum three) photo blobs. */
export function getBulkPhotoDraftImages(draftId) {
  return runTransaction([PHOTO_STORE], 'readonly', ({ photos }) => new Promise((resolve, reject) => {
    const requests = [0, 1, 2].map((index) => photos.get(makePhotoKey(draftId, index)))
    const values = []
    let pending = requests.length
    requests.forEach((request, index) => {
      request.onsuccess = () => {
        if (request.result) values[index] = request.result.blob
        pending -= 1
        if (pending === 0) resolve(values.filter(Boolean))
      }
      request.onerror = () => reject(request.error || new Error('Could not read a draft photo.'))
    })
  }))
}

export function deleteBulkPhotoDraft(id) {
  return runTransaction([DRAFT_STORE, PHOTO_STORE], 'readwrite', ({ drafts, photos }) => {
    drafts.delete(id)
    for (let index = 0; index < 3; index += 1) photos.delete(makePhotoKey(id, index))
  })
}

export function isStorageQuotaError(error) {
  return error?.name === 'QuotaExceededError' || /quota|storage/i.test(String(error?.message || ''))
}
