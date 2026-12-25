'use client';

import { useEffect, useRef } from 'react';

import type { DraftAccount } from '@/lib/publishing/draft';

/**
 * ── What every publish window does while it is open (ADR-122) ────────────────
 *
 * An account connected in another tab is read as the person comes back, and takes its place in the window's row: the
 * clip's window and a story's window both ask for it the same way.
 */

/** Reads the run's accounts again as the person comes back to the tab; coming back fires two events, and they are one read. */
export function useReadOnReturn(read: () => Promise<void>): void {
  useEffect(() => {
    let reading = false;
    const again = (): void => {
      if (reading || document.visibilityState !== 'visible') return;
      reading = true;
      void read().finally(() => {
        reading = false;
      });
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [read]);
}

/** Tells the window of an account that was not in its row before: shown, never turned on, since where a clip goes is the person's to say. */
export function useJoinedAccounts(accounts: readonly DraftAccount[], onJoined: (account: DraftAccount) => void): void {
  const known = useRef<ReadonlySet<string>>(new Set(accounts.map((account) => account.id)));
  // run again whenever it is asked: what is known moves on with each run, so an account is told of once
  useEffect(() => {
    const joined = accounts.find((account) => !known.current.has(account.id));
    known.current = new Set(accounts.map((account) => account.id));
    if (joined) onJoined(joined);
  }, [accounts, onJoined]);
}
