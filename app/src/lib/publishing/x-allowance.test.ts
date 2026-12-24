import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';
import { fakeRooms } from '@/test/fake-rooms';

/**
 * What the installation lets out to X, where every post is billed to us: ten posts a day for one account, sixty units
 * a month for one organisation (five hundred for the operator's own), five hundred units a day for everyone together.
 * A post costs one unit, and thirteen when its words hold a link.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, env: null as Record<string, unknown> | null, told: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: state.env }) }));

const { takeXPost } = await import('./x-allowance');

const ORG = '11111111-1111-4111-8111-111111111111';
const OPERATORS = '22222222-2222-4222-8222-222222222222';
const OPERATOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CUSTOMER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DAY = 24 * 60 * 60_000;
const LINK = 'Order at https://shop.example.com';

const post = (over: { orgId?: string; accountId?: string; text?: string } = {}) => takeXPost({ orgId: ORG, accountId: 'account-1', text: 'Fresh bread', ...over });
const times = async <T>(n: number, ask: (i: number) => Promise<T>): Promise<T[]> => {
  const answers: T[] = [];
  for (let i = 0; i < n; i++) answers.push(await ask(i));
  return answers;
};
const orgOf = (n: number): string => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 10) });
  vi.stubEnv('X_POST_LIMITS', '1');
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', OPERATOR);
  state.env = { LIVE_ROOM: fakeRooms().binding };
  state.told = [];
  state.db = fakeDatabase();
  state.db.tables.memberships = [
    { org_id: ORG, user_id: CUSTOMER, role: 'owner' },
    { org_id: OPERATORS, user_id: OPERATOR, role: 'owner' },
  ];
});

describe('takeXPost', () => {
  it('lets one account have ten posts in a day, and the eleventh the day after', async () => {
    expect(await times(11, () => post())).toEqual([...Array<null>(10).fill(null), 'pub.err.xDay']);
    expect(await post({ accountId: 'account-2' })).toBeNull();
    vi.advanceTimersByTime(DAY);
    expect(await post()).toBeNull();
  });

  it('lets an organisation have sixty units a month over its accounts, a post with a link taking thirteen', async () => {
    const onItsOwnAccount = (text: string) => (i: number) => post({ accountId: `${text}-${i}`, text });
    expect(await times(5, onItsOwnAccount(LINK))).toEqual([null, null, null, null, 'pub.err.xMonth']);
    // eight units are left: a link no longer fits, eight plain posts still do
    expect(await times(9, onItsOwnAccount('Fresh bread'))).toEqual([...Array<null>(8).fill(null), 'pub.err.xMonth']);
    vi.advanceTimersByTime(30 * DAY);
    expect(await post({ text: LINK })).toBeNull();
  });

  it('gives the organisation the operator owns five hundred, and a customer that only counts the operator among its members sixty', async () => {
    const links = (orgId: string) => times(6, (i) => post({ orgId, accountId: `${orgId}-${i}`, text: LINK }));
    state.db.tables.memberships?.push({ org_id: ORG, user_id: OPERATOR, role: 'member' });
    expect(await links(OPERATORS)).toEqual(Array<null>(6).fill(null));
    expect((await links(ORG)).filter((answer) => answer === null)).toHaveLength(4);
  });

  it('stops every organisation once five hundred units went out in a day, whoever they belong to', async () => {
    // 38 links from as many organisations are 494 units; six plain posts end the day
    expect(await times(38, (n) => post({ orgId: orgOf(n), text: LINK }))).toEqual(Array<null>(38).fill(null));
    expect(await times(7, (n) => post({ orgId: orgOf(100 + n) }))).toEqual([...Array<null>(6).fill(null), 'pub.err.xPaused']);
    vi.advanceTimersByTime(DAY);
    expect(await post()).toBeNull();
  });

  it('gives the last place to one of two posts that ask at once', async () => {
    await times(9, () => post());
    expect((await Promise.all([post(), post()])).filter((answer) => answer === null)).toHaveLength(1);
  });

  it('holds nothing back and counts nothing while its switch is off', async () => {
    vi.stubEnv('X_POST_LIMITS', '');
    expect(await times(12, () => post())).toEqual(Array<null>(12).fill(null));
    vi.stubEnv('X_POST_LIMITS', '1');
    expect(await post()).toBeNull();
  });
});
