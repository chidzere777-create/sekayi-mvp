const normalizedBasePath = (basePath = '') => String(basePath).replace(/\/+$/, '')

export const getWorkersHref = (basePath = '') => `${normalizedBasePath(basePath)}/workers`

export const getHomeHref = (basePath = '') => `${normalizedBasePath(basePath)}/`

export const getMarketHref = (basePath = '') => `${normalizedBasePath(basePath)}/market`

export const getJobsHref = (basePath = '') => `${normalizedBasePath(basePath)}/jobs`

export function resolveSekayiSurface(pathname, basePath = '') {
  const base = normalizedBasePath(basePath)
  const adminAuthPrefixes = [
    `${base}/admin/`,
    `${base}/sign-in`,
    `${base}/sign-up`,
  ]

  if (adminAuthPrefixes.some((prefix) => pathname.startsWith(prefix))) {
    return 'admin-auth'
  }

  const workersPath = getWorkersHref(base)
  if (pathname === workersPath || pathname.startsWith(`${workersPath}/`)) {
    return 'workers'
  }

  const jobsPath = getJobsHref(base)
  if (pathname === jobsPath || pathname.startsWith(`${jobsPath}/`)) {
    return 'jobs'
  }

  const marketPath = getMarketHref(base)
  if (pathname === marketPath || pathname.startsWith(`${marketPath}/`)) {
    return 'market'
  }

  if (
    pathname === getHomeHref(base) ||
    pathname === base ||
    pathname === `${getHomeHref(base)}/`
  ) {
    return 'home'
  }

  return 'not-found'
}
