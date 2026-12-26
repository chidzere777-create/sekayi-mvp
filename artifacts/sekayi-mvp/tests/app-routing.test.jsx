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

  it('uses one shared service switcher instead of the old Market and Workers floating links', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.jsx'), 'utf8')
    const cssSource = fs.readFileSync(path.resolve(__dirname, '../src/App.css'), 'utf8')
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')
    const workersCss = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/workers.css'), 'utf8')
    const navigationSource = fs.readFileSync(path.resolve(__dirname, '../src/components/SekayiServiceNavigation.jsx'), 'utf8')
    const navigationCss = fs.readFileSync(path.resolve(__dirname, '../src/components/SekayiServiceNavigation.css'), 'utf8')
    const shellSource = fs.readFileSync(path.resolve(__dirname, '../src/SekayiAppShell.jsx'), 'utf8')

    expect(shellSource).toContain('<SekayiServiceSwitcher')
    expect(navigationSource).toContain('SekayiMarket')
    expect(navigationSource).toContain('SekayiWorkers')
    expect(navigationSource).toContain('SekayiJobs')
    expect(navigationSource).toContain('jobsEnabled')
    expect(navigationCss).toContain('env(safe-area-inset-bottom)')
    expect(navigationCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(appSource).not.toContain('workers-quick-fab')
    expect(cssSource).not.toContain('workers-quick-fab')
    expect(workersSource).not.toContain('workers-market-fab')
    expect(workersCss).not.toContain('workers-market-fab')
    expect(workersSource).toContain('href={marketHref}')
  })

  it('provides the same labeled home icon and keeps its destination at the app homepage', () => {
    const navigationSource = fs.readFileSync(path.resolve(__dirname, '../src/components/SekayiServiceNavigation.jsx'), 'utf8')
    expect(navigationSource).toContain('aria-label="Sekayi home"')
    expect(navigationSource).toContain('href={getHomeHref(basePath)}')
    expect(navigationSource).not.toContain('getMarketHref(basePath)')
  })

  it('loads the Jobs chunk only after the feature response enables it', () => {
    const mainSource = fs.readFileSync(path.resolve(__dirname, '../src/main.jsx'), 'utf8')
    const shellSource = fs.readFileSync(path.resolve(__dirname, '../src/SekayiAppShell.jsx'), 'utf8')
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')

    expect(mainSource).toContain('SekayiAppShell')
    expect(shellSource).toContain('lazy(() => import("./modules/jobs/SekayiJobsApp.jsx"))')
    expect(shellSource).toContain('featureState === "ready" && jobsEnabled')
    expect(shellSource).toContain('activeSurface === "jobs"')
    expect(workersSource).not.toContain('import SekayiJobs')
    expect(workersSource).not.toContain('activeTab === "jobs"')
  })
})
