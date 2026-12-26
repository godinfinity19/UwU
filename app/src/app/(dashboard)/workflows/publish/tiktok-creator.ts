'use client';

import type { MessageKey } from '@/lib/messages';
import type { AccountFacts } from '@/lib/publishing/account-facts';
import type { TikTokCreator } from '@/lib/publishing/options/types';

import { factOf, type AccountRead } from './account-reads';
import type { DraftAccount } from '@/lib/publishing/draft';

/**
 * ── A TikTok account's settings, read when the window opens (ADR-118) ────────
 *
 * TikTok's content sharing guidelines ask the post page to read the creator's settings every time it opens: the
 * visibilities the account offers, the interactions it turned off, and the longest video it may post. A clip longer
 * than that, or an account whose settings could not be read, is not offered; the server reads them once more right
 * before the post.
 */

export type CreatorState =
  | { readonly status: 'reading' }
  | { readonly status: 'ready'; readonly creator: TikTokCreator }
  | { readonly status: 'failed'; readonly key: MessageKey };

/** A TikTok account's settings as its panel takes them, from what the window read of the account (`account-reads.ts`). */
export function creatorStateOf(read: AccountRead<AccountFacts>): CreatorState {
  const own = factOf(read, 'tiktok', (facts) => facts.creator);
  return own.status === 'ready' ? { status: 'ready', creator: own.value } : own;
}

/** An account as the window offers it once its TikTok settings are known: never one whose clip is longer than it may post. */
export function withCreator(account: DraftAccount, state: CreatorState, seconds: number | null): DraftAccount {
  if (account.platform !== 'tiktok' || account.blocked) return account;
  if (state.status === 'failed') return { ...account, blocked: state.key };
  const longest = state.status === 'ready' ? state.creator.maxSeconds : null;
  return seconds !== null && longest !== null && seconds > longest ? { ...account, blocked: 'pub.err.tooLong' } : account;
}
