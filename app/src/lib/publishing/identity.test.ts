import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-08T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const PICTURE = 'https://yt3.ggpht.com/abc123=s240-c-k-c0x00ffffff-no-rj';
const channelId = (n: number): string => `UC${String(n).padStart(22, 'a')}`;
const accountId = (n: number): string => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

type Reached = { id: string; platform: 'youtube'; externalId: string; name: string; handle: string | null; token: string; parentId: null };

const state: {
  db: FakeDatabase;
  reach: (orgId: string, id: string) => Reached | { ok: false; key: string };
  expired: Array<{ orgId: string; id: string; detail: string }>;
} = { db: fakeDatabase(), reach: () => ({ ok: false, key: 'err.notFound' }), expired: [] };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({ encryptSecret: (plain: string) => `sealed(${plain})`, decryptSecret: (sealed: string) => sealed }));
const told: unknown[][] = [];
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }));
vi.mock('./accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./accounts')>()),
  reachAccount: async (orgId: string, id: string) => state.reach(orgId, id),
  markExpired: async (orgId: string, id: string, detail: string) => {
    state.expired.push({ orgId, id, detail });
  },
}));

const { refreshIdentities, keepIdentity, IDENTITIES_PER_MINUTE } = await import('./identity');

/**
 * A YouTube channel's identity read again at its seam (W-150, YouTube's policies III.E.4): what is due (15 days, a day
 * for a channel kept without a picture, nothing touched in the last ten minutes, connected YouTube channels only), one
 * `channels.list` each through the channel's own sign-in, the name, handle and picture written within the channel's
 * own organisation, a sign-in that no longer reads the channel marked, a quota that stops the minute, and a failure
 * that leaves the channel waiting ten minutes instead of every minute. `fetch` is a fake that answers like the Data API.
 */

const channelRow = (n: number, overrides: Row = {}): Row => ({
  id: accountId(n),
  org_id: ORG,
  platform: 'youtube',
  external_id: channelId(n),
  name: `Channel ${n}`,
  handle: `@channel${n}`,
  status: 'connected',
  picture_url: null,
  identity_at: ago(19 * DAY),
  updated_at: ago(2 * 60 * 60_000),
  ...overrides,
});

type Answer = { status: number; body: unknown };
const ok = (n: number, snippet: Record<string, unknown> = {}): Answer => ({
  status: 200,
  body: { items: [{ id: channelId(n), snippet: { title: `Channel ${n} renamed`, customUrl: `@channel${n}`, thumbnails: { medium: { url: PICTURE } }, ...snippet } }] },
});
const googleError = (status: number, reason: string): Answer => ({ status, body: { error: { code: status, message: reason, errors: [{ reason }] } } });

/** A fake Data API answering `channels.list` by the token it is sent: each channel's sign-in carries its own token. */
function youtube(answers: Record<string, Answer>): string[] {
  const tokens: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const parsed = new URL(String(url));
    if (!parsed.pathname.endsWith('/channels') || parsed.searchParams.get('mine') !== 'true') throw new Error(`unexpected call ${url}`);
    const token = String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '');
    tokens.push(token);
    const answer = answers[token] ?? { status: 500, body: { error: { code: 500, message: 'backend' } } };
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  });
  return tokens;
}

const reachEvery = (orgId: string, id: string): Reached => ({
  id,
  platform: 'youtube',
  externalId: (state.db.tables.publishing_accounts ?? []).find((row) => row.id === id && row.org_id === orgId)?.external_id as string,
  name: 'Channel',
  handle: null,
  token: `token-${id}`,
  parentId: null,
});

const rowOf = (n: number, org = ORG): Row | undefined => (state.db.tables.publishing_accounts ?? []).find((row) => row.id === accountId(n) && row.org_id === org);
const writes = () => state.db.queries.filter((query) => query.table === 'publishing_accounts' && query.op === 'update');

