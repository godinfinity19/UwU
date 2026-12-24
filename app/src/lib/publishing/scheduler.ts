import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';
import { publishLive } from '@/lib/live/publish';
import { reportServerTrouble } from '@/lib/observability/server';

import { advancePublication, takeCheck, type Asked } from './publisher';
import { dueToStart, heldAcrossOrgs, type Scheduled } from './publications';

/**
 * ── The scheduler: what moves a publication when nobody has its page open (ADR-117) ──
 *
 * Each minute the Worker's cron asks the app, through `/api/internal/publishing`, for the minute's plan: the
 * publications a platform holds are asked about (a Reel Meta is processing, an A/B test it runs, a video YouTube or
 * a post TikTok is processing, a Facebook Reel or a YouTube video held for a time that has come), and the clips the
 * control plane holds whose time has come (Instagram Reels, TikTok posts) are named. The Worker queues each named
 * one and the queue hands it back to be started (`startScheduled` in `publisher.ts`), so a clip that takes minutes
 * to upload never holds up the minute. No person is present: every read here runs across
 * organisations, and every step after it is scoped by the row's own organisation.
 */

/** The most publications a platform holds that one minute asks about, the least recently asked first. */
export const HELD_PER_MINUTE = 25;
/**
 * The most it reads to find them. One whose account cannot be used, or that is not to be asked yet, costs a read and
 * no question, so it takes none of the places above from another organisation's (BUG-77).
 */
export const HELD_READ_PER_MINUTE = 100;
/** The most due publications one minute names, the oldest first; the rest are named the next minute. */
export const DUE_PER_MINUTE = 50;
/** How long one minute may spend asking platforms; what is left is asked first the next minute. */
export const ASKING_BUDGET_MS = 25_000;

export type PlanOptions = {
  /** the minute's instant, in milliseconds */
  readonly now: number;
  /** how long the minute may spend asking platforms; `ASKING_BUDGET_MS` unless a test says otherwise */
  readonly budgetMs?: number;
  /** the clock the budget is read from; the tests pass their own */
  readonly clock?: () => number;
};

/** What one minute did: how many held publications it asked about, and the due ones it hands the queue. */
export type MinutePlan = { readonly asked: number; readonly due: readonly string[] };

/** The minute's plan: what platforms hold, asked about until the minute's time is spent; then the due ones, named. */
export async function planPublishing(options: PlanOptions): Promise<MinutePlan | Failure> {
  const { now, budgetMs = ASKING_BUDGET_MS, clock = Date.now } = options;
  const at = new Date(now).toISOString();
  const held = await heldAcrossOrgs(at, HELD_READ_PER_MINUTE);
  if (isFailure(held)) return held;

  const started = clock();
  let asked = 0;
  let reached = 0;
  const touched = new Set<string>();
  for (const item of held) {
    if (asked === HELD_PER_MINUTE || clock() - started > budgetMs) break;
    reached += 1;
    if ((await askAbout(item, now)) !== 'asked') continue;
    touched.add(item.org_id);
    asked += 1;
  }
  // no silent cap: a minute that ran out of time, or of questions, says how far it got
  if (reached < held.length) console.warn(`[publishing] the minute reached ${reached} of ${held.length} publications a platform holds, and asked about ${asked}; the rest go first next minute`);
  // each organisation's open pages read again, once, however many of its publications were asked about (ADR-122)
  for (const orgId of touched) await publishLive(orgId, 'runs');

  const due = await dueToStart(at, DUE_PER_MINUTE);
  if (isFailure(due)) return due;
  return { asked, due };
}

/**
 * One held publication, asked about in its own organisation; one that cannot be moved never holds up the rest. One
 * whose account cannot be used, or that broke on the way, is sent to the back of the line as it stands: left at its
 * head, enough of them (a month of Reels Meta held for one Page whose sign-in has ended) were all the minute ever
 * read (BUG-77).
 */
async function askAbout(item: Scheduled, now: number): Promise<Asked> {
  try {
    const came = await advancePublication(item.org_id, item, now);
    if (came === 'unreachable') await takeCheck(item.org_id, item, now);
    return came;
  } catch (error) {
    reportServerTrouble('minute.failed', `[publishing] publication ${item.id} could not be moved on; the next minute asks again`, 'error', { lane: 'publishing', op: 'one' }, { cause: error });
    // finds nothing when it broke after its check was taken, which sent it back already
    await takeCheck(item.org_id, item, now);
    return 'asked';
  }
}
