import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref, resolveSekayiSurface } from '../src/appRouting.js'

describe('Sekayi application route selection', () => {
  it('uses the welcome page as the root and keeps Market on its own route', () => {
    expect(resolveSekayiSurface('/')).toBe('home')
    expect(resolveSekayiSurface('/market')).toBe('market')
    expect(resolveSekayiSurface('/market/?product=42')).toBe('market')
    expect(resolveSekayiSurface('/market/?shop=18')).toBe('market')
  })

  it('selects Workers and Jobs directly, including route subpaths', () => {
    expect(resolveSekayiSurface('/workers')).toBe('workers')
    expect(resolveSekayiSurface('/workers/')).toBe('workers')
    expect(resolveSekayiSurface('/workers/requests')).toBe('workers')
    expect(resolveSekayiSurface('/jobs')).toBe('jobs')
    expect(resolveSekayiSurface('/jobs/')).toBe('jobs')
    expect(resolveSekayiSurface('/jobs/applications')).toBe('jobs')
    expect(resolveSekayiSurface('/unknown')).toBe('not-found')
  })

  it('preserves administrator and authentication route precedence', () => {
    expect(resolveSekayiSurface('/admin/')).toBe('admin-auth')
    expect(resolveSekayiSurface('/admin/users')).toBe('admin-auth')
    expect(resolveSekayiSurface('/sign-in')).toBe('admin-auth')
    expect(resolveSekayiSurface('/sign-up')).toBe('admin-auth')
  })

  it('supports routes under the configured artifact base path', () => {
    expect(resolveSekayiSurface('/sekayi/', '/sekayi/')).toBe('home')
    expect(resolveSekayiSurface('/sekayi/workers', '/sekayi/')).toBe('workers')
    expect(resolveSekayiSurface('/sekayi/jobs', '/sekayi/')).toBe('jobs')
    expect(resolveSekayiSurface('/sekayi/market', '/sekayi/')).toBe('market')
    expect(resolveSekayiSurface('/sekayi/admin/', '/sekayi/')).toBe('admin-auth')
    expect(getWorkersHref('/sekayi/')).toBe('/sekayi/workers')
    expect(getJobsHref('/sekayi/')).toBe('/sekayi/jobs')
    expect(getMarketHref('/sekayi/')).toBe('/sekayi/market')
    expect(getHomeHref('/sekayi/')).toBe('/sekayi/')
  })

  it('mounts Market separately and routes Jobs directly to its safe landing surface', () => {
    const mainSource = fs.readFileSync(path.resolve(__dirname, '../src/main.jsx'), 'utf8')
    expect(mainSource).toContain("activeSurface === 'market'")
    expect(mainSource).toContain("activeSurface === 'jobs'")
    expect(mainSource).toContain('<SekayiJobsComingSoon />')
    expect(mainSource).toContain('<WorkersApp initialTab="discover" />')
  })

  it('provides one service switcher in both existing service shells', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.jsx'), 'utf8')
    const workersSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersHome.jsx'), 'utf8')
    const switcherSource = fs.readFileSync(path.resolve(__dirname, '../src/components/ServiceSwitcher.jsx'), 'utf8')
    const workersNavSource = fs.readFileSync(path.resolve(__dirname, '../src/modules/workers/WorkersBottomNav.jsx'), 'utf8')

    expect(appSource).toContain('<ServiceSwitcher active="market"')
    expect(appSource.match(/<ServiceSwitcher/g)).toHaveLength(1)
    expect(workersSource).toContain('active={activeTab === "jobs" ? "jobs" : "workers"}')
    expect(workersSource).toContain('<ServiceSwitcher')
    expect(workersSource).not.toContain('sekayi-service-switcher--workers-desktop')
    expect(workersNavSource).not.toContain('ServiceSwitcher')
    expect(switcherSource).toContain('getMarketHref(basePath)')
    expect(switcherSource).toContain('getWorkersHref(basePath)')
    expect(switcherSource).toContain('getJobsHref(basePath)')
    expect(switcherSource).toContain('aria-current={active === id ? "page" : undefined}')
    expect(switcherSource).toContain('sekayi-service-switcher--floating')
  })

  it('keeps the existing account and admin links in the Market menu', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.jsx'), 'utf8')
    expect(appSource).toContain("SekayiWorkers — Work • Skills • Opportunities")
    expect(appSource).toContain("href={`${import.meta.env.BASE_URL}admin/bulk-listings`}")
  })
})
