import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

/**
 * Unit tests for `app/` (ADR-005 chose Vitest). TypeScript with the `@/` alias
 * needs a transformer, which is what this runner brings.
 *
 * Node environment by default: the suites test pure modules. A test that
 * needs a DOM opts in per file rather than slowing every run down.
 *
 * `server-only` is Next's build-time guard against bundling a server module
 * for the browser; under Vitest there is no browser bundle, so it resolves to
 * an empty module and the guarded modules (loader, rotation) stay testable.
 */
export default defineConfig({
  // the runtime Next uses: a component module needs no `import React` to be tested. Since Vite 8 the
  // transform is Oxc's, which ignores an `esbuild` option and takes `jsx: "preserve"` from tsconfig
  // (Next needs it there): without this line every .tsx suite fails to parse its own JSX.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./src/test/server-only.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    // `origin/` is the front of the app on our own server, bundled apart from Next's build
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'origin/**/*.test.ts'],
    // an SQL suite applies every migration to a database of its own before its first test: about four seconds alone
    // for 45 of them, and past Vitest's ten when every core is busy
    hookTimeout: 30_000,
    // a test that parses every source file takes two to four seconds alone, and past Vitest's five beside others
    testTimeout: 30_000,
  },
})
