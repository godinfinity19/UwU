'use client';

import { VIMEO_PRIVACY, type VimeoPrivacy } from '@/lib/publishing/options/limits';

import type { AccountRead } from './account-reads';
import type { DraftAccount } from '@/lib/publishing/draft';

/**
 * ── A Vimeo account's plan, read when the window opens (ADR-136) ─────────────
 *
 * Unlisted is for paid plans, so the window reads which privacy views each Vimeo account's plan lets a video have
 * (one read of the account, asked for with the rest of what the window reads of its accounts, `account-reads.ts`,
 * ADR-155). The Vimeo accounts turned on share one set of choices, so a view is offered only where each of them
 * allows it; an account still being read limits nothing (the server checks again before the clip is opened), and
 * one whose plan could not be read is offered locked, with why.
 */

export type VimeoViewsRead = AccountRead<readonly VimeoPrivacy[]>;

/** An account as the window offers it once its plan is known: never one whose plan could not be read. */
export function withVimeoViews(account: DraftAccount, state: VimeoViewsRead): DraftAccount {
  if (account.platform !== 'vimeo' || account.blocked) return account;
  return state.status === 'failed' ? { ...account, blocked: state.key } : account;
}

/** The views every Vimeo account read so far allows: all of them while none has answered. */
export function viewsAllowed(reads: readonly VimeoViewsRead[]): readonly VimeoPrivacy[] {
  return VIMEO_PRIVACY.filter((view) => reads.every((read) => read.status !== 'ready' || read.value.includes(view)));
}
