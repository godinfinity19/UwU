'use client';

import { useEffect, useState } from 'react';

/**
 * Client-only polling clock.
 *
 * Returns `null` for the countdown until after mount, so the server-rendered
 * markup contains no time-dependent text — that is what keeps hydration clean.
 * `tick` increments on every interval, which is the hook a real implementation
 * would hang its refetch on.
 */
export function usePoll(intervalMs: number, enabled = true): { tick: number; secondsLeft: number | null } {
  const [tick, setTick] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      setSecondsLeft(null);
      return;
    }
    const total = Math.round(intervalMs / 1_000);
    setSecondsLeft(total);

    const second = window.setInterval(() => {
      setSecondsLeft((s) => (s === null ? total : s <= 1 ? total : s - 1));
    }, 1_000);

    const poll = window.setInterval(() => setTick((t) => t + 1), intervalMs);

    return () => {
      window.clearInterval(second);
      window.clearInterval(poll);
    };
  }, [intervalMs, enabled]);

  return { tick, secondsLeft };
}
