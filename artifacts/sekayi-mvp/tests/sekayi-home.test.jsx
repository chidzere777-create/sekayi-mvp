// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import SekayiHome, { SekayiRouteNotice } from '../src/modules/home/SekayiHome.jsx'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Sekayi public homepage', () => {
  it('renders the unchanged brand, Welcome heading, and exactly three service cards', () => {
    render(<SekayiHome />)

    expect(screen.getByRole('heading', { level: 1, name: 'Welcome' })).toBeTruthy()
    const logo = screen.getByRole('img', { name: 'Sekayi' })
    expect(logo.getAttribute('src')).toBe('/sekayi-logo.png')
    const cards = screen.getAllByRole('link').filter((link) => link.classList.contains('sekayi-service-card'))
    expect(cards).toHaveLength(3)
    expect(screen.getByTestId('link-market').getAttribute('href')).toBe('/market')
    expect(screen.getByTestId('link-workers').getAttribute('href')).toBe('/workers')
    expect(screen.getByTestId('link-jobs').getAttribute('href')).toBe('/jobs')
    expect(screen.getByTestId('link-market').querySelector('img').getAttribute('src')).toBe('/sekayi-market-mascot.webp')
    expect(screen.getByTestId('link-workers').querySelector('img').getAttribute('src')).toBe('/sekayi-workers-mascot.webp')
    expect(screen.getByTestId('link-jobs').querySelector('img').getAttribute('src')).toBe('/sekayi-jobs-mascot.webp')
    expect(screen.queryByText(/discover products|local service providers|employment opportunities/i)).toBeNull()
    expect(screen.queryByText(/good things|neighbourhood|opportunity all around/i)).toBeNull()
  })

  it('shows the selected service briefly, then navigates after 1.6 seconds', () => {
    vi.useFakeTimers()
    const navigate = vi.fn()
    render(<SekayiHome navigate={navigate} />)
    const workerCard = screen.getByTestId('link-workers')

    fireEvent.click(workerCard)
    expect(workerCard.classList.contains('is-selected')).toBe(true)
    expect(workerCard.getAttribute('aria-busy')).toBe('true')
    expect(navigate).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1599))
    expect(navigate).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/workers')
  })

  it('lets Escape cancel the pending transition', () => {
    vi.useFakeTimers()
    const navigate = vi.fn()
    render(<SekayiHome navigate={navigate} />)
    const jobsCard = screen.getByTestId('link-jobs')

    fireEvent.click(jobsCard)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(jobsCard.classList.contains('is-selected')).toBe(false)
    act(() => vi.advanceTimersByTime(2000))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('navigates immediately when reduced motion is preferred', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    const navigate = vi.fn()
    render(<SekayiHome navigate={navigate} />)
    const marketCard = screen.getByTestId('link-market')

    fireEvent.click(marketCard)
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/market')
    expect(marketCard.classList.contains('is-selected')).toBe(false)
  })

  it('sets super-app metadata on the public document shell', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8')

    expect(html).toContain('<title>Sekayi | Simple • Local • Trusted</title>')
    expect(html).toContain('content="Explore SekayiMarket, SekayiWorkers and SekayiJobs:')
    expect(html).toContain('<link rel="canonical" href="https://sekayi.co.zw/" />')
  })

  it('explains that the independent Jobs route is reserved instead of showing a fake Jobs experience', () => {
    render(<SekayiRouteNotice kind="jobs-reserved" />)

    expect(screen.getByRole('heading', { name: /not a separate destination yet/i })).toBeTruthy()
    expect(screen.getByTestId('link-notice-workers').getAttribute('href')).toBe('/workers')
    expect(screen.getByTestId('link-notice-home').getAttribute('href')).toBe('/')
  })

  it('renders an explicit not-found state for unknown routes', () => {
    render(<SekayiRouteNotice kind="not-found" />)

    expect(screen.getByRole('heading', { name: /could not find that page/i })).toBeTruthy()
    expect(screen.getByTestId('link-notice-home').getAttribute('href')).toBe('/')
  })
})
