import 'server-only'

import { captureException, captureMessage } from '@sentry/nextjs'

import { quietWindow, type Telling } from './quiet'

/**
 * The server's side of telling the error tracker about a failure it handled (W-199, ADR-130). The SDK sees only what
 * is thrown and never caught, and a send a platform refused is caught: while an Instagram upload failed three times
 * on 2026-12-16 and 17, a line in the Worker's log was its only trace (BUG-61). With no DSN there is no client and
 * nothing is sent; the tracker's `beforeSend` (`scrubEvent`) still cuts every address in a line at its query.
 *
 * A failure is told at the door it comes in by or where the work it ended is written, once, never at each step it
 * passes on its way (ADR-203). A line that ends nothing and that nobody feels is a note, `console.warn`.
 */

/** Where the server handled a failure a person still felt, each told as its own issue. */
export type ServerTroubleSite =
  | 'publish.refused'
  | 'publish.failed'
  | 'publish.cover'
  | 'publishing.setup'
  | 'publishing.account'
  | 'youtube.ownership'
  | 'youtube.link'
  | 'source.stretch'
  | 'source.whole'
  | 'engine-model.words'
  | 'entitlements.ledger'
  | 'entitlements.foreign'
  | 'entitlements.installs'
  | 'ops.hosting'
  | 'ops.agent'
  | 'vault.door'
  | 'ops.start'
  | 'ops.handover'
  | 'supabase.unanswered'
  | 'supabase.refused'
  | 'minute.failed'
  | 'run.failed'
  | 'run.unstored'
  | 'automation.job'
  | 'automation.source'
  | 'google-way.export'
  | 'account.erasure'
  | 'account.facts'
  | 'account.sign-in'
  | 'keys.rotation'
  | 'engine.stopped'
  | 'engine.door'
  | 'live.ticket'
  | 'auth.sign-in'
  | 'auth.setup'
  | 'app.setup'
  | 'writer.refused'
  | 'worker.binding'

/** Short words of our own that group a trouble (a platform, a kind): never a person's words, a name or an id. */
export type ServerTroubleTags = Readonly<Record<string, string>>

/** The kinds of trouble this isolate told the tracker of, each by the issue the tracker files it under. */
const tellingOf = quietWindow()

export type ServerTroubleOptions = {
  /** What was thrown, when a fault of ours was caught: an error's stack goes with the line, anything else's words in it. */
  readonly cause?: unknown
  /**
   * Told even within the ten minutes of its kind: only for what its caller hears of once and no more, as the database
   * names a server once (`missing-agents.ts`, `drain.ts`). Kept quiet, such a thing would never be told at all.
   */
  readonly everyTime?: true
  readonly now?: number
}

/**
 * A failure the server handled: its line written to the server's log every time, and told to the tracker in the same
 * words, grouped by where it happened and its tags. One kind is told once in ten minutes in an isolate, unless its
 * caller says it is heard of once (`everyTime`), and the next one told carries how many were kept quiet since (W-247).
 * Telling the tracker never stops the work it tells of.
 */
export function reportServerTrouble(
  where: ServerTroubleSite,
  line: string,
  level: 'error' | 'warning',
  tags: ServerTroubleTags = {},
  { cause, everyTime, now = Date.now() }: ServerTroubleOptions = {},
): void {
  const thrown = cause instanceof Error ? cause : undefined
  const told = cause === undefined || thrown ? line : `${line}: ${wordsOf(cause)}`
  writeLine(told, level, thrown)
  const fingerprint = ['trouble', where, ...Object.values(tags)]
  const telling: Telling = everyTime ? { tell: true, quieted: 0 } : tellingOf(JSON.stringify(fingerprint), now)
  if (!telling.tell) return
  const extra = {
    ...(thrown ? { line } : {}),
    ...(telling.quieted > 0 ? { quieted: telling.quieted } : {}),
  }
  const issue = { level, tags: { where, ...tags }, fingerprint, ...(Object.keys(extra).length > 0 ? { extra } : {}) }
  try {
    if (thrown) captureException(thrown, issue)
    else captureMessage(told, issue)
  } catch {
    // the tracker is told as best it can be; a failure to tell it is not the publication's
  }
}

function writeLine(line: string, level: 'error' | 'warning', thrown: Error | undefined): void {
  const write = level === 'error' ? console.error : console.warn
  if (thrown) write(line, thrown)
  else write(line)
}

/** What a thrown value that is no `Error` says of itself: a database error is a plain object, whose `details` quote a row. */
function wordsOf(thrown: unknown): string {
  if (typeof thrown !== 'object' || thrown === null || !('message' in thrown)) return String(thrown)
  const code = 'code' in thrown && thrown.code ? `${String(thrown.code)} ` : ''
  return `${code}${String(thrown.message)}`
}
