import 'server-only'

import { captureMessage } from '@sentry/nextjs'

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
  | 'supabase.unanswered'

/** Short words of our own that group a trouble (a platform, a kind): never a person's words, a name or an id. */
export type ServerTroubleTags = Readonly<Record<string, string>>

/**
 * A failure the server handled, told to the tracker in the server log's own line and grouped by where it happened and
 * its tags. Telling the tracker never stops the work it tells about: the line is in the server's log either way.
 */
export function reportServerTrouble(where: ServerTroubleSite, line: string, level: 'error' | 'warning', tags: ServerTroubleTags = {}): void {
  try {
    captureMessage(line, { level, tags: { where, ...tags }, fingerprint: ['trouble', where, ...Object.values(tags)] })
  } catch {
    // the tracker is told as best it can be; a failure to tell it is not the publication's
  }
}
