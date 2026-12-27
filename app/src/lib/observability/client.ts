import type { BrowserOptions } from '@sentry/nextjs'

import { isFromEarlierBuild } from '@/lib/stale-build'

import { quietWindow } from './quiet'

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
 * (`clips.follow`, a warning, since the follow reads again by itself), a run's publishing it could not read or ask to
 * move (`publishing.follow`, a warning for the same reason), what a publish window reads of its accounts that got no
 * answer (`publish.facts`, a warning: opened again, it asks again), an ask of the editor's that got none (`editor.ask`,
 * a warning: the person is told and may ask again), a read of an engine's own workflows or of a channel's videos that
 * got none (`engine.workflows`, `channel.videos`, warnings for the same reason), a clip whose send was answered only
 * when sent again (`publish.retried`, a warning), a clip that got no answer at all (`publish.send`), an account's
 * erasure, the plan before it, or a review's end that got none (`platform.unanswered`, on the platform page: what was
 * asked may have been done), a search for a file's video, whose video a link names, whether a file is the chosen video,
 * or a video of an archive, that got no answer (`source.find`, `source.link`, `source.check`, `source.takeout`), what
 * waits for Google that could not be read (`google.read`, a warning, since it is read again), an end of Google's
 * permission that got no answer (`google.stop`), and any other server action of a workflow page whose request never
 * came back (`action.unanswered`).
 */
const TROUBLE_LEVEL = {
  'clips.follow': 'warning',
  'publishing.follow': 'warning',
  'publish.facts': 'warning',
  'editor.ask': 'warning',
  'engine.workflows': 'warning',
  'channel.videos': 'warning',
  'publish.retried': 'warning',
  'publish.send': 'error',
  'platform.unanswered': 'error',
  'source.find': 'error',
  'source.link': 'error',
  'source.check': 'error',
  'source.takeout': 'error',
  'google.read': 'warning',
  'google.stop': 'error',
  'action.unanswered': 'error',
} as const

export type TroubleSite = keyof typeof TROUBLE_LEVEL

/** What goes with a trouble: counts and flags, never a word a person wrote or a name. */
export type TroubleFacts = Readonly<Record<string, string | number | boolean>>

/** The kinds of trouble (a site and what was thrown) this page told the tracker of. */
const tellingOf = quietWindow()

/**
 * A failure a page handled and a person still felt, told to the error tracker (ADR-169). The SDK sees only what is
 * thrown and never caught, and these are caught: a run's card that could not be read stood still for three hours and
 * a publish that got no answer said so on the page, and neither left an event (ISSUES `BUG-58`, `BUG-59`). Grouped by
 * where it happened and what was thrown, and one kind told once in ten minutes with how many were kept quiet since
 * (`quiet.ts`).
 */
export function reportTrouble(where: TroubleSite, error: unknown, facts: TroubleFacts = {}, now: number = Date.now()): void {
  if (!started || isFromEarlierBuild(error)) return
  const thrown = error instanceof Error ? error.name : typeof error
  const fingerprint = ['trouble', where, thrown]
  const telling = tellingOf(JSON.stringify(fingerprint), now)
  if (!telling.tell) return
  const extra = telling.quieted > 0 ? { ...facts, quieted: telling.quieted } : { ...facts }
  const context = { level: TROUBLE_LEVEL[where], tags: { where }, extra, fingerprint }
  void started.then((sdk) => sdk.captureException(error, context)).catch(() => undefined)
}
