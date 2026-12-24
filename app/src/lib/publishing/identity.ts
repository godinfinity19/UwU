import 'server-only';

import { isFailure, saveFailed, type Failure } from '@/lib/action-result';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import { readOwnChannel } from '@/lib/youtube/videos';
import type { PublishingAccountRow } from '@/types/db';

import { isAccountPictureUrl } from './account-picture-url';
import { HANDLE_MAX, markExpired, NAME_MAX, reachAccount } from './accounts';
import { platformLogLine } from './platform-error';

/**
 * ── A YouTube channel's name, handle and picture, read again (W-150) ─────────
 *
 * YouTube's developer policies (III.E.4) let an app keep what it read from the API about a channel for 30 days
 * unless it reads it again. Each minute the scheduler reads again the few channels whose identity is due, the
 * longest unread first: a day before the 15 days the privacy policy promises (so a grant the user withdrew is learnt
 * in time for `freshness.ts` to forget the channel inside the policy's 30 days), or a day after for a channel kept without a picture, so a
 * channel connected before pictures were kept (ADR-146) shows its face within minutes of this shipping. One
 * `channels.list` call each (`readOwnChannel`, one unit of quota), through the channel's own sign-in, renewed when it
 * is close to its end.
 *
 * A sign-in that no longer lets the channel be read, or that names no channel now or another one, marks the account,
 * so the page asks for a new sign-in. Any other failure leaves the channel connected and marked as tried (its
 * `updated_at`), and a channel tried in the last ten minutes waits: one that keeps failing neither spends the
 * project's quota every minute nor holds up the channels behind it. No person is present: the read of what is due
 * runs across organisations, and each channel is then read and written within its own.
 */

/**
 * The longest a channel's identity is kept before it is read again, as the privacy policy says it ("at least every 15
 * days"): with `FORGET_AFTER_MS`, inside the policy's 30 days.
 */
export const IDENTITY_EVERY_MS = 15 * 24 * 60 * 60_000;
/**
 * When the read is due: a day before that promise, so that a slow minute, a failed try or a day without the
 * scheduler does not break it.
 */
export const IDENTITY_DUE_AFTER_MS = IDENTITY_EVERY_MS - 24 * 60 * 60_000;
/** A channel kept without a picture is read again after a day. */
export const PICTURELESS_EVERY_MS = 24 * 60 * 60_000;
/** A channel touched this recently (tried, renewed, connected) waits for a later minute. */
export const RETRY_AFTER_MS = 10 * 60_000;
/** The most channels one minute reads again; the rest go first the next minute. */
export const IDENTITIES_PER_MINUTE = 5;
/** How long one minute may spend reading channels; what is left goes first the next minute. */
export const IDENTITY_BUDGET_MS = 10_000;

/** What an account's platform says it is called and looks like now: a YouTube channel's title, handle and picture. */
export type AccountIdentity = { readonly name: string; readonly handle: string | null; readonly picture: string | null };

export type IdentityOptions = {
  /** the minute's instant, in milliseconds */
  readonly now: number;
  /** how long the minute may spend reading; `IDENTITY_BUDGET_MS` unless a test says otherwise */
  readonly budgetMs?: number;
  /** the clock the budget is read from; the tests pass their own */
  readonly clock?: () => number;
};

type Due = Pick<PublishingAccountRow, 'id' | 'org_id' | 'external_id' | 'identity_at'>;

const DUE_COLUMNS = 'id, org_id, external_id, identity_at';

/** The connected channels whose identity is due and that were not touched just now, the longest unread first. */
async function dueIdentities(nowMs: number, limit: number): Promise<Due[]> {
  const stale = new Date(nowMs - IDENTITY_DUE_AFTER_MS).toISOString();
  const pictureless = new Date(nowMs - PICTURELESS_EVERY_MS).toISOString();
  const untouchedSince = new Date(nowMs - RETRY_AFTER_MS).toISOString();
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — what is due across every organisation; each channel is then read and written within its own
  const old = await admin.from('publishing_accounts').select(DUE_COLUMNS).eq('platform', 'youtube').eq('status', 'connected').lt('identity_at', stale).lt('updated_at', untouchedSince).order('identity_at', { ascending: true }).limit(limit);
  // nosemgrep: no-admin-client-query-without-org-filter — what is due across every organisation; each channel is then read and written within its own
  const bare = await admin.from('publishing_accounts').select(DUE_COLUMNS).eq('platform', 'youtube').eq('status', 'connected').is('picture_url', null).lt('identity_at', pictureless).lt('updated_at', untouchedSince).order('identity_at', { ascending: true }).limit(limit);
  for (const answer of [old, bare]) {
    if (answer.error) console.warn(`[publishing] the channels due a fresh read could not be read: ${answer.error.code ?? ''} ${answer.error.message}`);
  }
  const byId = new Map<string, Due>();
  for (const row of [...((old.data ?? []) as Due[]), ...((bare.data ?? []) as Due[])]) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => (a.identity_at ?? '').localeCompare(b.identity_at ?? '')).slice(0, limit);
}

