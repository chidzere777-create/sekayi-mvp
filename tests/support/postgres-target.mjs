// Fail closed BEFORE importing @workspace/db (which creates a pool on import).
// No connection string is included in error messages.
export function postgresTestTarget(env) {
  if (env.MARKETPLACE_POSTGRES_TESTS !== '1') {
    throw new Error('PostgreSQL checks require MARKETPLACE_POSTGRES_TESTS=1.')
  }
  if (env.NODE_ENV === 'production' || env.REPLIT_ENVIRONMENT === 'production'
    || (env.REPLIT_DEPLOYMENT && env.REPLIT_DEPLOYMENT !== '0')) {
    throw new Error('PostgreSQL checks refuse production/deployment environments.')
  }
  if (env.MARKETPLACE_TEST_DATABASE_KIND !== 'disposable-development') {
    throw new Error('Designate a disposable-development database explicitly.')
  }
  let target
  try {
    target = new URL(env.MARKETPLACE_TEST_DATABASE_URL)
  } catch {
    throw new Error('Set MARKETPLACE_TEST_DATABASE_URL to a disposable local PostgreSQL database.')
  }
  // Deliberately local-only: a label/acknowledgement cannot prove a remote DB is
  // not production. Forbid libpq query overrides that could redirect the host.
  if (!['postgres:', 'postgresql:'].includes(target.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
    || target.search || target.hash
    || !/^[a-z0-9_]+_test(?:_[a-z0-9_]+)?$/.test(target.pathname.slice(1))) {
    throw new Error('Only loopback PostgreSQL databases named *_test (or *_test_*) without URL query overrides are allowed.')
  }
  if (/prod(?:uction)?/i.test(target.pathname + target.username)) {
    throw new Error('Production-labelled targets are forbidden.')
  }
  const identity = (url) => {
    try {
      const parsed = new URL(url)
      const host = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
        ? 'loopback' : parsed.hostname
      return `${host}:${parsed.port || '5432'}${decodeURIComponent(parsed.pathname)}`
    } catch {
      return undefined
    }
  }
  for (const key of ['DATABASE_URL', 'PRODUCTION_DATABASE_URL', 'DATABASE_URL_PRODUCTION']) {
    if (env[key] && identity(env[key]) === identity(target.href)) {
      throw new Error('Test target must be separate from the application and any designated production database.')
    }
  }
  return target.href
}
