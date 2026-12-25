/**
 * A server-side fetch that tries a request again after the network failed it:
 * six tries, 250 ms doubling to 2 s between them, on workerd and Node alike.
 *
 * Send through it only a request that may be sent twice: a read, or a write
 * that is done once however often it is sent (RFC 9110 §9.2.2). A connection
 * lost after a write left may have carried it out, and nothing here can tell,
 * so each caller decides per request: `requestEngine`'s `idempotent`,
 * `supabaseFetch`'s `IDEMPOTENT` (ADR-193, W-230).
 *
 * A try after the first leaves with a signal, the caller's or one of its own.
 * Next hands a page's read the answer of an identical one the page has asked
 * already, a failed one included, so tries that look the same were never sent;
 * a signal is how a request says it is not to be joined to another
 * (`next/dist/server/lib/dedupe-fetch`, BUG-73).
 *
 * Server-only. Never import from client components.
 */

import { INSIDE_ADDRESS_CODE } from './private-address'

const NON_TRANSIENT_CODES = new Set(['ERR_INVALID_URL', 'ABORT_ERR', INSIDE_ADDRESS_CODE])

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const e = error as { code?: string; name?: string; cause?: { code?: string } }
  if (e.name === 'AbortError') return 'ABORT_ERR'
  return e.cause?.code ?? e.code
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * fetch with retry-on-transient-error.
 *
 * It stops as soon as the caller's own signal has fired (its time limit, or it
 * left): every further try would be refused before it is sent, and waiting
 * between such tries only kept the caller for seconds past the limit it set.
 * A time limit fires as a `TimeoutError`, which carries no code this list names.
 * `until` is such a limit for a read a page may join to another: every try but
 * the first carries it.
 */
export async function resilientFetch(input: RequestInfo | URL, init?: RequestInit, until?: AbortSignal): Promise<Response> {
  const attempts = 6
  const again: RequestInit = { ...init, signal: init?.signal ?? until ?? new AbortController().signal }
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fetch(input, attempt === 0 ? init : again)
    } catch (error) {
      lastError = error
      const code = errorCode(error)
      // Retry network/DNS blips ("fetch failed" often has no code); bail on clear
      // client errors (bad URL, caller abort).
      if (code && NON_TRANSIENT_CODES.has(code)) throw error
      if (init?.signal?.aborted) throw error
      // no wait after the last try: nothing follows it
      if (attempt < attempts - 1) await delay(Math.min(2000, 250 * 2 ** attempt))
    }
  }
  throw lastError
}

