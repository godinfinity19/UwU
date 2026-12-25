'use client';

import type { PinterestBoard } from '@/lib/publishing/options/types';

import type { AccountRead } from './account-reads';
import type { DraftAccount } from '@/lib/publishing/draft';

/**
 * ── A Pinterest account's boards, read when the window opens (ADR-121) ───────
 *
 * A Pin goes on a board the person chooses for each Pinterest account. An account whose boards could not be read, or
 * that has none (the server says so in its own words), is offered locked, with why.
 */

export type BoardsRead = AccountRead<readonly PinterestBoard[]>;

/** An account as the window offers it once its boards are known: never one whose boards could not be read. */
export function withBoards(account: DraftAccount, state: BoardsRead): DraftAccount {
  if (account.platform !== 'pinterest' || account.blocked) return account;
  return state.status === 'failed' ? { ...account, blocked: state.key } : account;
}
