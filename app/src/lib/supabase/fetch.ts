import 'server-only'

import { resilientFetch } from '@/lib/net/resilient-fetch'
import { stripQueries } from '@/lib/observability/error-reporting'
import { reportServerTrouble } from '@/lib/observability/server'
import { oneLine } from '@/lib/text'

/**
 * ── How a request to Supabase leaves the Worker (ADR-193) ──
 *
 * A request the network failed is tried again by one layer at most, and only when sending it twice changes nothing.
 * postgrest-js asks the database again itself for a read (GET, HEAD and OPTIONS: three more tries, after a 503 or a
 * 520 too, as `Retry-After` says), so a database read leaves here once a try: a second layer under it made 24 tries
 * of one read and held a page half a minute. Auth's and Storage's reads, which no library asks again, go through
 * `resilientFetch`. A write leaves once, since a connection lost after it left may have carried it out and a second
 * send could carry it out again (W-230); its failure reaches its caller, the log and the tracker. A caller whose write
 * is done once however often it is sent (a receipt that answers `repeat`, an upload that replaces its own bytes)
 * marks it `IDEMPOTENT` and it is tried again through `resilientFetch`; a database read marked too is still left to
 * postgrest-js alone, and the mark comes off before any request leaves.
 */

/** The mark a caller sets on a write that, sent twice, is done once (RFC 9110 §9.2.2). It never leaves the Worker. */
export const IDEMPOTENT = { header: 'x-uwu-idempotent', value: 'yes' } as const

const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])
/** Where PostgREST answers, whose reads postgrest-js asks again itself. */
const DATABASE_PATH = '/rest/v1/'
/**
 * A route as the log names it, never an id: four segments name a table, a function or a bucket (`/rest/v1/rpc/name`,
 * `/storage/v1/object/covers`); Auth's three name its endpoint, since its fourth may be an id (`/auth/v1/factors/{id}`).
 */
const ROUTE_SEGMENTS = 4
const AUTH_ROUTE_SEGMENTS = 3

/** The fetch both Supabase clients send with: `global.fetch` in `admin.ts` and `server.ts`. */
export const supabaseFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const unmarked = withoutMark(init)
  if (READS.has(method) && url.pathname.startsWith(DATABASE_PATH)) return fetch(input, unmarked ?? init)
  if (unmarked || READS.has(method)) return resilientFetch(input, unmarked ?? init)
  return sendOnce(input, init, method, url)
}) as typeof fetch

/** The request without its `IDEMPOTENT` mark, or null when it carries none and leaves as it came. */
function withoutMark(init: RequestInit | undefined): RequestInit | null {
  const headers = new Headers(init?.headers)
  if (headers.get(IDEMPOTENT.header) !== IDEMPOTENT.value) return null
  headers.delete(IDEMPOTENT.header)
  return { ...init, headers }
}

/** A write, sent once: a failure on the network goes back to its caller, told to the log and the tracker on its way. */
async function sendOnce(input: RequestInfo | URL, init: RequestInit | undefined, method: string, url: URL): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (error) {
    tellUnanswered(method, url, error)
    throw error
  }
}

function tellUnanswered(method: string, url: URL, error: unknown): void {
  const segments = url.pathname.split('/')
  const route = segments.slice(0, (segments[1] === 'auth' ? AUTH_ROUTE_SEGMENTS : ROUTE_SEGMENTS) + 1).join('/')
  const reason = error instanceof Error ? oneLine(stripQueries(error.message)) : 'no reason given'
  const line = `[supabase] ${method} ${route} was sent once and no answer came (${reason}): it may have been carried out`
  console.warn(line)
  reportServerTrouble('supabase.unanswered', line, 'warning', { method })
}
