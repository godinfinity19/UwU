import { z } from 'zod';

import { sha256Hex } from '@/lib/crypto/sha256';
import type { RunPass } from '@/lib/products/access';
import type { Release } from '@/lib/products/release';

import { spanOf } from './calendar';
import { composeReport, type Report } from './compose';
import type { Receipt, ReportDestination, ReportJournal, ReportRun, RunState } from './ports';
import { readRows, readSettings, type Destination, type ReportSettings } from './settings';

/**
 * ── One day's report, delivered once ────────────────────────────────────────
 *
 * The intent, this organisation's install reporting on this day to this destination, is kept in the journal before
 * anything is sent, so whatever asks again (a schedule that woke twice, a retry, a person) finds the one run and its
 * receipt. A send nobody heard the end of is asked after at the destination: found, it is delivered; certainly not
 * there, it is sent once more; in doubt, it stays unknown for a person to look at (`NewVisionRust/MASTER-PLAN.md` §10).
 *
 * The clock, the journal and the destination are handed in, and a run starts from a `RunPass`, so an organisation that
 * may not run the release has nothing to start it with.
 */

/** How long a send may be under way: far past any answer's time limit, so a run still `sending` after it lost its sender. */
export const SENDING_LEASE_MS = 10 * 60_000;

export type ReportRequest = {
  readonly pass: RunPass;
  readonly install: string;
  /** the day to report on, `YYYY-MM-DD` by the customer's clock (`nextDue`) */
  readonly day: string;
  readonly settings: unknown;
  readonly rows: unknown;
};

export type ReportTools = { readonly journal: ReportJournal; readonly destination: ReportDestination; readonly clock: () => number };

export type ReportOutcome =
  /** `repeat`: an earlier run had delivered it, and this one sent nothing */
  | { readonly kind: 'delivered'; readonly receipt: Receipt; readonly run: ReportRun; readonly repeat: boolean }
  /** another run is sending it now */
  | { readonly kind: 'busy' }
  | { readonly kind: 'unknown'; readonly run: ReportRun }
  /**
   * `malformed`: the day, the settings or the rows cannot be read; `release`: its manifest does not allow this run;
   * `early`: the day is not over where the customer is; `destination`: the destination said no
   */
  | { readonly kind: 'refused'; readonly why: 'malformed' | 'release' | 'early' | 'destination' };

type Prepared = { readonly run: ReportRun; readonly report: Report };

const daySchema = z.iso.date();

/** One key for one intent, whatever the settings around it became: only the destination is part of it. */
function intentKey(org: string, install: string, day: string, { kind, address }: Destination): Promise<string> {
  return sha256Hex(JSON.stringify(['uwu-daily-report/v1', org, install, day, kind, address]));
}

/** A release that wants a person's approval of each delivery is not one this can run: nobody here could give it. */
function allows({ manifest }: Release, settings: ReportSettings): boolean {
  return (
    manifest.product === 'daily-report' &&
    manifest.settings.includes(settings.v) &&
    manifest.destinations.includes(settings.destination.kind) &&
    manifest.approval === 'none'
  );
}

async function prepare({ pass, install, day, ...given }: ReportRequest, now: number): Promise<Prepared | Extract<ReportOutcome, { kind: 'refused' }>> {
  const settings = readSettings(given.settings);
  const rows = readRows(given.rows);
  if (settings === null || rows === null || !daySchema.safeParse(day).success) return { kind: 'refused', why: 'malformed' };
  if (!allows(pass.release, settings)) return { kind: 'refused', why: 'release' };
  if (now < spanOf(day, settings.timeZone).until) return { kind: 'refused', why: 'early' };

  const { destination } = settings;
  const report = composeReport({ day, settings, rows });
  const run: ReportRun = {
    key: await intentKey(pass.org, install, day, destination),
    org: pass.org,
    install,
    release: pass.release.digest,
    day,
    destination,
    report: await sha256Hex(report.text),
    state: { kind: 'sending' },
    revision: 1,
    movedAt: now,
  };
  return { run, report };
}

/** Records what became of `run`. When another run recorded something since, its word stays and this answer is still true. */
async function settle(run: ReportRun, state: RunState, { journal, clock }: ReportTools): Promise<ReportRun> {
  const next: ReportRun = { ...run, state, revision: run.revision + 1, movedAt: clock() };
  await journal.replace(run, next);
  return next;
}

async function send({ run, report }: Prepared, tools: ReportTools): Promise<ReportOutcome> {
  const delivery = await tools.destination.deliver({ key: run.key, address: run.destination.address, report });
  if (delivery.kind === 'accepted') {
    const { receipt } = delivery;
    return { kind: 'delivered', receipt, run: await settle(run, { kind: 'delivered', receipt }, tools), repeat: false };
  }
  if (delivery.kind === 'unanswered') return { kind: 'unknown', run: await settle(run, { kind: 'unknown' }, tools) };
  await settle(run, { kind: 'refused' }, tools);
  return { kind: 'refused', why: 'destination' };
}

/** Sends again what the destination certainly does not hold, unless another run took it up first. */
async function sendAgain(held: ReportRun, prepared: Prepared, tools: ReportTools): Promise<ReportOutcome> {
  // the search before it may have been slow, and the lease of this send begins with the send
  const run: ReportRun = { ...prepared.run, revision: held.revision + 1, movedAt: tools.clock() };
  return (await tools.journal.replace(held, run)) ? send({ ...prepared, run }, tools) : { kind: 'busy' };
}

/** Goes on from the run already kept for this intent. */
async function goOn(held: ReportRun, prepared: Prepared, tools: ReportTools): Promise<ReportOutcome> {
  if (held.state.kind === 'delivered') return { kind: 'delivered', receipt: held.state.receipt, run: held, repeat: true };
  if (held.state.kind === 'refused') return sendAgain(held, prepared, tools);
  if (held.state.kind === 'sending' && tools.clock() - held.movedAt < SENDING_LEASE_MS) return { kind: 'busy' };

  const found = await tools.destination.lookUp(held.key);
  if (found.kind === 'absent') return sendAgain(held, prepared, tools);
  if (found.kind === 'held') {
    const { receipt } = found;
    return { kind: 'delivered', receipt, run: await settle(held, { kind: 'delivered', receipt }, tools), repeat: true };
  }
  return { kind: 'unknown', run: held.state.kind === 'unknown' ? held : await settle(held, { kind: 'unknown' }, tools) };
}

/** Reports one day of one install to its destination, once, however often and from however many places it is asked. */
export async function runDailyReport(request: ReportRequest, tools: ReportTools): Promise<ReportOutcome> {
  const prepared = await prepare(request, tools.clock());
  if ('kind' in prepared) return prepared;
  const held = await tools.journal.begin(prepared.run);
  return held === null ? send(prepared, tools) : goOn(held, prepared, tools);
}
