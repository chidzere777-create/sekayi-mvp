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
})
