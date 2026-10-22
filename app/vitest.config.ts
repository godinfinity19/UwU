import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

/**
 * Unit tests for `app/` (ADR-005 chose Vitest). Plain `.mjs` code at the repo root
 * keeps `node --test`, which needs no install; TypeScript with the `@/` alias needs a
 * transformer, which is what this runner brings.
 *
 * Node environment by default: the first suites test pure modules. A test that
 * needs a DOM opts in per file rather than slowing every run down.
 */
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
