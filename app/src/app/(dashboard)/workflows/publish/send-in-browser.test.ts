import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ok } from '@/lib/action-result';

import type { DraftAccount } from '@/lib/publishing/draft';
import { carrySends } from './send-in-browser';
import type { Sending } from './send-progress';

/** A publish window's requests, carried one after another, the page asked not to leave while they go (ADR-170). */

vi.mock('@/lib/observability/client', () => ({ reportTrouble: vi.fn() }));

const page = { addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout };
const account = (id: string) => ({ id }) as DraftAccount;
const answerFor = (id: string, status: 'published' | 'failed') => ok({ outcomes: [{ accountId: id, status, key: null }] });

beforeEach(() => {
  page.addEventListener.mockReset();
  page.removeEventListener.mockReset();
  vi.stubGlobal('window', page);
});

describe('carrying a window’s requests', () => {
  const start = (): Sending => ({ rows: [{ account: account('a'), sent: null, story: 1 }, { account: account('a'), sent: null, story: 2 }], at: 0, scheduled: false });

  it('writes each answer to the rows of its own request, one account’s two stories apart', async () => {
    let state = start();
    const flights: number[] = [];
    const after = vi.fn();
    await carrySends(
      [
        { accounts: [account('a')], post: async () => answerFor('a', 'published') },
        { accounts: [account('a')], post: async () => answerFor('a', 'failed') },
      ],
      (change) => {
        state = change(state);
        flights.push(state.flight ?? 0);
      },
      after,
    );

    expect(state.at).toBe(2);
    expect(flights[0]).toBe(1);
    expect(state.rows.map((row) => row.sent)).toEqual([
      { kind: 'answered', status: 'published', key: null },
      { kind: 'answered', status: 'failed', key: null },
    ]);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it('asks the browser to hold the page while they go, and lets go after, a failure included', async () => {
    const held = () => page.addEventListener.mock.calls[0]?.[1];
    await expect(
      carrySends(
        [{ accounts: [account('a')], post: async () => answerFor('a', 'published') }],
        () => {
          throw new Error('drawing failed');
        },
        () => {},
      ),
    ).rejects.toThrow('drawing failed');
    expect(page.addEventListener).toHaveBeenCalledWith('beforeunload', expect.any(Function));
    expect(page.removeEventListener).toHaveBeenCalledWith('beforeunload', held());
  });
});
