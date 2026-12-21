import 'server-only'

import { captureMessage } from '@sentry/nextjs'

import { quietWindow } from './quiet'

/**
 * The server's side of telling the error tracker about a failure it handled (W-199, ADR-130). The SDK sees only what
 * is thrown and never caught, and a send a platform refused is caught: while an Instagram upload failed three times
 * on 2026-12-16 and 17, a line in the Worker's log was its only trace (BUG-61). With no DSN there is no client and
 * nothing is sent; the tracker's `beforeSend` (`scrubEvent`) still cuts every address in a line at its query.
 */

/** Where the server handled a failure a person still felt, each told as its own issue. */
export type ServerTroubleSite =
  | 'publish.refused'
  | 'youtube.ownership'
  | 'source.stretch'
  | 'engine-model.words'
  | 'entitlements.ledger'
  | 'entitlements.foreign'
  | 'ops.hosting'
  | 'ops.start'
  | 'ops.handover'
  | 'supabase.unanswered'
  | 'account.erasure'

/** Short words of our own that group a trouble (a platform, a kind): never a person's words, a name or an id. */
export type ServerTroubleTags = Readonly<Record<string, string>>

/** The kinds of trouble this isolate told the tracker of, each by the issue the tracker files it under. */
const tellingOf = quietWindow()

/**
 * A failure the server handled, told to the tracker in the server log's own line and grouped by where it happened and
 * its tags. One kind is told once in ten minutes in an isolate, and the next one told carries how many were kept quiet
 * since (W-247): the line is in the server's log every time, and telling the tracker never stops the work it tells of.
 */
export function reportServerTrouble(
  where: ServerTroubleSite,
  line: string,
  level: 'error' | 'warning',
  tags: ServerTroubleTags = {},
  now: number = Date.now(),
): void {
  const fingerprint = ['trouble', where, ...Object.values(tags)]
  const telling = tellingOf(JSON.stringify(fingerprint), now)
  if (!telling.tell) return
  const quieted = telling.quieted > 0 ? { extra: { quieted: telling.quieted } } : {}
  try {
    captureMessage(line, { level, tags: { where, ...tags }, fingerprint, ...quieted })
  } catch {
    // the tracker is told as best it can be; a failure to tell it is not the publication's
  }
}
