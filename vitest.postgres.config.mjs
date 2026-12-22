import { defineConfig } from 'vitest/config'
import { postgresTestTarget } from './tests/support/postgres-target.mjs'

// Validates the original application URL before replacing it for this process
// only. This does not alter workspace Secrets or the running application's pool.
process.env.DATABASE_URL = postgresTestTarget(process.env)

export default defineConfig({
  test: {
    include: [
      'artifacts/api-server/tests/marketplace.postgres.ts',
      'artifacts/api-server/tests/bulk-listings.postgres.ts',
      'artifacts/api-server/tests/checkout.postgres.ts',
      'artifacts/api-server/tests/jobs.postgres.ts',
      'artifacts/api-server/tests/workers-lifecycle.postgres.ts',
    ],
    fileParallelism: false,
    testTimeout: 10000,
    hookTimeout: 30000,
    restoreMocks: true,
  },
})
