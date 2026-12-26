import 'server-only'

import { keptOnItsHost } from '@/lib/database/door'
import { isDesignPreviewEnabled } from '@/lib/env'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { GaveUp, within } from '@/lib/net/within'
import { toldOfWrite } from '@/lib/status-cache/writes'

import { DATABASE_PATH, tellRefused, tellUnanswered, type Asked } from './telling'

/**
 * ── How a request to Supabase leaves the Worker (ADR-193) ──
 *
 * A request the network failed is tried again by one layer at most, and only when sending it twice changes nothing.
 * postgrest-js asks the database again itself for a read (GET, HEAD and OPTIONS: three more tries, after a 503 or a
 * 520 too, as `Retry-After` says), so a database read leaves here once a try: a second layer under it made 24 tries
 * of one read and held a page half a minute. Auth's and Storage's reads, which no library asks again, go through
 * `resilientFetch`. A write leaves once, since a connection lost after it left may have carried it out and a second
 * send could carry it out again (W-230). A caller whose write is done once however often it is sent (a receipt that
 * answers `repeat`, an upload that replaces its own bytes) marks it `IDEMPOTENT` and it is tried again through
 * `resilientFetch`; a database read marked too is still left to postgrest-js alone, and the mark comes off before any
 * request leaves.
 *
 * None is waited for without an end (W-250): an answer that has not begun by its limit is a failure, and nothing asks
 * again after one. A read leaves without its limit's signal, since a signal has Next send each of a page's identical
 * reads, which it otherwise joins into one (who is signed in is asked two to four times a page): given up on, such a
 * read is left to end by itself, and only its later tries are cancelled.
 *
 * A failure goes back to its caller, told to the log and the tracker on its way (`telling.ts`, ADR-203): once, when
 * the last of its tries has failed.
 *
 * Nothing leaves a design preview. The Deploy looks at the bundle it ships, which holds production's address, so a
 * form pressed there asked production's own sign-in for an account and a new password (`BUG-98`).
 */

/** The mark a caller sets on a write that, sent twice, is done once (RFC 9110 §9.2.2). It never leaves the Worker. */
export const IDEMPOTENT = { header: 'x-uwu-idempotent', value: 'yes' } as const

/**
 * How long an answer may take to begin. The database ends a statement of ours after 8 seconds, PostgREST waits up to
 * 10 for a connection to it, and Auth ends its own work after 10 (Supabase's "Timeouts" page, PostgREST's
 * `db-pool-acquisition-timeout`, supabase/auth's `MaxRequestDuration`; read 2026-12-22). A write is given longer than
 * all of that, so one is given up on, as something that may have happened, only when no answer is on its way any more.
 * A read that is cut has lost nothing but its answer, and a person is waiting for its page.
 */
const READ_LIMIT_MS = 10_000
const WRITE_LIMIT_MS = 20_000

const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** How postgrest-js marks a read it asks again, and the mark of its last try. */
const RETRY_HEADER = 'X-Retry-Count'
const LAST_RETRY = '3'
/** The answers postgrest-js asks a read again after. */
const ASKED_AGAIN_AFTER: ReadonlySet<number> = new Set([503, 520])

/** What a design preview is answered: a no that no library asks again after. */
const PREVIEW_REFUSAL = { code: 'preview', message: 'a design preview has no database behind it' } as const

async function send(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (isDesignPreviewEnabled()) return Response.json(PREVIEW_REFUSAL, { status: 403 })
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const unmarked = withoutMark(init)
  const asked: Asked = { method, url }
  if (READS.has(method)) {
    const read = unmarked ?? init
    if (url.pathname.startsWith(DATABASE_PATH)) return readDatabase(input, read, asked)
    return told(within(READ_LIMIT_MS, (limit) => resilientFetch(input, read, limit)), asked, 'every-try')
  }
  /* whoever keeps a copy of what was read hears of every write here, the one place all of them leave through */
  return toldOfWrite(method, url, init?.body, () =>
    unmarked
      ? told(within(WRITE_LIMIT_MS, (limit) => resilientFetch(input, endedBy(limit, unmarked))), asked, 'every-try')
      : told(within(WRITE_LIMIT_MS, (limit) => fetch(input, endedBy(limit, init))), asked, 'sent-once'),
  )
}

/** The fetch both Supabase clients send with: `global.fetch` in `admin.ts` and `server.ts`. */
export const supabaseFetch = keptOnItsHost(send as typeof fetch)

/** A request that its limit cancels, and its caller too when it brought a signal of its own. */
const endedBy = (limit: AbortSignal, init: RequestInit | undefined): RequestInit => ({
  ...init,
  signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit,
})

/** The request without its `IDEMPOTENT` mark, or null when it carries none and leaves as it came. */
function withoutMark(init: RequestInit | undefined): RequestInit | null {
  const headers = new Headers(init?.headers)
  if (headers.get(IDEMPOTENT.header) !== IDEMPOTENT.value) return null
  headers.delete(IDEMPOTENT.header)
  return { ...init, headers }
}

/** One of postgrest-js' tries of a read: a failure it asks again after is told only when it is the last. */
async function readDatabase(input: RequestInfo | URL, init: RequestInit | undefined, asked: Asked): Promise<Response> {
  const sending = within(READ_LIMIT_MS, () => fetch(input, init))
  if (new Headers(init?.headers).get(RETRY_HEADER) === LAST_RETRY) return told(sending, asked, 'every-try')
  let answer: Response
  try {
    answer = await sending
  } catch (error) {
    if (error instanceof GaveUp) tellUnanswered(asked, 'every-try', error)
    throw error
  }
  if (!ASKED_AGAIN_AFTER.has(answer.status)) await tellRefused(asked, answer)
  return answer
}

/** The answer of a request nothing sends again, or its failure, told on the way to its caller. */
async function told(sending: Promise<Response>, asked: Asked, how: Parameters<typeof tellUnanswered>[1]): Promise<Response> {
  let answer: Response
  try {
    answer = await sending
  } catch (error) {
    tellUnanswered(asked, how, error)
    throw error
  }
  await tellRefused(asked, answer)
  return answer
}
