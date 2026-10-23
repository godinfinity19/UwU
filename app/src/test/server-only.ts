/**
 * Stand-in for the `server-only` package under Vitest. In Next.js the real
 * module throws when a server module is bundled for the browser; in unit
 * tests there is no browser bundle, so the import only needs to resolve.
 */
export {}
