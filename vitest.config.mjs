import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  // Separate from the dev-server config: no PORT, secrets, or running services needed.
  resolve: {
    alias: {
      react: resolve('artifacts/sekayi-mvp/node_modules/react'),
      'react-dom': resolve('artifacts/sekayi-mvp/node_modules/react-dom'),
    },
  },
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['artifacts/*/tests/**/*.test.{jsx,ts}', 'tests/*.test.ts'],
    testTimeout: 10000,
    restoreMocks: true,
  },
})
