/**
 * Resilient server-side fetch for Supabase (and any upstream).
 *
 * Retries transient network/upstream blips with exponential backoff while
 * remaining 100% compatible with both Cloudflare Workers (workerd) and Node 20.
 *
 * Server-only. Never import from client components.
 */

const NON_TRANSIENT_CODES = new Set(['ERR_INVALID_URL', 'ABORT_ERR'])

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const e = error as { code?: string; name?: string; cause?: { code?: string } }
  if (e.name === 'AbortError') return 'ABORT_ERR'
  return e.cause?.code ?? e.code
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * fetch with retry-on-transient-error.
 * Cast to the DOM `fetch` type so it drops into `@supabase/ssr`'s `global.fetch`.
 */
export const resilientFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const attempts = 6
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fetch(input, init)
    } catch (error) {
      lastError = error
      const code = errorCode(error)
      // Retry network/DNS blips ("fetch failed" often has no code); bail on clear
      // client errors (bad URL, caller abort).
      if (code && NON_TRANSIENT_CODES.has(code)) throw error
      await delay(Math.min(2000, 250 * 2 ** attempt))
    }
  }
  throw lastError
}) as typeof fetch

