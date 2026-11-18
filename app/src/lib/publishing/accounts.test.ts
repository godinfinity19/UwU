import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * An account's token, kept usable (ADR-118), at `reachAccount`: an in-memory Supabase records every query and the
 * platforms' renewals are stubbed. Meta's token opens as it is; a short-lived token far from its end opens as it is;
 * one close to its end is renewed and written over the refresh token it came from, TikTok's new refresh token kept;
 * an ended or refused grant marks the account; a call refused because another call renewed first takes that call's
 * token instead of marking anything; and a platform whose app is not set up says so.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CHANNEL = 'a0000000-0000-4000-8000-000000000011';
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const inMinutes = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  renewals: {} as Record<string, unknown>,
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('./renewal', () => ({ renewalFor: (platform: string) => state.renewals[platform] ?? { kind: 'lasting' } }));

const { reachAccount } = await import('./accounts');

const account = (overrides: Row = {}): Row => ({
  id: CHANNEL,
  org_id: ORG,
  platform: 'youtube',
  external_id: 'UCa1b2c3d4e5f6g7h8i9j0kL',
  name: 'Corner Shop',
  handle: '@cornershop',
  parent_id: null,
  token_ciphertext: 'sealed(access-1)',
  token_expires_at: inMinutes(50),
  refresh_ciphertext: 'sealed(refresh-1)',
  refresh_expires_at: null,
  status: 'connected',
  last_error: null,
  ...overrides,
});

const row = (): Row | undefined => state.db.tables.publishing_accounts?.[0];

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [account()];
  state.renewals = {};
});

describe('reachAccount', () => {
  it('opens Meta’s lasting token as it is', async () => {
    state.db.tables.publishing_accounts = [account({ platform: 'facebook', external_id: '1234', token_ciphertext: 'sealed(page-access)', token_expires_at: null, refresh_ciphertext: null })];
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ platform: 'facebook', token: 'page-access' });
  });

  it('opens a short-lived token far from its end without renewing it', async () => {
    const renew = vi.fn();
    state.renewals.youtube = { kind: 'renewable', renew };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ token: 'access-1', handle: '@cornershop' });
    expect(renew).not.toHaveBeenCalled();
  });

  it('renews a token close to its end, and writes it only over the refresh token it came from', async () => {
    state.db.tables.publishing_accounts = [account({ token_expires_at: inMinutes(2) })];
    const renew = vi.fn(async () => ({ ok: true, value: { accessToken: 'access-2', accessExpiresAt: inMinutes(60), refreshToken: null, refreshExpiresAt: null } }));
    state.renewals.youtube = { kind: 'renewable', renew };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ token: 'access-2' });
    expect(renew).toHaveBeenCalledWith('refresh-1', NOW);
    expect(row()).toMatchObject({ token_ciphertext: 'sealed(access-2)', token_expires_at: inMinutes(60), refresh_ciphertext: 'sealed(refresh-1)' });
    const write = state.db.queries.find((query) => query.op === 'update');
    expect(write?.filters).toContainEqual(['refresh_ciphertext', 'eq', 'sealed(refresh-1)']);
    expect(write?.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('keeps the new refresh token TikTok hands back, with its end', async () => {
    state.db.tables.publishing_accounts = [account({ platform: 'tiktok', token_expires_at: inMinutes(-1), refresh_expires_at: inMinutes(60 * 24 * 100) })];
    state.renewals.tiktok = {
      kind: 'renewable',
      renew: async () => ({ ok: true, value: { accessToken: 'act.2', accessExpiresAt: inMinutes(120), refreshToken: 'rft.2', refreshExpiresAt: inMinutes(60 * 24 * 180) } }),
    };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ token: 'act.2' });
    expect(row()).toMatchObject({ refresh_ciphertext: 'sealed(rft.2)', refresh_expires_at: inMinutes(60 * 24 * 180) });
  });

  it('marks the account when the platform no longer renews its grant', async () => {
    state.db.tables.publishing_accounts = [account({ token_expires_at: inMinutes(1) })];
    state.renewals.youtube = { kind: 'renewable', renew: async () => ({ ok: false, error: { kind: 'expired', detail: 'Token has been expired or revoked.' } }) };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toEqual({ ok: false, key: 'pub.err.expired' });
    expect(row()).toMatchObject({ status: 'error', last_error: 'Token has been expired or revoked.' });
  });

  it('marks the account without asking when its refresh token has ended', async () => {
    const renew = vi.fn();
    state.db.tables.publishing_accounts = [account({ platform: 'tiktok', token_expires_at: inMinutes(-30), refresh_expires_at: inMinutes(-1) })];
    state.renewals.tiktok = { kind: 'renewable', renew };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toEqual({ ok: false, key: 'pub.err.expired' });
    expect(renew).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ status: 'error' });
  });

  it('takes the token another call kept when its own renewal was refused for a replaced refresh token', async () => {
    state.db.tables.publishing_accounts = [account({ platform: 'tiktok', token_expires_at: inMinutes(-1), refresh_expires_at: inMinutes(60 * 24 * 100) })];
    state.renewals.tiktok = {
      kind: 'renewable',
      renew: async () => {
        // the other call renewed first and wrote its tokens; TikTok refuses the refresh token this call sent
        Object.assign(state.db.tables.publishing_accounts?.[0] ?? {}, { token_ciphertext: 'sealed(act.other)', token_expires_at: inMinutes(120), refresh_ciphertext: 'sealed(rft.other)' });
        return { ok: false, error: { kind: 'expired', detail: 'refresh token is invalid' } };
      },
    };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ token: 'act.other' });
    expect(row()).toMatchObject({ status: 'connected' });
  });

  it('says publishing is not set up when the platform’s app is missing here', async () => {
    state.db.tables.publishing_accounts = [account({ token_expires_at: inMinutes(1) })];
    state.renewals.youtube = { kind: 'not-set-up', missing: ['YOUTUBE_OAUTH_CLIENT_SECRET'] };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await reachAccount(ORG, CHANNEL, NOW)).toEqual({ ok: false, key: 'pub.err.notSetUp' });
    expect(String(logged.mock.calls[0]?.[0])).toContain('YOUTUBE_OAUTH_CLIENT_SECRET');
    logged.mockRestore();
  });

  it('reads only the organisation’s own account', async () => {
    expect(await reachAccount('99999999-9999-4999-8999-999999999999', CHANNEL, NOW)).toEqual({ ok: false, key: 'err.notFound' });
  });
});
