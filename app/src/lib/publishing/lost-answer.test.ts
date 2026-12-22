import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ASK_WAITS_MS, askAfterLoss } from './lost-answer';

/** A platform asked about a request it did not answer (ISSUES BUG-72): after a wait, a few times at most, until it says something. */

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('askAfterLoss', () => {
  it('waits before every ask, and stops at the first thing the platform says', async () => {
    const askedAt: number[] = [];
    const said = askAfterLoss(async () => {
      askedAt.push(Date.now());
      return askedAt.length === 2 ? 'made' : null;
    });
    await vi.runAllTimersAsync();
    expect(await said).toBe('made');
    expect(askedAt).toEqual([3_000, 8_000]);
  });

  it('gives up after its last wait', async () => {
    const ask = vi.fn(async () => null);
    const said = askAfterLoss(ask);
    await vi.runAllTimersAsync();
    expect(await said).toBeNull();
    expect(ask).toHaveBeenCalledTimes(ASK_WAITS_MS.length);
  });
});
