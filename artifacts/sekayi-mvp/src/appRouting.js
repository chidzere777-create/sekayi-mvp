const normalizedBasePath = (basePath = '') => String(basePath).replace(/\/+$/, '')

export const getWorkersHref = (basePath = '') => `${normalizedBasePath(basePath)}/workers`

export const getMarketHref = (basePath = '') => `${normalizedBasePath(basePath)}/`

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
  if (pathname === workersPath || pathname === `${workersPath}/`) {
    return 'workers'
  }

  return 'market'
}
