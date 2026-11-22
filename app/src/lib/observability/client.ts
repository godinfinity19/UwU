import type { BrowserOptions } from '@sentry/nextjs'

import { isFromEarlierBuild } from '@/lib/stale-build'

/**
 * The browser's side of error reporting (ADR-130). The SDK is loaded only once reporting is started, so a page
 * whose deployment has no DSN carries none of it; `src/instrumentation-client.ts` starts it from the root layout's
 * meta tag, and every error boundary hands what it caught to `reportClientError`.
 */

type Sdk = typeof import('@sentry/nextjs')

let started: Promise<Sdk> | null = null

/** Starts reporting with these options, once; a failed load leaves reporting off. */
export function startClientReporting(options: BrowserOptions): void {
  if (started) return
  started = import('@sentry/nextjs').then((sdk) => {
    sdk.init(options)
    return sdk
  })
  started.catch(() => {
    started = null
  })
}

/** An error a boundary caught, reported when reporting is on; a page from an earlier build is not reported. */
export function reportClientError(error: unknown): void {
  if (!started || isFromEarlierBuild(error)) return
  void started.then((sdk) => sdk.captureException(error)).catch(() => undefined)
}
