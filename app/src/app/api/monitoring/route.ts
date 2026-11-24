import { createSentryTunnelRoute } from '@sentry/nextjs/tunnel'

import { errorReportingSettings } from '@/lib/env'
import { readCappedBytes } from '@/lib/net/capped-body'
import { readDsn } from '@/lib/observability/error-reporting'

/**
 * The largest report passed on: the tracker's own ceiling for one event, decompressed (its "Size Limits" page),
 * which the browser's reports never come near, since it sends one error at a time, uncompressed, and never a replay,
 * an attachment, a profile or a session (ADR-130). Anyone may post here, so a larger body is refused before the
 * isolate holds it or the tracker is asked: it can only be a report the tracker would drop, or not a report at all.
 */
const REPORT_MAX_BYTES = 1024 * 1024
const TOO_LARGE = 413

/**
 * The headers that carry a visitor's address. Cloudflare writes `cf-connecting-ip` on every request, and the SDK's
 * handler passes the first of these it finds to the tracker as `X-Sentry-Forwarded-For`, from which the tracker
 * reads a city (ISSUES `ME-178`). The rest are dropped too, so that a change in which one the SDK reads cannot bring
 * the address back (`forwarded.test.ts` reads what leaves).
 */
const VISITOR_ADDRESS_HEADERS = [
  'cf-connecting-ip',
  'cf-connecting-ipv6',
  'cf-pseudo-ipv4',
  'true-client-ip',
  'x-forwarded-for',
  'x-real-ip',
  'x-client-ip',
  'x-vercel-forwarded-for',
  'forwarded',
] as const

/**
 * The same request with the body already read, without the headers that say who sent it from where. Built from its
 * parts: on workerd, OpenNext's `Request` reads a request given as `input` as an address and throws
 * (`forwarded.test.ts`).
 */
function withoutVisitorAddress(request: Request, body: Uint8Array): Request {
  const headers = new Headers(request.headers)
  for (const name of VISITOR_ADDRESS_HEADERS) headers.delete(name)
  return new Request(request.url, { method: request.method, headers, body })
}

/**
 * The browser's error reports, sent on to the error tracker (ADR-130). The page posts to its own origin (CSP
 * `connect-src 'self'`, and no blocker drops a first-party request); the SDK's handler sends on the envelope, the
 * browser's name (`user-agent` and its client hints) and the page's origin, never its cookies, never a query (the
 * SDK posts with `referrerPolicy: 'strict-origin'`), and only for this deployment's DSN (any other answers 403).
 * The visitor's address is taken off first, and a body past `REPORT_MAX_BYTES`, declared or streamed, or one cut off
 * before its end, is refused unread. Where the deployment has no DSN the route does not exist: reporting is off, so
 * there is nothing to forward to.
 */
export async function POST(request: Request): Promise<Response> {
  const dsn = readDsn(errorReportingSettings().dsn)
  if (!dsn) return new Response(null, { status: 404 })
  const body = await readCappedBytes(request, REPORT_MAX_BYTES)
  if (!body) return new Response(null, { status: TOO_LARGE })
  return createSentryTunnelRoute({ allowedDsns: [dsn] }).POST(withoutVisitorAddress(request, body))
}
