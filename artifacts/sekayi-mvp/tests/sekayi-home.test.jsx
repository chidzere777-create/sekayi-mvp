// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import SekayiHome, { SekayiRouteNotice } from '../src/modules/home/SekayiHome.jsx'

afterEach(() => cleanup())

describe('Sekayi public homepage', () => {
  it('renders the brand, tagline, and three real module destinations', () => {
    render(<SekayiHome />)

    expect(screen.getByRole('heading', { level: 1, name: /Good thingsgrow locally/i })).toBeTruthy()
    expect(screen.getAllByText((_, node) => node.textContent === 'Simple • Local • Trusted')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'Sekayi' })).toBeTruthy()
    expect(screen.getByTestId('link-market').getAttribute('href')).toBe('/market')
    expect(screen.getByTestId('link-workers').getAttribute('href')).toBe('/workers')
    expect(screen.getByTestId('link-jobs').getAttribute('href')).toBe('/jobs')
    expect(screen.getByText('Discover products from local Zimbabwean sellers.')).toBeTruthy()
    expect(screen.getByText('Find local service providers and professionals.')).toBeTruthy()
    expect(screen.getByText('Discover employment opportunities and careers.')).toBeTruthy()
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
