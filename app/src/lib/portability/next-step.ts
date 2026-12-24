import type { PortabilityExportRow, PortabilityGrantRow } from '@/types/db';

import { DAY_MS, dataEndMs, iso, LOOK_LATEST_MS, LOOK_SOONEST_MS, TRIES_MAX } from './limits';

/**
 * ── What to do next for a video that waits for its person's export ───────────
 *
 * Google makes one archive of all of a channel's public videos, at most one a day, in minutes or in days. So a video
 * that is asked for uses the archive there is, or waits for the next. This decides which, from the record and the
 * hour alone: it calls nobody and keeps nothing (`transitions.ts` folds what Google answered back into the record).
 * Asked again whenever a video waits, it never loops: every wait has its hour, and an export that cannot be had is
 * given up with a word. Not here yet: nothing calls it, and the words have no sentence in either language.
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
  /** the grant's latest export; null before its first */
  readonly last: PortabilityExportRow | null;
  /** when the video was made public: an export asked for before that does not hold it */
  readonly videoPublicAt: string;
  readonly nowMs: number;
};

const hasCome = (instant: string | null, nowMs: number): boolean => instant !== null && Date.parse(instant) <= nowMs;

export function nextStep({ grant, last, videoPublicAt, nowMs }: Waiting): NextStep {
  if (hasCome(grant.grant_ends_at, nowMs)) return { kind: 'give-up', word: 'grant-ended', again: null };
  if (last === null) return { kind: 'start' };
  const serves = last.state === 'complete' && holdsVideo(last, videoPublicAt) && !isDataGone(last, nowMs);
  if (serves && last.addresses_end_at !== null && !hasCome(last.addresses_end_at, nowMs)) return { kind: 'use', until: last.addresses_end_at };
  if (last.held_until !== null && !hasCome(last.held_until, nowMs)) return { kind: 'wait', until: last.held_until };

  switch (last.state) {
    case 'asked':
      return startFrom(last.next_start_at, nowMs);
    case 'in-progress':
      return look(last, nowMs);
    case 'complete':
      return serves ? { kind: 'renew' } : startFrom(last.next_start_at, nowMs);
    case 'failed':
      // Google tries again only what it made a job of
      return last.job_id !== null && last.tries < TRIES_MAX ? { kind: 'retry' } : rest(last, 'export-failed', nowMs);
    case 'cancelled':
      return rest(last, 'export-cancelled', nowMs);
  }
}

const holdsVideo = (last: PortabilityExportRow, videoPublicAt: string): boolean => Date.parse(videoPublicAt) <= Date.parse(last.asked_at);

const isDataGone = (last: PortabilityExportRow, nowMs: number): boolean => last.job_at === null || dataEndMs(last.job_at) <= nowMs;

const startFrom = (instant: string, nowMs: number): NextStep => (hasCome(instant, nowMs) ? { kind: 'start' } : { kind: 'wait', until: instant });

/** A look comes a quarter of the export's age after the last one, so a short export is found soon and a long one is not asked about all day. */
function look(last: PortabilityExportRow, nowMs: number): NextStep {
  const startedMs = Date.parse(last.job_at ?? last.asked_at);
  const lookedMs = last.checked_at === null ? startedMs : Date.parse(last.checked_at);
  // whole milliseconds: an instant is written without its fraction, and a look due after what was written waits again
  const quarterMs = Math.ceil((lookedMs - startedMs) / 4);
  const dueMs = lookedMs + Math.min(Math.max(quarterMs, LOOK_SOONEST_MS), LOOK_LATEST_MS);
  return dueMs <= nowMs ? { kind: 'ask' } : { kind: 'wait', until: iso(dueMs) };
}

/**
 * An export that is over without an archive is given up for a day, so whoever waited is told: Google's own 24 hours,
 * counted from the start, may have passed long before a slow export failed, and starting at once would never end.
 */
function rest(last: PortabilityExportRow, word: GiveUpWord, nowMs: number): NextStep {
  const again = iso(Math.max(Date.parse(last.next_start_at), Date.parse(last.checked_at ?? last.asked_at) + DAY_MS));
  return hasCome(again, nowMs) ? { kind: 'start' } : { kind: 'give-up', word, again };
}
