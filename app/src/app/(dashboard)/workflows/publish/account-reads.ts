'use client';

import { useEffect, useRef, useState } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { FACTS_ACCOUNTS_MAX, hasFacts, type AccountFacts, type AccountFactsById, type FactPlatform, type FactsFor } from '@/lib/publishing/account-facts';

import type { DraftAccount } from './draft';

/**
 * ── What the window reads of its accounts as it opens (ADR-118, ADR-121, ADR-155) ──
 *
 * A TikTok account's settings (its guidelines ask the post page to read them every time), a Pinterest account's
 * boards, the views a Vimeo account's plan allows, and what YouTube offers a channel: asked for every account in one
 * request when the window opens. A page's requests to the server go one after another, so a request for each account
 * made a window with four accounts wait four times. An account not answered yet is still being read, and one that
 * could not be read says why; an account that joins while the window is open is asked about by itself. A request
 * takes as many accounts as the server reads in one (`FACTS_ACCOUNTS_MAX`): a window with more asks in several.
 */

export type AccountRead<T> =
  | { readonly status: 'reading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'failed'; readonly key: MessageKey };

const READING = { status: 'reading' } as const;

/** Where the window asks about its accounts: all of them in one request (`readWindowFacts`). */
export type FactsReader = (accountIds: readonly string[]) => Promise<ActionResult<AccountFactsById>>;

/** The accounts the window asks about: those of a platform with something to read, and none it already cannot offer. */
export function readable(accounts: readonly DraftAccount[]): string[] {
  return accounts.filter((account) => hasFacts(account.platform) && !account.blocked).map((account) => account.id);
}

/** The accounts to ask about, as the requests that ask: each as large as the server takes, every account once and in order. */
export function inRequests(accountIds: readonly string[]): string[][] {
  const requests: string[][] = [];
  for (let from = 0; from < accountIds.length; from += FACTS_ACCOUNTS_MAX) requests.push(accountIds.slice(from, from + FACTS_ACCOUNTS_MAX));
  return requests;
}

const failed = (key: MessageKey): AccountRead<AccountFacts> => ({ status: 'failed', key });

/** One request's answer; `null` is a request that never got one (the network, a deploy in between). */
export type FactsAnswer = ActionResult<AccountFactsById> | null;

/**
 * One account's read out of the answer to a request that asked about it. It ends as read or as failed, never left
 * waiting: a request with no answer could not reach the platform, one refused as a whole fails each account with its
 * reason, and an account the answer leaves out has nothing a window can use.
 */
export function readOf(accountId: string, answer: FactsAnswer): AccountRead<AccountFacts> {
  if (answer === null) return failed('pub.err.unreachable');
  if (!answer.ok) return failed(answer.key);
  const own = answer.value[accountId];
  if (!own) return failed('err.unexpected');
  return own.ok ? { status: 'ready', value: own.value } : failed(own.key);
}

/** One request's answer as the read of each account it asked about. */
export function readsFrom(asked: readonly string[], answer: FactsAnswer): ReadonlyMap<string, AccountRead<AccountFacts>> {
  return new Map(asked.map((accountId) => [accountId, readOf(accountId, answer)]));
}

const isFor = <P extends FactPlatform>(facts: AccountFacts, platform: P): facts is FactsFor<P> => facts.platform === platform;

/**
 * One platform's part of an account's read, as its panel takes it. An account of another platform has nothing of that
 * kind read of it, so it stays as an account not read.
 */
export function factOf<P extends FactPlatform, T>(read: AccountRead<AccountFacts>, platform: P, pick: (facts: FactsFor<P>) => T): AccountRead<T> {
  if (read.status !== 'ready') return read;
  return isFor(read.value, platform) ? { status: 'ready', value: pick(read.value) } : READING;
}

/** Each account's read, asked for when the window opens: in one request, or as few as take them all. */
export function useAccountFacts(accounts: readonly DraftAccount[], read: FactsReader): (accountId: string) => AccountRead<AccountFacts> {
  const ids = readable(accounts).join(',');
  const [reads, setReads] = useState<ReadonlyMap<string, AccountRead<AccountFacts>>>(() => new Map());
  // the accounts already asked about: one that joins later is asked about alone, and none is asked about twice
  const asked = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const fresh = (ids ? ids.split(',') : []).filter((id) => !asked.current.has(id));
    if (fresh.length === 0) return;
    asked.current = new Set([...asked.current, ...fresh]);
    for (const request of inRequests(fresh)) {
      const keep = (answer: FactsAnswer): void => setReads((now) => new Map([...now, ...readsFrom(request, answer)]));
      void read(request).then(keep, () => keep(null));
    }
  }, [ids, read]);

  return (accountId) => reads.get(accountId) ?? READING;
}
