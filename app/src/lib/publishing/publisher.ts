import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';
import { publishLive } from '@/lib/live/publish';
import type { MessageKey } from '@/lib/messages';
import { askAboutRun } from '@/lib/templates/content-repost/engine';

import { reachAccount, type ReachableAccount } from './accounts';
import { channelFor, keptAsStory, type Clip, type Covers, type Delivery, type PublishOutcome } from './channels';
import { ended, engineLine, heldSettler, settler } from './channels/shared';
import { aloneRefusal } from './chosen-by-person';
import { dropKeptCover, keepCover } from './kept-covers';
import { scheduleProblem } from './options/compose';
import { cancelWaiting, claimCheck, claimDue, claimPublication, readPublication, type InFlight, type Scheduled } from './publications';
import { openRunDoor } from './run-door';

/**
 * ── A clip, sent to a platform with what the person chose (ADR-108, ADR-117, ADR-118) ──
 *
 * The one flow a person's "Publish" and the scheduler share, the same for every platform: the time checked against
 * the schedule's window, the clip claimed once per account (a second claim finds the first), a clip for later held
 * by the control plane or handed to the platform that holds it, and a publication a platform holds asked about once.
 * What a platform does its own way is its channel's (`channels/`); every channel streams the clip from the engine's
 * clip door straight into the platform's upload, never held whole and never through a public address.
 */

export type { Clip, Covers, Delivery, PublishOutcome };

type Who = { readonly orgId: string; readonly userId: string };

/**
 * One clip, to one account, with what the person chose for its platform. A clip for later on a platform whose API
 * schedules nothing (Instagram, TikTok) is claimed as `scheduled` and left for the scheduler; everything else is sent
 * now, and a platform that holds a clip for a time (Facebook, YouTube) holds it until then.
 */
export async function publishTo(who: Who, account: ReachableAccount, clip: Clip, delivery: Delivery, nowMs: number): Promise<PublishOutcome> {
  const failed = (key: MessageKey): PublishOutcome => ({ accountId: account.id, status: 'failed', key });
  const at = delivery.when.mode === 'schedule' ? Date.parse(delivery.when.at) : null;
  if (at !== null && scheduleProblem(at, nowMs)) return failed('pub.err.when');
  // a stories run's clip goes through its platform's story channel, where there is one (StoryX)
  const channel = channelFor(account.platform, Boolean(delivery.stories));
  if (!channel) return failed('pub.err.noStories');
  // a platform whose rules ask that a person chooses each post takes none that nobody chose (BUG-49)
  const refusal = delivery.alone ? aloneRefusal(account.platform) : null;
  if (refusal) return failed(refusal);
  const prepared = channel.prepare(delivery, clip);
  if (typeof prepared === 'string') return failed(prepared);

  // the control plane holds a clip for later only where the platform cannot (ADR-117)
  const heldHere = at !== null && channel.holds === 'control-plane';
  const claim = await claimPublication({
    orgId: who.orgId,
    userId: who.userId,
    accountId: account.id,
    runId: delivery.runId,
    clipNumber: clip.n,
    caption: prepared.words,
    options: prepared.keep,
    scheduledFor: at === null ? null : new Date(at).toISOString(),
    status: heldHere ? 'scheduled' : 'uploading',
  });
  if (isFailure(claim)) return failed(claim.key);
  if (claim.kind === 'already') return { accountId: account.id, status: claim.status, key: 'pub.err.already' };
  const settle = settler(who.orgId, claim.id, account.id);
  if (prepared.cover) {
    const kept = await keepCover(who.orgId, claim.id, prepared.cover.bytes);
    // a cover the platform can do without is left to its own choice (ADR-151); a publication that cannot go without
    // the one it was to keep ends here, before anything waits for it (ADR-156)
    if (!kept && prepared.cover.needed) return settle('failed', 'pub.err.coverNotKept');
  }
  if (heldHere) return { accountId: account.id, status: 'scheduled', key: null };
  return prepared.send({ orgId: who.orgId, account, clip, publicationId: claim.id, settle }, at);
}

// ── what a platform holds, moved on ──────────────────────────────────────────

/**
 * Where one publication a platform holds stands now, written on its row when it moved. A page's call and the
 * minute's may reach the same row together: only the one that takes its check asks the platform (`claimCheck`).
 */
export async function advancePublication(orgId: string, item: InFlight, now: number): Promise<void> {
  const account = await reachAccount(orgId, item.account_id, now);
  if (isFailure(account)) return;
  const channel = channelFor(account.platform, keptAsStory(item.options));
  if (!channel || !channel.readyToAsk(item, now)) return;
  if (!(await askingNow(orgId, item, now))) return;
  await channel.advance({ orgId, account, item, now });
}