describe('refreshIdentities', () => {
  beforeEach(() => {
    state.db = fakeDatabase();
    state.reach = reachEvery;
    state.expired = [];
    told.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads again a channel connected before pictures were kept, and keeps its face, name and handle within its own organisation', async () => {
    state.db.tables.publishing_accounts = [channelRow(1)];
    const tokens = youtube({ [`token-${accountId(1)}`]: ok(1) });

    expect(await refreshIdentities({ now: NOW })).toBe(1);

    expect(tokens).toEqual([`token-${accountId(1)}`]);
    expect(rowOf(1)).toMatchObject({ name: 'Channel 1 renamed', handle: '@channel1', picture_url: PICTURE, identity_at: new Date(NOW).toISOString() });
    const [write] = writes();
    expect(write?.filters).toEqual(expect.arrayContaining([['org_id', 'eq', ORG], ['id', 'eq', accountId(1)]]));
  });

  it('reads only what is due: a day before the 15 the policy promises for a channel with a picture, a day for one without, never one touched in the last ten minutes', async () => {
    state.db.tables.publishing_accounts = [
      channelRow(1, { picture_url: PICTURE, identity_at: ago(13 * DAY) }),
      channelRow(2, { picture_url: PICTURE, identity_at: ago(16 * DAY) }),
      channelRow(6, { picture_url: PICTURE, identity_at: ago(14 * DAY + 60_000) }),
      channelRow(3, { identity_at: ago(12 * 60 * 60_000) }),
      channelRow(4, { identity_at: ago(2 * DAY), updated_at: ago(5 * 60_000) }),
      channelRow(5, { identity_at: ago(2 * DAY) }),
    ];
    const tokens = youtube({ [`token-${accountId(2)}`]: ok(2), [`token-${accountId(5)}`]: ok(5), [`token-${accountId(6)}`]: ok(6) });

    expect(await refreshIdentities({ now: NOW })).toBe(3);

    // the longest unread first
    expect(tokens).toEqual([`token-${accountId(2)}`, `token-${accountId(6)}`, `token-${accountId(5)}`]);
  });

  it('asks about connected YouTube channels only, in every organisation, each within its own', async () => {
    state.db.tables.publishing_accounts = [
      channelRow(1, { platform: 'tiktok' }),
      channelRow(2, { status: 'error' }),
      channelRow(3, { org_id: OTHER_ORG }),
    ];
    const tokens = youtube({ [`token-${accountId(3)}`]: ok(3) });

    expect(await refreshIdentities({ now: NOW })).toBe(1);

    expect(tokens).toEqual([`token-${accountId(3)}`]);
    expect(rowOf(3, OTHER_ORG)).toMatchObject({ picture_url: PICTURE });
    expect(writes()[0]?.filters).toEqual(expect.arrayContaining([['org_id', 'eq', OTHER_ORG]]));
  });

  it(`reads at most ${IDENTITIES_PER_MINUTE} channels a minute, the longest unread first`, async () => {
    state.db.tables.publishing_accounts = Array.from({ length: 7 }, (_, i) => channelRow(i + 1, { identity_at: ago((10 + i) * DAY) }));
    const tokens = youtube(Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`token-${accountId(i + 1)}`, ok(i + 1)])));

    expect(await refreshIdentities({ now: NOW })).toBe(IDENTITIES_PER_MINUTE);

    expect(tokens).toEqual([7, 6, 5, 4, 3].map((n) => `token-${accountId(n)}`));
  });

  it('marks the account when its sign-in names another channel or none, or no longer lets the channel be read, and keeps nothing', async () => {
    state.db.tables.publishing_accounts = [1, 2, 3, 4].map((n) => channelRow(n));
    youtube({
      [`token-${accountId(1)}`]: ok(9),
      [`token-${accountId(2)}`]: { status: 200, body: { items: [] } },
      [`token-${accountId(3)}`]: googleError(401, 'authError'),
      [`token-${accountId(4)}`]: googleError(403, 'insufficientPermissions'),
    });

    expect(await refreshIdentities({ now: NOW })).toBe(0);

    expect(state.expired.map((marked) => marked.id).sort()).toEqual([1, 2, 3, 4].map(accountId));
    expect(state.expired.find((marked) => marked.id === accountId(1))?.detail).toBe('the sign-in names another channel now');
    expect(writes().filter((query) => Object.hasOwn(query.values as object, 'identity_at'))).toEqual([]);
  });

  it('stops the minute at the project’s quota, and marks the channel tried so it waits ten minutes', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { identity_at: ago(20 * DAY) }), channelRow(2)];
    const tokens = youtube({ [`token-${accountId(1)}`]: googleError(403, 'quotaExceeded'), [`token-${accountId(2)}`]: ok(2) });

    expect(await refreshIdentities({ now: NOW })).toBe(0);

    expect(tokens).toEqual([`token-${accountId(1)}`]);
    expect(rowOf(1)).toMatchObject({ updated_at: new Date(NOW).toISOString(), picture_url: null });
    expect(state.expired).toEqual([]);
  });

  it('leaves a channel Google could not answer for connected and tried, and goes on to the next', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { identity_at: ago(20 * DAY) }), channelRow(2)];
    const tokens = youtube({ [`token-${accountId(2)}`]: ok(2) });

    expect(await refreshIdentities({ now: NOW })).toBe(1);

    expect(tokens).toEqual([`token-${accountId(1)}`, `token-${accountId(2)}`]);
    expect(rowOf(1)).toMatchObject({ status: 'connected', updated_at: new Date(NOW).toISOString(), picture_url: null });
    expect(rowOf(2)).toMatchObject({ picture_url: PICTURE });

    // the next minute, ten minutes not yet gone, the tried channel waits
    const nextMinute = youtube({});
    expect(await refreshIdentities({ now: NOW + 60_000 })).toBe(0);
    expect(nextMinute).toEqual([]);
  });

  it('leaves a sign-in that could not be renewed to `reachAccount`, and marks any other reach failure as tried', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { identity_at: ago(20 * DAY) }), channelRow(2)];
    state.reach = (_orgId, id) => ({ ok: false, key: id === accountId(1) ? 'pub.err.expired' : 'pub.err.notSetUp' });
    const tokens = youtube({});

    expect(await refreshIdentities({ now: NOW })).toBe(0);

    expect(tokens).toEqual([]);
    expect(rowOf(1)?.updated_at).toBe(ago(2 * 60 * 60_000));
    expect(rowOf(2)?.updated_at).toBe(new Date(NOW).toISOString());
  });

  it('stops once the minute’s time is spent', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { identity_at: ago(20 * DAY) }), channelRow(2)];
    const tokens = youtube({ [`token-${accountId(1)}`]: ok(1), [`token-${accountId(2)}`]: ok(2) });
    let tick = 0;
    const clock = (): number => (tick += 6_000);

    expect(await refreshIdentities({ now: NOW, budgetMs: 10_000, clock })).toBe(1);
    expect(tokens).toEqual([`token-${accountId(1)}`]);
  });

  it('never throws: a database it cannot read is a minute with nothing read', async () => {
    state.db.tables.publishing_accounts = [channelRow(1)];
    state.db.failures.publishing_accounts = { code: '57014', message: 'canceling statement due to statement timeout' };
    const tokens = youtube({});

    expect(await refreshIdentities({ now: NOW })).toBe(0);
    expect(tokens).toEqual([]);
  });

  it('never throws: a channel whose read breaks is told and marked tried, and the ones behind it are read (BUG-77)', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { identity_at: ago(20 * DAY) }), channelRow(2, { org_id: OTHER_ORG })];
    const broke = new Error('sealed with a key nobody has');
    state.reach = (orgId, id) => {
      if (id === accountId(1)) throw broke;
      return reachEvery(orgId, id);
    };
    youtube({ [`token-${accountId(2)}`]: ok(2) });

    expect(await refreshIdentities({ now: NOW })).toBe(1);

    expect(rowOf(2, OTHER_ORG)).toMatchObject({ name: 'Channel 2 renamed' });
    expect(rowOf(1)?.updated_at).toBe(new Date(NOW).toISOString());
    expect(told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'publishing', op: 'identity' }, { cause: broke }]]);
  });
});

describe('keepIdentity', () => {
  beforeEach(() => {
    state.db = fakeDatabase();
  });

  it('keeps a picture only from YouTube’s picture hosts, a name that reads as empty never, and the time it was read', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { picture_url: PICTURE })];

    expect(await keepIdentity(ORG, accountId(1), { name: '  ', handle: null, picture: 'https://evil.example.com/a.jpg' }, '2026-12-08T12:00:00.000Z')).toBe(true);

    expect(rowOf(1)).toMatchObject({ name: 'Channel 1', handle: null, picture_url: null, identity_at: '2026-12-08T12:00:00.000Z' });
  });

  it('writes nothing in another organisation', async () => {
    state.db.tables.publishing_accounts = [channelRow(1, { org_id: OTHER_ORG })];

    expect(await keepIdentity(ORG, accountId(1), { name: 'Taken', handle: '@taken', picture: PICTURE }, '2026-12-08T12:00:00.000Z')).toBe(true);

    expect(rowOf(1, OTHER_ORG)).toMatchObject({ name: 'Channel 1', picture_url: null });
  });
});
