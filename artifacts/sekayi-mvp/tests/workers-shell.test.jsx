// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WorkersApp from '../src/modules/workers/WorkersApp.jsx'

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
  it('shows Sekayi branding and the preview-only Workers positioning', () => {
    render(<WorkersApp />)

    expect(screen.getByRole('img', { name: 'Sekayi' })).toBeTruthy()
    expect(screen.getByText('Simple • Local • Trusted')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Work • Skills • Opportunities' })).toBeTruthy()
    expect(screen.getByText(/initial Workers preview shell/i)).toBeTruthy()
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
