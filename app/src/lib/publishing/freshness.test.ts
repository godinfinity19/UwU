import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const accountId = (n: number): string => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

const state: {
  db: FakeDatabase;
  removed: Array<{ orgId: string; id: string }>;
  revoked: Array<{ platform: string; access: string }>;
  refuseRemove: Set<string>;
  revokeThrows: boolean;
  removeThrows: Error | null;
} = { db: fakeDatabase(), removed: [], revoked: [], refuseRemove: new Set(), revokeThrows: false, removeThrows: null };

const told: unknown[][] = [];

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }));
vi.mock('./accounts', () => ({
  removeAccount: async (orgId: string, id: string) => {
    if (state.removeThrows) throw state.removeThrows;
    if (state.refuseRemove.has(id)) return { ok: false, key: 'err.save' };
    state.removed.push({ orgId, id });
    return { name: 'Channel', platform: 'youtube', tokens: { access: `access-${id}`, refresh: `refresh-${id}` } };
  },
}));
vi.mock('./sign-in', () => ({
  revokeGrant: async (platform: string, tokens: { access: string }) => {
    if (state.revokeThrows) throw new Error('google refused');
    state.revoked.push({ platform, access: tokens.access });
  },
}));

const { COPY_LIFE_MS, forgetFallenChannels, FORGET_AFTER_MS, POLICY_DELETE_WITHIN_MS, FORGETS_PER_MINUTE } = await import('./freshness');
const { IDENTITY_DUE_AFTER_MS, IDENTITY_EVERY_MS } = await import('./identity');

/**
 * A fallen YouTube channel forgotten at its seam (W-150): ten days after its sign-in stopped working it is removed
 * the way Disconnect removes it, within its own organisation, and its grant revoked; nothing younger, nothing
 * connected, no other platform; a fallen channel with no time gets its clock started; every channel forgotten leaves
 * a line in the logs; and the fresh read plus the ten days stays inside YouTube's 30.
 */

const fallen = (n: number, overrides: Row = {}): Row => ({
  id: accountId(n),
  org_id: ORG,
  platform: 'youtube',
  status: 'error',
  error_since: ago(11 * DAY),
  ...overrides,
});

describe('forgetFallenChannels', () => {
  beforeEach(() => {
    state.db = fakeDatabase();
    state.removed = [];
    state.revoked = [];
    state.refuseRemove = new Set();
    state.revokeThrows = false;
    state.removeThrows = null;
    told.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the policy: a grant learnt withdrawn at the latest fresh read is forgotten inside 30 days', () => {
    expect(FORGET_AFTER_MS).toBe(10 * DAY);
    expect(IDENTITY_EVERY_MS + FORGET_AFTER_MS).toBeLessThanOrEqual(POLICY_DELETE_WITHIN_MS);
    // and our own copies of the database with it, from the day the read is due
    expect(IDENTITY_DUE_AFTER_MS + FORGET_AFTER_MS + COPY_LIFE_MS).toBeLessThan(POLICY_DELETE_WITHIN_MS);
  });

  it('removes a channel fallen ten days ago within its own organisation, then revokes its grant', async () => {
    state.db.tables.publishing_accounts = [fallen(1), fallen(2, { org_id: OTHER_ORG })];

    expect(await forgetFallenChannels({ now: NOW })).toBe(2);

    expect(state.removed).toEqual(expect.arrayContaining([{ orgId: ORG, id: accountId(1) }, { orgId: OTHER_ORG, id: accountId(2) }]));
    expect(state.revoked).toEqual(expect.arrayContaining([{ platform: 'youtube', access: `access-${accountId(1)}` }]));
  });

  it('keeps a channel fallen less than ten days ago, a connected one and another platform', async () => {
    state.db.tables.publishing_accounts = [
      fallen(1, { error_since: ago(9 * DAY) }),
      fallen(2, { status: 'connected', error_since: null }),
      fallen(3, { platform: 'tiktok' }),
    ];

    expect(await forgetFallenChannels({ now: NOW })).toBe(0);
    expect(state.removed).toEqual([]);
  });

  it('starts the ten days of a channel marked before its fall had a time, and forgets it only after them', async () => {
    state.db.tables.publishing_accounts = [fallen(1, { error_since: null })];

    expect(await forgetFallenChannels({ now: NOW })).toBe(0);
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({ error_since: new Date(NOW).toISOString() });

    expect(await forgetFallenChannels({ now: NOW + FORGET_AFTER_MS + 60_000 })).toBe(1);
  });

  it('forgets at most a few a minute, the oldest first', async () => {
    state.db.tables.publishing_accounts = Array.from({ length: FORGETS_PER_MINUTE + 2 }, (_, i) => fallen(i + 1, { error_since: ago((20 - i) * DAY) }));

    expect(await forgetFallenChannels({ now: NOW })).toBe(FORGETS_PER_MINUTE);
    expect(state.removed[0]).toEqual({ orgId: ORG, id: accountId(1) });
  });

  it('counts a channel removed even when the revoke is refused, and goes on when one cannot be removed', async () => {
    state.db.tables.publishing_accounts = [fallen(1), fallen(2, { error_since: ago(12 * DAY) })];
    state.refuseRemove.add(accountId(2));
    state.revokeThrows = true;

    expect(await forgetFallenChannels({ now: NOW })).toBe(1);
    expect(state.removed).toEqual([{ orgId: ORG, id: accountId(1) }]);
  });

  it('never throws: a removal that breaks ends the minute’s forgetting, and is told', async () => {
    state.db.tables.publishing_accounts = [fallen(1)];
    state.removeThrows = new Error('database unreachable');

    expect(await forgetFallenChannels({ now: NOW })).toBe(0);
    expect(told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'publishing', op: 'forget' }, { cause: state.removeThrows }]]);
  });

  it('leaves a line in the logs for each channel it forgets, naming it and its organisation', async () => {
    state.db.tables.publishing_accounts = [fallen(1), fallen(2, { error_since: ago(9 * DAY) })];

    await forgetFallenChannels({ now: NOW });

    const lines = vi.mocked(console.warn).mock.calls.map((call) => String(call[0]));
    expect(lines).toEqual([expect.stringContaining(accountId(1))]);
    expect(lines[0]).toContain(ORG);
  });
});
