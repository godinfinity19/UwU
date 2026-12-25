import { servedBy } from '@/lib/served-by'

/**
 * The server errors Next catches itself (a Server Component, a route handler, a server action, the middleware)
 * reach the error tracker through this hook (ADR-130). With no DSN there is no client and this reports nothing.
 */
export { captureRequestError as onRequestError } from '@sentry/nextjs'

/**
 * Starts the tracker's client on our own server. Next calls this once for the app and once inside the middleware's
 * sandbox, whose SDK is another build of the same package. On the Worker the client is made by `withSentry` in
 * `worker/index.ts`, from the same options, so nothing is loaded for it there.
 */
export async function register(): Promise<void> {
  if (servedBy() !== 'ovh') return
  const { errorReportingSettings } = await import('@/lib/env')
  // nosemgrep: no-raw-process-env — Next writes its own word in here at build time, which leaves the other runtime's SDK out of each bundle
  if (process.env.NEXT_RUNTIME === 'edge') {
    const { startEdgeReporting } = await import('@/lib/observability/edge-reporting')
    startEdgeReporting(errorReportingSettings())
  } else {
    const { startNodeReporting } = await import('@/lib/observability/node-reporting')
    startNodeReporting(errorReportingSettings())
  }
}