/** Whether this call asks the platform now: another call that took the row first, or a refused write, asks nothing. */
async function askingNow(orgId: string, item: InFlight, now: number): Promise<boolean> {
  const claimed = await claimCheck(orgId, item, new Date(now).toISOString());
  if (typeof claimed === 'boolean') return claimed;
  console.error(`[publishing] publication ${item.id} was not asked about: the database refused its check`);
  return false;
}

// ── the scheduler's own steps (ADR-117) ─────────────────────────────────────

/**
 * A scheduled publication whose time has come, on a platform whose API schedules nothing, sent: claimed once (a
 * second delivery finds nothing), its run's engine opened with no person present, its options read again as the
 * window's schema reads them, then the same send a person's "Publish" makes. Null when another claim took it.
 */
export async function startScheduled(id: string, nowMs: number): Promise<PublishOutcome | null | Failure> {
  const row = await claimDue(id, new Date(nowMs).toISOString());
  if (row === null || isFailure(row)) return row;
  const outcome = await sendClaimed(row, nowMs);
  // no person pressed anything: the organisation's open pages still hear that the clip moved on (ADR-122)
  await publishLive(row.org_id, 'runs');
  return outcome;
}

/**
 * A due publication this delivery claimed, sent, or marked with why it could not be. One that ends here, before its
 * channel is reached, lets go of the cover it kept (ADR-151): a channel lets a cover go as its own send ends, and no
 * send is left to do it.
 */
async function sendClaimed(row: Scheduled, nowMs: number): Promise<PublishOutcome> {
  // a platform's limit sends it back to wait for the time the platform named, once (ADR-158)
  const settle = heldSettler(row, nowMs);
  const unsent = (key: MessageKey): Promise<PublishOutcome> => ended(row.org_id, row.id, settle('failed', key));
  const account = await reachAccount(row.org_id, row.account_id, nowMs);
  if (isFailure(account)) return unsent(account.key);
  const channel = channelFor(account.platform, keptAsStory(row.options));
  const prepared = channel?.holds === 'control-plane' ? channel.restore(row.options, row.caption) : null;
  if (!prepared) return unsent('pub.err.noOptions');
  const clip = await scheduledClip(row);
  if (!clip) return unsent('pub.err.clip');
  return prepared.send({ orgId: row.org_id, account, clip, publicationId: row.id, settle }, null);
}

/** A scheduled clip's run, opened with no person present: where its engine is, and what the run reported for the clip. */
async function scheduledClip(row: Scheduled): Promise<Clip | null> {
  const opened = await openRunDoor(row.org_id, row.run_id);
  if (isFailure(opened)) {
    console.error(`[publishing] a scheduled clip's run could not be opened: ${opened.key}`);
    return null;
  }
  const facts = await askAboutRun(opened.door, opened.engineRunId);
  const made = facts.ok ? facts.value.clips.find((candidate) => candidate.n === row.clip_number) : undefined;
  if (!made) {
    if (!facts.ok) console.error(`[publishing] a scheduled clip's run could not be read from the engine: ${engineLine(facts.error)}`);
    return null;
  }
  return { door: opened.door, engineRunId: opened.engineRunId, n: row.clip_number, reportedBytes: made.bytes, seconds: made.seconds };
}

/**
 * A publication waiting for its time, called off: one the control plane holds is marked cancelled; one a platform
 * holds (a Facebook Reel, a YouTube video) is taken down there first, and marked only once it is. Anything else is
 * not waiting. The answer names the run it belonged to, so the page can read the run's publications again.
 * `nowMs` decides whether the account's token still lasts, as everywhere else here, so a test is not a clock.
 */
export async function cancelPublication(orgId: string, id: string, nowMs: number = Date.now()): Promise<{ readonly runId: string } | MessageKey> {
  const row = await readPublication(orgId, id);
  if (row === null) return 'err.notFound';
  if (isFailure(row)) return row.key;
  if (row.status !== 'scheduled') return 'pub.err.notWaiting';
  if (row.external_id !== null) {
    const account = await reachAccount(orgId, row.account_id, nowMs);
    if (isFailure(account)) return account.key;
    const channel = channelFor(account.platform, keptAsStory(row.options));
    // only a platform that holds clips for a time keeps one waiting under its own id
    if (channel?.holds !== 'platform') return 'pub.err.notWaiting';
    const refusal = await channel.takeDown(account, row.external_id);
    if (refusal) return refusal;
  }
  const cancelled = await cancelWaiting(orgId, id);
  if (typeof cancelled !== 'string') return cancelled.key;
  if (cancelled !== 'cancelled') return 'pub.err.notWaiting';
  // a clip called off takes no cover anywhere: the one it kept is let go
  await dropKeptCover(orgId, id);
  return { runId: row.run_id };
}
