// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WorkersApp from '../src/modules/workers/WorkersApp.jsx'
import { SERVICE_CATEGORIES } from '../src/modules/workers/serviceCategories.js'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
})

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-theme')
  vi.unstubAllGlobals()
})

describe('SekayiWorkers initial shell', () => {
  it('shows Sekayi branding and the Harare services discovery page', () => {
    render(<WorkersApp />)

    expect(screen.getByRole('img', { name: 'Sekayi' })).toBeTruthy()
    expect(screen.getByText('Simple • Local • Trusted')).toBeTruthy()
    expect(screen.getByText('Work • Skills • Opportunities')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Find local services in Harare' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Service area' }).value).toBe('Harare')
    expect(screen.getByText(/Provider listings aren’t connected yet/)).toBeTruthy()
    expect(screen.getByText(/does not show provider names, ratings, reviews or availability/)).toBeTruthy()
  })

  it('renders the 12 approved categories in PRD order and supports multi-skill profiles in the directory plan', () => {
    render(<WorkersApp />)

    const categoryButtons = screen.getByRole('group', { name: 'Approved service categories' }).querySelectorAll('button')
    expect(Array.from(categoryButtons, (button) => button.querySelector('.workers-category-name').textContent))
      .toEqual(SERVICE_CATEGORIES.map((category) => category.name))
    expect(SERVICE_CATEGORIES.every((category) => Array.isArray(category.subcategories))).toBe(true)
    expect(screen.getByText(/multiple skills and service areas/i)).toBeTruthy()
  })

  it('filters approved category names without implying that provider search is live', async () => {
    const user = userEvent.setup()
    render(<WorkersApp />)

    await user.type(screen.getByRole('searchbox', { name: 'Search service categories' }), 'plumbing')
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }))

    expect(screen.getByRole('button', { name: /Plumbing & Water Systems/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Building & Construction/ })).toBeNull()
    expect(screen.getByText(/no live provider records/i)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Plumbing & Water Systems/ }))
    expect(screen.getByRole('heading', { name: 'Plumbing & Water Systems' })).toBeTruthy()
  })

  it('shows a clear message when no approved category matches the search', async () => {
    const user = userEvent.setup()
    render(<WorkersApp />)

    await user.type(screen.getByRole('searchbox', { name: 'Search service categories' }), 'unlisted skill')
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }))

    expect(screen.getByText(/No approved service category matches/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByText('12 categories')).toBeTruthy()
  })

  it('provides clear Market return links and preserves the shared theme preference', async () => {
    const user = userEvent.setup()
    render(<WorkersApp />)

    const returnLinks = screen.getAllByRole('link', { name: 'Return to SekayiMarket' })
    expect(returnLinks).toHaveLength(2)
    expect(returnLinks.map((link) => link.getAttribute('href'))).toEqual(['/', '/'])

    const themeToggle = screen.getByRole('button', { name: 'Switch to dark mode' })
    await user.click(themeToggle)

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark')
      expect(localStorage.getItem('sekayiTheme')).toBe('dark')
    })
  })
})
