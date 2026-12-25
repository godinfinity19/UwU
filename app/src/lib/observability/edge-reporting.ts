import { init } from '@sentry/nextjs'

import { ownServerReportingOptions } from './error-reporting'

/**
 * The error tracker of the middleware on our own server. Next runs it in a sandbox with globals of its own, so the
 * client of the app (`node-reporting.ts`) is not there and a session the database did not refresh would go untold.
 * The SDK's defaults for that sandbox are the Worker's own.
 */
export function startEdgeReporting(settings: {
  dsn?: unknown
  environment?: unknown
  release?: unknown
}): void {
  const options = ownServerReportingOptions(settings)
  if (options) init(options)
}
