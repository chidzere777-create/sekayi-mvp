import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getMarketHref, getWorkersHref, resolveSekayiSurface } from '../src/appRouting.js'

describe('Sekayi application route selection', () => {
  it('keeps the Market as the default route', () => {
    expect(resolveSekayiSurface('/')).toBe('market')
    expect(resolveSekayiSurface(new URL('/?product=42', 'https://sekayi.test').pathname)).toBe('market')
    expect(resolveSekayiSurface(new URL('/?shop=18', 'https://sekayi.test').pathname)).toBe('market')
  })

  it('selects Workers only for its root route with or without a trailing slash', () => {
    expect(resolveSekayiSurface('/workers')).toBe('workers')
    expect(resolveSekayiSurface('/workers/')).toBe('workers')
    expect(resolveSekayiSurface('/workers/requests')).toBe('market')
  })

  it('preserves administrator and authentication route precedence', () => {
    expect(resolveSekayiSurface('/admin/')).toBe('admin-auth')
    expect(resolveSekayiSurface('/admin/users')).toBe('admin-auth')
    expect(resolveSekayiSurface('/sign-in')).toBe('admin-auth')
    expect(resolveSekayiSurface('/sign-up')).toBe('admin-auth')
  })

  it('supports routes under the configured artifact base path', () => {
    expect(resolveSekayiSurface('/sekayi/workers', '/sekayi/')).toBe('workers')
    expect(resolveSekayiSurface('/sekayi/workers/', '/sekayi/')).toBe('workers')
    expect(resolveSekayiSurface('/sekayi/admin/', '/sekayi/')).toBe('admin-auth')
    expect(getWorkersHref('/sekayi/')).toBe('/sekayi/workers')
    expect(getMarketHref('/sekayi/')).toBe('/sekayi/')
  })

  it('wires the Market floating SekayiWorkers shortcut to the existing Workers route while preserving dropdown access', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.jsx'), 'utf8')
    const cssSource = fs.readFileSync(path.resolve(__dirname, '../src/App.css'), 'utf8')

    expect(appSource).toContain('data-testid="link-sekayi-workers-shortcut"')
    expect(appSource).toContain('href={getWorkersHref(import.meta.env.BASE_URL)}')
    expect(appSource).toContain('<span>SekayiWorkers</span>')
    expect(appSource).toContain("SekayiWorkers — Work • Skills • Opportunities")

    expect(cssSource).toContain('.workers-quick-fab')
    expect(cssSource).toContain('background: #E87524;')
    expect(cssSource).toContain('border-radius: 999px;')
    expect(cssSource).toContain('bottom: calc(74px + env(safe-area-inset-bottom));')
    expect(cssSource).toContain('z-index: 35;')
    expect(cssSource).toMatch(/@media \(min-width: 900px\)[\s\S]*?\.workers-quick-fab/)
    expect(cssSource).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.workers-quick-fab \{ animation: none !important; \}/)
  })
})
