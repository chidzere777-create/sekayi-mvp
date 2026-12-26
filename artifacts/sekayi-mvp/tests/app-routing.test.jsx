import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref, resolveSekayiSurface } from '../src/appRouting.js'

describe('Sekayi application route selection', () => {
  it('selects the public homepage by default and preserves legacy Market detail links', () => {
    expect(resolveSekayiSurface('/')).toBe('home')
    expect(resolveSekayiSurface('/', '', '?product=42')).toBe('market')
    expect(resolveSekayiSurface('/', '', '?shop=18')).toBe('market')
    expect(resolveSekayiSurface('/market')).toBe('market')
  })

  it('selects Workers only for its root route with or without a trailing slash', () => {
    expect(resolveSekayiSurface('/workers')).toBe('workers')
    expect(resolveSekayiSurface('/workers/')).toBe('workers')
    expect(resolveSekayiSurface('/workers/requests')).toBe('not-found')
  })

  it('selects the standalone Jobs application and does not send unknown routes to Market', () => {
    expect(resolveSekayiSurface('/jobs')).toBe('jobs')
    expect(resolveSekayiSurface('/jobs/')).toBe('jobs')
    expect(resolveSekayiSurface('/anything-else')).toBe('not-found')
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
    expect(resolveSekayiSurface('/sekayi/', '/sekayi/')).toBe('home')
    expect(resolveSekayiSurface('/sekayi/', '/sekayi/', '?product=42')).toBe('market')
    expect(getHomeHref('/sekayi/')).toBe('/sekayi/')
    expect(getWorkersHref('/sekayi/')).toBe('/sekayi/workers')
    expect(getMarketHref('/sekayi/')).toBe('/sekayi/market')
    expect(getJobsHref('/sekayi/')).toBe('/sekayi/jobs')
    expect(resolveSekayiSurface('/sekayi/jobs', '/sekayi/')).toBe('jobs')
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

  it('wires the Workers floating Market shortcut to the existing Market route without disturbing the reverse shortcut', () => {
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')
    const workersCss = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/workers.css'), 'utf8')

    expect(workersSource).toContain('href={marketHref}')
    expect(workersSource).toContain('aria-label="Go to Sekayi Market"')
    expect(workersSource).toContain('data-testid="link-sekayi-market-shortcut"')
    expect(workersSource).toContain('updateMarketFabVisibility')
    expect(workersSource).toContain('data-occluded={marketFabOccluded ? "true" : undefined}')
    expect(workersSource).not.toContain('className="workers-market-return"')
    expect(workersCss).toContain('.workers-market-fab')
    expect(workersCss).toContain('.workers-market-fab[data-occluded="true"]')
    expect(workersCss).toContain('visibility: hidden;')
    expect(workersCss).toContain('background: #1f5d3a;')
    expect(workersCss).toContain('bottom: calc(76px + env(safe-area-inset-bottom));')
    expect(workersCss).toContain('z-index: 34;')
    expect(workersCss).toMatch(/@media \(min-width: 701px\)[\s\S]*?\.workers-market-fab/)
    expect(workersCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.workers-market-fab \{[\s\S]*?animation: none;/)
    expect(workersSource).toContain('data-testid="link-sekayi-market-shortcut"')
  })

  it('adds a separate homepage link while preserving the Market return shortcut', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.jsx'), 'utf8')
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')

    expect(appSource).toContain('href={getHomeHref(import.meta.env.BASE_URL)}')
    expect(appSource).toContain('getMarketHref(import.meta.env.BASE_URL)')
    expect(workersSource).toContain('href={getHomeHref(import.meta.env.BASE_URL)}')
    expect(workersSource).toContain('href={marketHref}')
  })

  it('loads Jobs in its own lazy application without importing it into WorkersHome', () => {
    const mainSource = fs.readFileSync(path.resolve(__dirname, '../src/main.jsx'), 'utf8')
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')

    expect(mainSource).toContain("lazy(() => import('./modules/jobs/SekayiJobsApp.jsx'))")
    expect(mainSource).toContain("activeSurface === 'jobs'")
    expect(workersSource).not.toContain('import SekayiJobs')
    expect(workersSource).not.toContain('activeTab === "jobs"')
  })
})
