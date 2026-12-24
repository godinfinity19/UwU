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

/**
 * Where a page handled a failure a person still felt, each told as its own issue: a run its page could not read
 * (`clips.follow`, a warning, since the follow reads again by itself), a clip whose send was answered only when sent
 * again (`publish.retried`, a warning), a clip that got no answer at all (`publish.send`), a search for a file's
 * video, or a video of an archive, that got no answer (`source.find`, `source.takeout`), what waits for Google that
 * could not be read (`google.read`, a warning, since it is read again) and an end of Google's permission that got no
 * answer (`google.stop`).
 */
const TROUBLE_LEVEL = {
  'clips.follow': 'warning',
  'publish.retried': 'warning',
  'publish.send': 'error',
  'source.find': 'error',
  'source.takeout': 'error',
  'google.read': 'warning',
  'google.stop': 'error',
} as const

export type TroubleSite = keyof typeof TROUBLE_LEVEL

/** What goes with a trouble: counts and flags, never a word a person wrote or a name. */
export type TroubleFacts = Readonly<Record<string, string | number | boolean>>

/** How long one kind of trouble is told once: a page that keeps failing the same way says so once in ten minutes. */
export const TROUBLE_QUIET_MS = 10 * 60_000

/** When each kind of trouble (a site and what was thrown) was last told by this page. */
const lastTold = new Map<string, number>()

/**
 * A failure a page handled and a person still felt, told to the error tracker (ADR-169). The SDK sees only what is
 * thrown and never caught, and these are caught: a run's card that could not be read stood still for three hours and
 * a publish that got no answer said so on the page, and neither left an event (ISSUES `BUG-58`, `BUG-59`). Grouped by
 * where it happened and what was thrown; one kind told once in `TROUBLE_QUIET_MS`, since the SDK's own dedupe
 * compares an event with the one before it only.
 */
export function reportTrouble(where: TroubleSite, error: unknown, facts: TroubleFacts = {}, now: number = Date.now()): void {
  if (!started || isFromEarlierBuild(error)) return
  const thrown = error instanceof Error ? error.name : typeof error
  const kind = `${where} ${thrown}`
  const last = lastTold.get(kind)
  if (last !== undefined && now - last < TROUBLE_QUIET_MS) return
  lastTold.set(kind, now)
  const context = { level: TROUBLE_LEVEL[where], tags: { where }, extra: { ...facts }, fingerprint: ['trouble', where, thrown] }
  void started.then((sdk) => sdk.captureException(error, context)).catch(() => undefined)
}