/**
 * An account's name, handle and picture written as its platform describes them now, and when they were read
 * (`identity_at`). A name that reads as empty keeps the one already kept; a picture is kept only from the platform's
 * picture hosts, as the database holds it too (0030).
 */
export async function keepIdentity(orgId: string, accountId: string, identity: AccountIdentity, readAt: string): Promise<true | Failure> {
  const name = oneLine(identity.name).trim().slice(0, NAME_MAX);
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('publishing_accounts')
    .update({
      ...(name ? { name } : {}),
      handle: identity.handle ? oneLine(identity.handle).slice(0, HANDLE_MAX) : null,
      picture_url: identity.picture && isAccountPictureUrl(identity.picture) ? identity.picture : null,
      identity_at: readAt,
    })
    .eq('org_id', orgId)
    .eq('id', accountId);
  return error ? saveFailed(error) : true;
}

/** A channel marked as tried now, so it waits `RETRY_AFTER_MS` before the next try. */
async function markTried(orgId: string, accountId: string, nowMs: number): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('publishing_accounts').update({ updated_at: new Date(nowMs).toISOString() }).eq('org_id', orgId).eq('id', accountId);
  if (error) console.warn(`[publishing] channel ${accountId} could not be marked as tried: ${error.code ?? ''} ${error.message}`);
}

type Outcome = 'read' | 'skipped' | 'stop';

/** One channel read again; one whose read breaks is told and marked as tried, so it never stands before the others. */
async function readInTurn(row: Due, nowMs: number): Promise<Outcome> {
  try {
    return await readAgain(row, nowMs);
  } catch (error) {
    reportServerTrouble('minute.failed', `[publishing] the fresh read of channel ${row.id} broke; it waits ten minutes`, 'error', { lane: 'publishing', op: 'identity' }, { cause: error });
    await markTried(row.org_id, row.id, nowMs);
    return 'skipped';
  }
}

/** One channel read again within its own organisation; whether the minute may go on to the next. */
async function readAgain(row: Due, nowMs: number): Promise<Outcome> {
  const reached = await reachAccount(row.org_id, row.id, nowMs);
  if (isFailure(reached)) {
    // a sign-in that cannot be renewed is marked by `reachAccount` itself, which takes it out of what is due
    console.warn(`[publishing] channel ${row.id} could not be reached to read it again: ${reached.key}`);
    if (reached.key !== 'pub.err.expired') await markTried(row.org_id, row.id, nowMs);
    return 'skipped';
  }
  const channel = await readOwnChannel(reached.token);
  if (!channel.ok) {
    const { error } = channel;
    if (error.kind === 'expired' || error.kind === 'permission') {
      await markExpired(row.org_id, row.id, error.detail);
      return 'skipped';
    }
    console.warn(`[publishing] channel ${row.id} could not be read again: ${platformLogLine(error)}`);
    await markTried(row.org_id, row.id, nowMs);
    // a limit is the project's quota or rate: every other channel would meet it too
    return error.kind === 'limit' ? 'stop' : 'skipped';
  }
  if (channel.value === null || channel.value.id !== row.external_id) {
    await markExpired(row.org_id, row.id, channel.value === null ? 'the sign-in names no channel now' : 'the sign-in names another channel now');
    return 'skipped';
  }
  const { title, handle, picture } = channel.value;
  const kept = await keepIdentity(row.org_id, row.id, { name: title, handle, picture }, new Date(nowMs).toISOString());
  // `true` is never handed to `isFailure`, which reads a member of an object
  if (kept !== true) {
    console.warn(`[publishing] what channel ${row.id} is called now could not be kept: ${kept.key}`);
    return 'skipped';
  }
  return 'read';
}

/**
 * The minute's fresh reads: the channels whose identity is due, read again until the minute's time is spent; how
 * many were read and kept. Never throws, so the scheduler's minute never loses its due publications to it.
 */
export async function refreshIdentities(options: IdentityOptions): Promise<number> {
  const { now, budgetMs = IDENTITY_BUDGET_MS, clock = Date.now } = options;
  try {
    const due = await dueIdentities(now, IDENTITIES_PER_MINUTE);
    const started = clock();
    let read = 0;
    let tried = 0;
    for (const row of due) {
      if (clock() - started > budgetMs) break;
      tried += 1;
      const outcome = await readInTurn(row, now);
      if (outcome === 'read') read += 1;
      if (outcome === 'stop') break;
    }
    // no silent cap: a minute that left channels for the next says so
    if (tried < due.length) console.warn(`[publishing] the minute read ${tried} of ${due.length} channels due a fresh read; the rest go first next minute`);
    return read;
  } catch (error) {
    reportServerTrouble('minute.failed', '[publishing] the minute’s fresh reads of channels failed; the next minute tries again', 'error', { lane: 'publishing', op: 'identities' }, { cause: error });
    return 0;
  }
}
