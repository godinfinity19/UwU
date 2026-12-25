import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { fail } from '@/lib/action-result';

import RunsPage from './page';

const reads = vi.hoisted(() => ({ accounts: vi.fn(), publications: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/org/session', () => ({ session: async () => ({ orgId: 'o', userId: 'u', role: 'owner' }) }));
vi.mock('@/lib/publishing/accounts', () => ({ listAccounts: reads.accounts }));
vi.mock('@/lib/publishing/publications', () => ({ recentPublications: reads.publications }));
vi.mock('./runs-view', () => ({ RunsView: () => null }));

const handed = async (): Promise<unknown> => ((await RunsPage()) as ReactElement<{ publishing: unknown }>).props.publishing;

describe('the publishing the Processing page hands its view', () => {
  it('is the accounts and publications read', async () => {
    reads.accounts.mockResolvedValue([]);
    reads.publications.mockResolvedValue([]);
    expect(await handed()).toEqual({ accounts: [], publications: [] });
  });

  it.each([
    ['accounts', () => reads.accounts.mockResolvedValue(fail('err.unexpected'))],
    ['publications', () => reads.publications.mockResolvedValue(fail('err.unexpected'))],
  ])('is said to be unread when the %s cannot be read, never left out', async (_read, arrange) => {
    reads.accounts.mockResolvedValue([]);
    reads.publications.mockResolvedValue([]);
    arrange();
    expect(await handed()).toBe('unread');
  });
});
