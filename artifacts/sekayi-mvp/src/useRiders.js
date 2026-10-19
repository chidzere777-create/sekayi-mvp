import { useCallback, useEffect, useRef, useState } from 'react'
import { marketplaceApi } from './api.js'
import { trackEvent } from './analytics.js'

function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback } catch { return fallback }
}
const phoneKey = (phone) => {
  const digits = String(phone).replace(/\D/g, '')
  return digits.startsWith('0') ? `263${digits.slice(1)}` : digits
}

export default function useRiders(active) {
  const [riders, setRiders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const credentials = useRef(stored('sekayiRiderCredentials', {}))
  const [legacy, setLegacy] = useState(() => {
    const entries = stored('sekayiRiders', [])
    return Array.isArray(entries) ? entries : []
  })
  const inFlight = useRef(false)
  const refreshId = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++refreshId.current
    setLoading(true)
    try {
      const list = await marketplaceApi.listRiders()
      if (id === refreshId.current) { setRiders(list); setError('') }
    } catch (err) {
      if (id === refreshId.current) setError(err.message || 'Unable to load riders.')
    } finally {
      if (id === refreshId.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    if (!active) return
    refresh()
    const interval = setInterval(refresh, 15000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
      refreshId.current++
    }
  }, [active, refresh])

  function tokenFor(details, id) {
    if (id !== null && id !== undefined) {
      const token = credentials.current[`id:${id}`]
      if (!token) throw new Error('Manage this rider from its registration device.')
      return token
    }
    const key = `phone:${phoneKey(details.whatsapp)}`
    if (!credentials.current[key]) {
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`
      const next = { ...credentials.current, [key]: token }
      // Save BEFORE the request: an interrupted response can be retried safely.
      localStorage.setItem('sekayiRiderCredentials', JSON.stringify(next))
      credentials.current = next
    }
    return credentials.current[key]
  }
  async function persist(details, id = null, source = 'registration') {
    const managementToken = tokenFor(details, id)
    const saved = id !== null
      ? await marketplaceApi.updateRider(id, { ...details, managementToken })
      : await marketplaceApi.createRider({ ...details, managementToken })
    const alreadyManaged = Boolean(credentials.current[`id:${saved.id}`])
    const next = { ...credentials.current, [`id:${saved.id}`]: managementToken }
    credentials.current = next
    localStorage.setItem('sekayiRiderCredentials', JSON.stringify(next))
    if (id === null && !alreadyManaged) trackEvent('rider_registered', { source })
    return saved
  }
  async function run(action) {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    setError('')
    // Prevent stale poll responses from undoing a completed mutation.
    refreshId.current++
    try {
      await action()
      await refresh()
      return true
    } catch (err) {
      setError(err.message || 'Unable to save rider. Please try again.')
      return false
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }
  const save = (details, id) => run(() => persist(details, id))
  const remove = (rider) => run(() => marketplaceApi.deleteRider(rider.id, tokenFor(rider, rider.id)))
  const publishLegacy = () => run(async () => {
    let pending = [...legacy]
    for (const entry of legacy) {
      await persist({ name: entry.name, whatsapp: entry.whatsapp, location: entry.location, vehicle: entry.vehicle }, null, 'saved_device')
      pending = pending.slice(1)
      localStorage.setItem('sekayiRiders', JSON.stringify(pending))
      setLegacy(pending)
    }
  })
  return {
    riders, loading, error, busy, refresh, save, remove, legacy, publishLegacy,
    owns: (rider) => Boolean(credentials.current[`id:${rider.id}`]),
  }
}
