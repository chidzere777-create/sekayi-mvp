import { describe, expect, it } from 'vitest'
import { postgresTestTarget } from './support/postgres-target.mjs'

const safe = {
  MARKETPLACE_POSTGRES_TESTS: '1',
  MARKETPLACE_TEST_DATABASE_KIND: 'disposable-development',
  MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@127.0.0.1:55432/sekayi_test',
}

describe('PostgreSQL test safety guard (no database connection)', () => {
  it('accepts only an explicitly designated separate local test database', () => {
    expect(postgresTestTarget(safe)).toBe(safe.MARKETPLACE_TEST_DATABASE_URL)
  })
  it.each([
    { MARKETPLACE_POSTGRES_TESTS: undefined },
    { MARKETPLACE_TEST_DATABASE_KIND: undefined },
    { MARKETPLACE_TEST_DATABASE_URL: undefined },
    { MARKETPLACE_TEST_DATABASE_URL: 'not a connection string' },
    { NODE_ENV: 'production' },
    { REPLIT_ENVIRONMENT: 'production' },
    { REPLIT_DEPLOYMENT: '1' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@live.example.com/sekayi_test' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@localhost/catalogue' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@localhost/production_test' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://production@localhost/sekayi_test' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@localhost/sekayi_test?host=live.example.com' },
    { MARKETPLACE_TEST_DATABASE_URL: 'postgresql://tester@localhost/sekayi_test?options=-csearch_path=public' },
    { DATABASE_URL: 'postgres://other@localhost:55432/sekayi_test' },
    { PRODUCTION_DATABASE_URL: safe.MARKETPLACE_TEST_DATABASE_URL },
    { DATABASE_URL_PRODUCTION: safe.MARKETPLACE_TEST_DATABASE_URL },
  ])('rejects unsafe setup: %j', (overrides) => {
    expect(() => postgresTestTarget({ ...safe, ...overrides })).toThrow()
  })
})
