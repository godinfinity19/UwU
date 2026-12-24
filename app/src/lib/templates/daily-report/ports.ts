import type { Report } from './compose';
import type { Destination } from './settings';

/**
 * ── What the daily report asks of the world: a journal and a destination ────
 *
 * The journal holds one run for each day an install reports on to one destination, whatever became of it, and is the
 * run history a person reads. The destination takes a report under the run's key and gives a receipt for it.
 */

/** The destination's own proof that it holds a report. */
export type Receipt = { readonly id: string; readonly at: number };

export type RunState =
  | { readonly kind: 'sending' }
  | { readonly kind: 'delivered'; readonly receipt: Receipt }
  /** the destination said no, so it holds nothing */
  | { readonly kind: 'refused' }
  /** nobody knows whether the destination holds it: it is asked, and never sent to again on a guess */
  | { readonly kind: 'unknown' };

export type ReportRun = {
  /** the intent this run is the one answer to, and the key the destination knows the report by */
  readonly key: string;
  readonly org: string;
  readonly install: string;
  /** the digest of the release that ran */
  readonly release: string;
  readonly day: string;
  readonly destination: Destination;
  /** the SHA-256 of the text sent */
  readonly report: string;
  readonly state: RunState;
  /** counts every change of the run, so of two that read it one alone changes it */
  readonly revision: number;
  /** epoch milliseconds of the last change */
  readonly movedAt: number;
};

export interface ReportJournal {
  /** Keeps `run` if its key has none, in one step, and answers null; else answers the run already kept, changing nothing. */
  begin(run: ReportRun): Promise<ReportRun | null>;
  /** Puts `next` in place of `held` only while the kept run is still at `held`'s revision; false when it moved on. */
  replace(held: ReportRun, next: ReportRun): Promise<boolean>;
  /** The runs of one organisation's install, the latest day first. */
  history(org: string, install: string): Promise<readonly ReportRun[]>;
}

export type Delivery = { readonly kind: 'accepted'; readonly receipt: Receipt } | { readonly kind: 'refused' } | { readonly kind: 'unanswered' };

/** `absent` only when the destination is certain it never took the key and is not taking it now; in doubt, `unanswered`. */
export type Lookup = { readonly kind: 'held'; readonly receipt: Receipt } | { readonly kind: 'absent' } | { readonly kind: 'unanswered' };

export interface ReportDestination {
  /** Sends once. An answer that never came is `unanswered`, given up on well within `SENDING_LEASE_MS`. */
  deliver(message: { readonly key: string; readonly address: string; readonly report: Report }): Promise<Delivery>;
  /** What became of a key; it only asks. */
  lookUp(key: string): Promise<Lookup>;
}
