const normalizedBasePath = (basePath = '') => String(basePath).replace(/\/+$/, '')
const normalizedPathname = (pathname = '') => {
  const path = String(pathname).replace(/\/+$/, '')
  return path || '/'
}

export const getWorkersHref = (basePath = '') => `${normalizedBasePath(basePath)}/workers`

export const getWorkersAccountHref = (basePath = '') => `${getWorkersHref(basePath)}?section=account`

export const getMarketHref = (basePath = '') => `${normalizedBasePath(basePath)}/market`

export const getJobsHref = (basePath = '') => `${normalizedBasePath(basePath)}/jobs`

export const getHomeHref = (basePath = '') => `${normalizedBasePath(basePath)}/`

export function resolveSekayiSurface(pathname, basePath = '', search = '') {
  const base = normalizedBasePath(basePath)
  const path = normalizedPathname(pathname)
  const homePath = `${base}/` || '/'
  const adminAuthPrefixes = [`${base}/admin`, `${base}/sign-in`, `${base}/sign-up`]

  if (adminAuthPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return 'admin-auth'
  }

  if (path === homePath.replace(/\/+$/, '') || path === homePath) {
    const searchParams = new URLSearchParams(String(search).replace(/^\?/, ''))
    if (searchParams.has('product') || searchParams.has('shop')) return 'market'
    return 'home'
  }

  if (path === getMarketHref(base)) {
    return 'market'
  }

  if (path === getWorkersHref(base)) {
    return 'workers'
  }

  if (path === getJobsHref(base)) {
    return 'jobs'
  }

  return 'not-found'
}
