import { createSentryTunnelRoute } from '@sentry/nextjs/tunnel'

import { errorReportingSettings } from '@/lib/env'
import { readDsn } from '@/lib/observability/error-reporting'

/**
 * The browser's error reports, sent on to the error tracker (ADR-130). The page posts to its own origin (CSP
 * `connect-src 'self'`, and no blocker drops a first-party request); the SDK's handler forwards the envelope alone,
 * never the request's cookies or headers, and only for this deployment's DSN (any other answers 403). Where the
 * deployment has no DSN the route does not exist: reporting is off, so there is nothing to forward to.
 */
export async function POST(request: Request): Promise<Response> {
  const dsn = readDsn(errorReportingSettings().dsn)
  if (!dsn) return new Response(null, { status: 404 })
  return createSentryTunnelRoute({ allowedDsns: [dsn] }).POST(request)
}
