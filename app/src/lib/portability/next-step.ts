import type { PortabilityExportRow, PortabilityGrantRow } from '@/types/db';

import { DAY_MS, dataEndMs, iso, LOOK_LATEST_MS, LOOK_SOONEST_MS, TRIES_MAX } from './limits';

/**
 * ── What to do next for a video that waits for its person's export ───────────
 *
 * Google makes one archive of all of a channel's public videos, at most one a day, in minutes or in days. So a video
 * that is asked for uses the archive there is, or waits for the next. This decides which, from the record and the
 * hour alone: it calls nobody and keeps nothing (`transitions.ts` folds what Google answered back into the record).
 * Asked again whenever a video waits, it never loops: every wait has its hour, and an export that cannot be had is
 * given up with a word (its sentence is `google.why.<word>`).
 */

/** Why a video will not come this way, as a word for a sentence to be written from. */
export type GiveUpWord = 'grant-ended' | 'export-failed' | 'export-cancelled';

export type NextStep =
  /** nothing to do before `until` */
  | { readonly kind: 'wait'; readonly until: string }
  /** ask Google for an export: the first, the next, or one it said was too soon */
  | { readonly kind: 'start' }
  /** ask Google how the export is */
  | { readonly kind: 'ask' }
  /** ask Google to try the failed export again */
  | { readonly kind: 'retry' }
  /** ask Google how the finished export is, which gives it fresh addresses */
  | { readonly kind: 'renew' }
  /** read the video from the export's addresses, which end at `until` */
  | { readonly kind: 'use'; readonly until: string }
  /** tell the person; `again` is when an export may next be asked for, null when only a new consent helps */
  | { readonly kind: 'give-up'; readonly word: GiveUpWord; readonly again: string | null };

export type Waiting = {
  readonly grant: Pick<PortabilityGrantRow, 'grant_ends_at'>;
  /** the export that answers this video (`readExportFor`); null before the grant's first */
  readonly record: PortabilityExportRow | null;
  /** when the video was made public: an export asked for before that does not hold it */
  readonly videoPublicAt: string;
  readonly nowMs: number;
};

const hasCome = (instant: string | null, nowMs: number): boolean => instant !== null && Date.parse(instant) <= nowMs;

/** Whether Google still honours a grant, as its last answer said. */
export const holds = (grant: Waiting['grant'], nowMs: number): boolean => !hasCome(grant.grant_ends_at, nowMs);

export function nextStep({ grant, record, videoPublicAt, nowMs }: Waiting): NextStep {
  if (!holds(grant, nowMs)) return { kind: 'give-up', word: 'grant-ended', again: null };
  if (record === null) return { kind: 'start' };
  const usable = serves(record, videoPublicAt, nowMs);
  if (usable && record.addresses_end_at !== null && !hasCome(record.addresses_end_at, nowMs)) return { kind: 'use', until: record.addresses_end_at };
  if (record.held_until !== null && !hasCome(record.held_until, nowMs)) return { kind: 'wait', until: record.held_until };

  switch (record.state) {
    case 'asked':
      return startFrom(record.next_start_at, nowMs);
    case 'in-progress':
      return look(record, nowMs);
    case 'complete':
      return usable ? { kind: 'renew' } : startFrom(record.next_start_at, nowMs);
    case 'failed':
      // Google tries again only what it made a job of
      return record.job_id !== null && record.tries < TRIES_MAX ? { kind: 'retry' } : rest(record, 'export-failed', nowMs);
    case 'cancelled':
      return rest(record, 'export-cancelled', nowMs);
  }
}

/** Whether a finished export is the one to take this video from: it was asked for after the video was public, and Google still keeps it. */
export function serves(record: PortabilityExportRow, videoPublicAt: string, nowMs: number): boolean {
  if (record.state !== 'complete' || record.job_at === null) return false;
  return Date.parse(videoPublicAt) <= Date.parse(record.asked_at) && nowMs < dataEndMs(record.job_at);
}

const startFrom = (instant: string, nowMs: number): NextStep => (hasCome(instant, nowMs) ? { kind: 'start' } : { kind: 'wait', until: instant });

/** A look comes a quarter of the export's age after the last one, so a short export is found soon and a long one is not asked about all day. */
function look(record: PortabilityExportRow, nowMs: number): NextStep {
  const startedMs = Date.parse(record.job_at ?? record.asked_at);
  const lookedMs = record.checked_at === null ? startedMs : Date.parse(record.checked_at);
  // whole milliseconds: an instant is written without its fraction, and a look due after what was written waits again
  const quarterMs = Math.ceil((lookedMs - startedMs) / 4);
  const dueMs = lookedMs + Math.min(Math.max(quarterMs, LOOK_SOONEST_MS), LOOK_LATEST_MS);
  return dueMs <= nowMs ? { kind: 'ask' } : { kind: 'wait', until: iso(dueMs) };
}

/**
 * An export that is over without an archive is given up for a day, so whoever waited is told: Google's own 24 hours,
 * counted from the start, may have passed long before a slow export failed, and starting at once would never end.
 */
function rest(record: PortabilityExportRow, word: GiveUpWord, nowMs: number): NextStep {
  const again = iso(Math.max(Date.parse(record.next_start_at), Date.parse(record.checked_at ?? record.asked_at) + DAY_MS));
  return hasCome(again, nowMs) ? { kind: 'start' } : { kind: 'give-up', word, again };
}
