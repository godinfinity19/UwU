import 'server-only';

import { fail, isFailure, ok, type Failure, type Found } from '@/lib/action-result';
import type { Locale } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { inLanes } from '@/lib/net/lanes';

import { hasFacts, type AccountFacts, type AccountFactsById, type FactPlatform, type FactsFor } from './account-facts';
import { reachAccount, type ReachableAccount } from './accounts';
import { boardsOf } from './channels/pinterest';
import { creatorSettings } from './channels/tiktok';
import { viewsOf } from './channels/vimeo';
import { choicesOf } from './channels/youtube';

/**
 * ── A window's accounts, read in one request (ADR-155) ───────────────────────
 *
 * The publish window used to ask for each account in a request of its own, and a page's requests to the server go one
 * at a time (Next.js dispatches Server Actions one at a time per client: its Server Actions guide, read 2026-12-09), so
 * four accounts were four waits in a row, each signing the person in again. Here every account is asked about inside
 * one request, side by side. Each platform's own reading stays where it was (its channel); this only fans them out.
 */

/**
 * How many accounts are read at once. An account's read holds two connections at its most (YouTube is asked for its
 * categories and its languages together), and a Worker lets six wait for an answer at a time (`lib/net/lanes.ts`).
 */
const LANES = 3;

/** One platform's reading of an account: its facts, or our word for why not (the platform's own is in the server's log). */
type FactsRead<P extends FactPlatform> = (orgId: string, account: ReachableAccount, language: Locale) => Promise<FactsFor<P> | MessageKey>;

/** What a channel read, named as that platform's facts; a channel's word for a failure passes through. */
function named<T extends object, F extends AccountFacts>(read: T | MessageKey, name: (value: T) => F): F | MessageKey {
  return typeof read === 'string' ? read : name(read);
}

const READS: { readonly [P in FactPlatform]: FactsRead<P> } = {
  tiktok: async (orgId, account) => named(await creatorSettings(orgId, account), (creator) => ({ platform: 'tiktok', creator })),
  pinterest: async (orgId, account) => named(await boardsOf(orgId, account), (boards) => ({ platform: 'pinterest', boards })),
  vimeo: async (orgId, account) => named(await viewsOf(orgId, account), (views) => ({ platform: 'vimeo', views })),
  youtube: async (orgId, account, language) => named(await choicesOf(orgId, account, language), (choices) => ({ platform: 'youtube', ...choices })),
};

/** One account's facts, why it could not be read, or null for an account whose platform has nothing to read. */
async function factsOf(orgId: string, accountId: string, language: Locale, nowMs: number): Promise<Found<AccountFacts> | Failure | null> {
  const account = await reachAccount(orgId, accountId, nowMs);
  if (isFailure(account)) return account;
  if (!hasFacts(account.platform)) return null;
  const facts = await READS[account.platform](orgId, account, language);
  return typeof facts === 'string' ? fail(facts) : ok(facts);
}

/**
 * The same, with a reading that broke kept to its own account: the accounts share one request now, so what one
 * throws would otherwise leave every account of the window unread. The log keeps what broke; the page reads our word.
 */
async function ownFactsOf(orgId: string, accountId: string, language: Locale, nowMs: number): Promise<Found<AccountFacts> | Failure | null> {
  try {
    return await factsOf(orgId, accountId, language, nowMs);
  } catch (error) {
    console.error(`[publishing] the reading of account ${accountId} for a publish window broke`, error);
    return fail('err.unexpected');
  }
}

/**
 * What the window reads of each of the organisation's accounts asked about, by its id. An account answers by itself: one
 * that could not be read says why and the others still answer; one of another organisation is not found; one whose
 * platform has nothing to read is left out.
 */
export async function readAccountFacts(orgId: string, accountIds: readonly string[], language: Locale, nowMs: number): Promise<AccountFactsById> {
  const answers = await inLanes(accountIds, LANES, (accountId) => ownFactsOf(orgId, accountId, language, nowMs));
  const byId: Record<string, Found<AccountFacts> | Failure> = {};
  accountIds.forEach((accountId, index) => {
    const answer = answers[index];
    if (answer) byId[accountId] = answer;
  });
  return byId;
}
