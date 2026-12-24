import 'server-only'

import { getEncryptionKey } from '@/lib/env'
import { ENGINE_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit'
import { partOf } from '@/lib/net/byte-range'
import { UNINDEXED } from '@/lib/seo/crawlers'
import { oneLine } from '@/lib/text'

import type { FetchAsk } from './clip-fetch'
import { verifyCoverTicket } from './cover-ticket'
import { imageTypeOf } from './images'
import { readKeptCover } from './kept-covers'

/**
 * ── A kept cover fetched by Instagram ──
 *
 * The answer at the address `clip-address.ts` makes for a cover: no session, the ticket in its query being the whole of
 * the right to it. A ticket that is not a cover's, or is spent, and a cover that is gone or no JPEG, is a 404 that says
 * nothing. It is read whole from storage (at most 390 KB) and handed out as `clip-fetch.ts` hands a clip: the whole, a
 * `Range`'s part with 206 (Meta asks `bytes=0-0` first), or the headers alone to a HEAD.
 */

const NO_STORE = 'private, no-store'
/** As a clip's: Meta fetches what it was handed once or twice, after its two small first asks. */
const FETCHES: RateLimitPolicy = { limit: 10, windowMs: 10 * 60_000 }

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

export async function answerCoverFetch(method: 'GET' | 'HEAD', ticket: string | null, ask: FetchAsk, now: number = Date.now()): Promise<Response> {
  const claims = ticket ? await verifyCoverTicket(new Uint8Array(getEncryptionKey()), ticket, now) : null
  if (!claims) return answer(404)
  if (!(await withinLimits(`cover-fetch:${claims.publicationId}`, FETCHES, sharedLimiter(ENGINE_LIMITER)))) return answer(429)
  const bytes = await readKeptCover(claims.orgId, claims.publicationId)
  if (!bytes || imageTypeOf(bytes) !== 'image/jpeg') return answer(404)

  console.warn(`[publishing] the cover of publication ${claims.publicationId} is fetched (${method}) by ${ask.userAgent ? oneLine(ask.userAgent).slice(0, 160) : 'an agent that named none'}`)
  const headers = new Headers({ 'Content-Type': 'image/jpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': NO_STORE, 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': UNINDEXED })
  const asked = partOf(ask.range, bytes.length)
  if (asked === null) {
    headers.set('Content-Range', `bytes */${bytes.length}`)
    return new Response(null, { status: 416, headers })
  }
  const part = asked === 'whole' ? { start: 0, end: bytes.length - 1 } : asked
  const body = bytes.slice(part.start, part.end + 1)
  headers.set('Content-Length', String(body.length))
  if (asked !== 'whole') headers.set('Content-Range', `bytes ${part.start}-${part.end}/${bytes.length}`)
  return new Response(method === 'HEAD' ? null : body, { status: asked === 'whole' ? 200 : 206, headers })
}
