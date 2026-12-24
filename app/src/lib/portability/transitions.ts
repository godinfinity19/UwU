import type { PortabilityExportRow } from '@/types/db';

import { ADDRESSES_LAST_MS, BETWEEN_EXPORTS_MS, dataEndMs, iso, JOB_LASTS_MS, MINUTE_MS } from './limits';
import type { NextStep } from './next-step';

/**
 * ── What an export's record becomes ──────────────────────────────────────────
 *
 * Each thing that can happen to an export, folded into the columns it changes: a worker takes its turn to call
 * Google, Google starts it, says it is too soon, or says how it is. Pure, so `nextStep` can be followed through a
 * whole export with no Google and no database; `exports.ts` writes what these answer.
 */

/** What Google said of an export: its state, and its signed addresses once it is complete. */
export type ExportAnswer = { readonly state: 'in-progress' | 'complete' | 'failed' | 'cancelled'; readonly urls: readonly string[] };

/** The steps that call Google. */
export type Call = Extract<NextStep['kind'], 'start' | 'ask' | 'retry' | 'renew'>;

export type ExportChange = Partial<Omit<PortabilityExportRow, 'id' | 'org_id' | 'grant_id' | 'created_at' | 'updated_at'>>;

/** Longer than any call to Google waits, so a turn ends by itself only when its worker is gone. */
const TURN_MS = 5 * MINUTE_MS;

/** A worker's turn to call Google. A try is counted here, before its answer: one whose answer was lost was a try. */
export function taken(call: Call, record: Pick<PortabilityExportRow, 'tries' | 'held_until'>, nowMs: number): ExportChange & { readonly held_until: string } {
  const held_until = iso(nowMs + TURN_MS);
  // Every answer closes its turn. One still on the row means an ask was never answered: Google may hold its job, which
  // lacks what was made public since, so that ask's hour stays the one videos are measured against.
  if (call === 'start') return record.held_until === null ? { held_until, asked_at: iso(nowMs) } : { held_until };
  return call === 'retry' ? { held_until, tries: record.tries + 1 } : { held_until };
}

/** Google made a job of it: a first start, which the next export's day is counted from, or a failed one's new try. */
export function started(last: PortabilityExportRow, jobId: string, nowMs: number): ExportChange {
  const running = { state: 'in-progress', job_id: jobId, job_at: iso(nowMs), checked_at: null, held_until: null } as const;
  return last.state === 'asked' ? { ...running, next_start_at: iso(nowMs + BETWEEN_EXPORTS_MS) } : running;
}

/**
 * Google refused to start one before `againMs`. Its rule is a day between two, so a later instant, or one that could
 * not be read, waits a day and no more; an instant already past still waits a turn's length.
 */
export function tooSoon(againMs: number, nowMs: number): ExportChange {
  const latestMs = nowMs + BETWEEN_EXPORTS_MS;
  const namedMs = Number.isNaN(againMs) ? latestMs : Math.min(againMs, latestMs);
  return { next_start_at: iso(Math.max(namedMs, nowMs + TURN_MS)), held_until: null };
}

/** Google said how it is. The addresses themselves are not here: whoever writes the record seals them. */
export function answered(last: PortabilityExportRow, answer: ExportAnswer, nowMs: number): ExportChange & { readonly state: ExportAnswer['state'] } {
  const jobAt = last.job_at ?? last.asked_at;
  const state = settledState(answer, nowMs - Date.parse(jobAt));
  const addresses_end_at = state === 'complete' ? iso(Math.min(nowMs + ADDRESSES_LAST_MS, dataEndMs(jobAt))) : null;
  return { state, checked_at: iso(nowMs), held_until: null, addresses_end_at };
}

/** An export with no address to read, or still running past the most Google says one takes, has failed whatever it is called. */
function settledState({ state, urls }: ExportAnswer, ageMs: number): ExportAnswer['state'] {
  if (state === 'complete' && urls.length === 0) return 'failed';
  return state === 'in-progress' && ageMs >= JOB_LASTS_MS ? 'failed' : state;
}
