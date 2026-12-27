import 'server-only';

import { isFailure } from '@/lib/action-result';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PublishingAccountRow } from '@/types/db';

import { removeAccount } from './accounts';
import { revokeGrant } from './sign-in';

/**
 * ── A fallen YouTube channel forgotten (W-150, the owner's word of 2026-12-09) ──────
 *
 * YouTube's developer policies (III.E.4) ask that what was read about a user be deleted within 30 days of the user
 * revoking the app's access; the owner chose 10 days, so the product keeps less of a customer than it may. A channel
 * whose sign-in stopped working is marked by `markExpired` (`status: 'error'`, `error_since` kept the first time
 * only), and a new sign-in clears both (`keepAccount`). Ten days after `error_since`, the channel is removed exactly
 * as the Disconnect button removes it (`removeAccount`): the tokens, its name, handle and picture address, its list of
 * videos and its automation (the 0028 cascade), and what it published here (the 0020 cascade); its grant is then
 * revoked at Google too, which is harmless for a grant Google already withdrew. The channel on YouTube is not touched.
 *
 * A revoked grant is learnt when a token is next renewed: at the latest at the channel's fresh read, every
 * `IDENTITY_EVERY_MS`. That read plus these ten days stays inside the policy's 30, our own copies with them
 * (`COPY_LIFE_MS`; a test holds the sum).
 *
 * No person is present: the read of what is due runs across organisations, and each channel is then removed within
 * its own. A channel already fallen when 0030 was applied took its last update as the time it fell (0030 wrote it),
 * and `markExpired` gives every later fall its time; one still without a time starts its ten days at its first minute
 * here, so none is kept for ever. Every channel forgotten leaves a line in the Worker's logs.
 */

/** How long a channel whose sign-in stopped working is kept before it is forgotten. */
export const FORGET_AFTER_MS = 10 * 24 * 60 * 60_000;
/** The policy's limit, from the revocation to the deletion, and for anything read from the API that is not read again. */
export const POLICY_DELETE_WITHIN_MS = 30 * 24 * 60 * 60_000;
/**
 * The longest a copy of our database lives (`infra/database/stack/copies.py`, and the privacy policy says it). What a
 * minute deletes here stays in the last copies taken before it for that long, and the policy names no exception for
 * them, so whatever YouTube told us is deleted here this much sooner than the policy's limit.
 */
export const COPY_LIFE_MS = 5 * 24 * 60 * 60_000;
/** The most channels one minute forgets; the rest go first the next minute. */
export const FORGETS_PER_MINUTE = 5;

type Fallen = Pick<PublishingAccountRow, 'id' | 'org_id'>;

/** A fallen channel with no time (0030 and `markExpired` leave none, so this is a net) starts its ten days now. */
async function startClocks(nowMs: number): Promise<void> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — every organisation's fallen channels; each is removed within its own below
  const { error } = await admin.from('publishing_accounts').update({ error_since: new Date(nowMs).toISOString() }).eq('platform', 'youtube').eq('status', 'error').is('error_since', null);
  if (error) console.warn(`[publishing] fallen channels with no time could not be given one: ${error.code ?? ''} ${error.message}`);
}

/** The YouTube channels whose sign-in stopped working ten days ago or more, the oldest first. */
async function fallenChannels(nowMs: number): Promise<Fallen[]> {
  const cutoff = new Date(nowMs - FORGET_AFTER_MS).toISOString();
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — what is due across every organisation; each channel is then removed within its own
  const { data, error } = await admin.from('publishing_accounts').select('id, org_id').eq('platform', 'youtube').eq('status', 'error').lt('error_since', cutoff).order('error_since', { ascending: true }).limit(FORGETS_PER_MINUTE);
  if (error) {
    console.warn(`[publishing] the fallen channels could not be read: ${error.code ?? ''} ${error.message}`);
    return [];
  }
  return (data ?? []) as Fallen[];
}

/** One fallen channel removed as Disconnect removes it, then its grant revoked; whether it was removed. */
async function forgetOne(row: Fallen): Promise<boolean> {
  const removed = await removeAccount(row.org_id, row.id);
  if (isFailure(removed)) {
    console.warn(`[publishing] fallen channel ${row.id} could not be removed: ${removed.key}`);
    return false;
  }
  // an automatic deletion leaves its trace, so a customer who asks where a channel went can be answered
  console.warn(`[publishing] fallen channel ${row.id} of organisation ${row.org_id} was forgotten, ten days after its sign-in stopped`);
  try {
    await revokeGrant('youtube', removed.tokens);
  } catch (error) {
    // the row is gone already; a grant Google withdrew may refuse the revoke
    console.warn(`[publishing] fallen channel ${row.id} was removed; its grant could not be revoked`, error);
  }
  return true;
}

/**
 * The minute's forgetting: the YouTube channels fallen for ten days, removed; how many. Never throws, so the
 * scheduler's minute never loses its due publications to it.
 */
export async function forgetFallenChannels(options: { readonly now: number }): Promise<number> {
  try {
    await startClocks(options.now);
    let forgotten = 0;
    for (const row of await fallenChannels(options.now)) {
      if (await forgetOne(row)) forgotten += 1;
    }
    return forgotten;
  } catch (error) {
    reportServerTrouble('minute.failed', '[publishing] the minute’s forgetting of fallen channels failed; the next minute tries again', 'error', { lane: 'publishing', op: 'forget' }, { cause: error });
    return 0;
  }
}
