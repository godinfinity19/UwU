'use client';

import { useEffect, useState } from 'react';

import type { Failure, Found } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import type { PublishingPlatform } from '@/types/db';

import type { DraftAccount } from './draft';

/**
 * ── What the window reads of an account as it opens (ADR-118, ADR-121) ──────
 *
 * A TikTok account's settings (its guidelines ask the post page to read them every time) and a Pinterest account's
 * boards (a Pin goes on one): read once for each account of the platform when the window opens; an account not
 * answered yet is still being read, and one that could not be read says why.
 */

export type AccountRead<T> =
  | { readonly status: 'reading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'failed'; readonly key: MessageKey };

const READING = { status: 'reading' } as const;

/** Each account of `platform`, read once with `read` when the window opens. */
export function useAccountReads<T>(
  accounts: readonly DraftAccount[],
  platform: PublishingPlatform,
  // `ActionResult<T>` itself, spelled out: a generic T leaves its conditional unresolved
  read: (accountId: string) => Promise<Found<T> | Failure>,
): (accountId: string) => AccountRead<T> {
  const ids = accounts
    .filter((account) => account.platform === platform)
    .map((account) => account.id)
    .join(',');
  const [states, setStates] = useState<ReadonlyMap<string, AccountRead<T>>>(() => new Map());

  useEffect(() => {
    let live = true;
    const keep = (id: string, state: AccountRead<T>): void => {
      if (live) setStates((now) => new Map(now).set(id, state));
    };
    for (const id of ids ? ids.split(',') : []) {
      void read(id).then(
        (res) => keep(id, res.ok ? { status: 'ready', value: res.value } : { status: 'failed', key: res.key }),
        // no answer at all (the network, a deploy in between): the account is not offered this time
        () => keep(id, { status: 'failed', key: 'pub.err.unreachable' }),
      );
    }
    return () => {
      live = false;
    };
  }, [ids, read]);

  return (accountId) => states.get(accountId) ?? READING;
}
