// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/api.js', () => ({
  marketplaceApi: {
    listRiders: vi.fn(), createRider: vi.fn(), updateRider: vi.fn(), deleteRider: vi.fn(),
  },
}))
import { marketplaceApi as api } from '../src/api.js'
import useRiders from '../src/useRiders.js'

const details = { name: 'Test rider', whatsapp: '0771234567', location: 'Test location', vehicle: 'Motorcycle' }
beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
  window.umami = { track: vi.fn() }
  api.listRiders.mockResolvedValue([])
})
afterEach(() => { cleanup(); delete window.umami })

describe('shared rider directory and preserved registrations', () => {
  it('loads shared records rather than presenting browser-only riders as registered', async () => {
    localStorage.setItem('sekayiRiders', JSON.stringify([details]))
    api.listRiders.mockResolvedValue([{ ...details, id: 11 }])
    const { result } = renderHook(() => useRiders(true))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.riders[0].id).toBe(11)
    expect(result.current.legacy).toEqual([details])
    expect(result.current.owns(result.current.riders[0])).toBe(false)
  })
  it('keeps a stable private credential across failed response retries and reloads', async () => {
    api.createRider.mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue({ ...details, id: 12 })
    let hook = renderHook(() => useRiders(false))
    let succeeded
    await act(async () => { succeeded = await hook.result.current.save(details, null) })
    expect(succeeded).toBe(false)
    expect(hook.result.current.error).toBe('Offline')
    expect(window.umami.track).not.toHaveBeenCalled()
    const token = api.createRider.mock.calls[0][0].managementToken
    expect(token.length).toBeGreaterThanOrEqual(32)
    hook.unmount()
    hook = renderHook(() => useRiders(false))
    await act(async () => { succeeded = await hook.result.current.save(details, null) })
    expect(succeeded).toBe(true)
    expect(api.createRider.mock.calls[1][0].managementToken).toBe(token)
    expect(hook.result.current.owns({ id: 12 })).toBe(true)
    expect(window.umami.track).toHaveBeenCalledExactlyOnceWith('rider_registered', { source: 'registration' })
  })
  it('preserves unimported browser records on partial migration failure', async () => {
    const second = { ...details, whatsapp: '0779876543', name: 'Second rider' }
    localStorage.setItem('sekayiRiders', JSON.stringify([details, second]))
    api.createRider.mockResolvedValueOnce({ ...details, id: 13 })
      .mockRejectedValueOnce(new Error('Unavailable'))
    const { result } = renderHook(() => useRiders(false))
    await act(async () => { await result.current.publishLegacy() })
    expect(result.current.legacy).toEqual([second])
    expect(JSON.parse(localStorage.getItem('sekayiRiders'))).toEqual([second])
    expect(window.umami.track).toHaveBeenCalledExactlyOnceWith('rider_registered', { source: 'saved_device' })
  })
  it('does not show empty success when the directory service fails', async () => {
    api.listRiders.mockRejectedValue(new Error('Rider service unavailable'))
    const { result } = renderHook(() => useRiders(true))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Rider service unavailable')
  })
  it('refuses changes from a device without the management credential', async () => {
    const { result } = renderHook(() => useRiders(false))
    let succeeded
    await act(async () => { succeeded = await result.current.remove({ ...details, id: 15 }) })
    expect(succeeded).toBe(false)
    expect(api.deleteRider).not.toHaveBeenCalled()
  })
  it('does not count a managed rider retry or edit as a new registration', async () => {
    api.createRider.mockResolvedValue({ ...details, id: 16 })
    api.updateRider.mockResolvedValue({ ...details, id: 16 })
    const { result } = renderHook(() => useRiders(false))
    await act(async () => { await result.current.save(details, null) })
    await act(async () => { await result.current.save(details, null) })
    await act(async () => { await result.current.save(details, 16) })
    expect(window.umami.track).toHaveBeenCalledTimes(1)
  })
  it('completes registration even if analytics throws', async () => {
    window.umami.track.mockImplementation(() => { throw new Error('Analytics unavailable') })
    api.createRider.mockResolvedValue({ ...details, id: 17 })
    const { result } = renderHook(() => useRiders(false))
    let saved
    await act(async () => { saved = await result.current.save(details, null) })
    expect(saved).toBe(true)
    expect(result.current.owns({ id: 17 })).toBe(true)
  })
})
