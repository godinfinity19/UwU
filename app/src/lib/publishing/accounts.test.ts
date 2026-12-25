import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';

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
  troubles: [] as unknown[][],
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  // `resealed(x)` is what the key rotation makes of `sealed(x)`: another envelope of the same secret
  decryptSecret: (sealed: string) => sealed.replace(/^(?:re)?sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...told: unknown[]) => state.troubles.push(told) }));
vi.mock('./renewal', () => ({ renewalFor: (platform: string) => state.renewals[platform] ?? { kind: 'lasting' } }));

const { keepMetaPage, listAccounts, markExpired, reachAccount, removeAccount } = await import('./accounts');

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
  state.troubles = [];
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

  it('leaves the account as it is when its platform could not be asked, and tells that its sign-in was not renewed', async () => {
    state.db.tables.publishing_accounts = [account({ token_expires_at: inMinutes(1) })];
    state.renewals.youtube = { kind: 'renewable', renew: async () => ({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }) };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toEqual({ ok: false, key: 'pub.err.unreachable' });
    expect(row()).toMatchObject({ status: 'connected', last_error: null });
    expect(state.troubles).toEqual([['publishing.account', expect.stringContaining('fetch failed'), 'warning', { platform: 'youtube', kind: 'unreachable' }]]);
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

  /** A TikTok sign-in close to its end, and what another writer does while the platform renews it. */
  const renewingWhile = (change: (stored: Row) => void): void => {
    state.db.tables.publishing_accounts = [account({ platform: 'tiktok', token_expires_at: inMinutes(1), refresh_expires_at: inMinutes(60 * 24 * 100) })];
    state.renewals.tiktok = {
      kind: 'renewable',
      renew: async () => {
        change(row() ?? {});
        return { ok: true, value: { accessToken: 'access-2', accessExpiresAt: inMinutes(120), refreshToken: 'refresh-2', refreshExpiresAt: inMinutes(60 * 24 * 365) } };
      },
    };
  };

  it('keeps a renewal over a sign-in the key rotation sealed again meanwhile', async () => {
    renewingWhile((stored) => Object.assign(stored, { token_ciphertext: 'resealed(access-1)', refresh_ciphertext: 'resealed(refresh-1)' }));
    expect(await reachAccount(ORG, CHANNEL, NOW)).toMatchObject({ token: 'access-2' });
    expect(row()).toMatchObject({ token_ciphertext: 'sealed(access-2)', refresh_ciphertext: 'sealed(refresh-2)' });
  });

  it('leaves a newer sign-in kept meanwhile as it is', async () => {
    renewingWhile((stored) => Object.assign(stored, { token_ciphertext: 'sealed(access-9)', refresh_ciphertext: 'sealed(refresh-9)' }));
    await reachAccount(ORG, CHANNEL, NOW);
    expect(row()).toMatchObject({ token_ciphertext: 'sealed(access-9)', refresh_ciphertext: 'sealed(refresh-9)' });
  });

  it('says so in the log when the renewed sign-in could not be kept for a row that keeps changing', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let turns = 0;
    renewingWhile(() => {
      state.db.beforeWrite = (query) => {
        if (query.op === 'update') Object.assign(row() ?? {}, { refresh_ciphertext: ++turns % 2 ? 'resealed(refresh-1)' : 'sealed(refresh-1)' });
      };
    });
    await reachAccount(ORG, CHANNEL, NOW);
    expect(turns).toBe(3);
    expect(row()).toMatchObject({ token_ciphertext: 'sealed(access-1)' });
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('could not be kept'));
    expect(JSON.stringify(warned.mock.calls)).not.toMatch(/access-|refresh-/);
  });

  it('says publishing is not set up when the platform’s app is missing here', async () => {
    state.db.tables.publishing_accounts = [account({ token_expires_at: inMinutes(1) })];
    state.renewals.youtube = { kind: 'not-set-up', missing: ['YOUTUBE_OAUTH_CLIENT_SECRET'] };
    expect(await reachAccount(ORG, CHANNEL, NOW)).toEqual({ ok: false, key: 'pub.err.notSetUp' });
    expect(state.troubles).toEqual([['publishing.setup', expect.stringContaining('YOUTUBE_OAUTH_CLIENT_SECRET'), 'error', { platform: 'youtube' }]]);
  });

  it('reads only the organisation’s own account', async () => {
    expect(await reachAccount('99999999-9999-4999-8999-999999999999', CHANNEL, NOW)).toEqual({ ok: false, key: 'err.notFound' });
  });
});

/**
 * A Page connected again after its Instagram account was unlinked at Meta, or swapped for another (the owner's word,
 * 2026-12-25): the account and what was published on it stay, its key is used no more, and it comes back when the
 * Page does with it. Only the person's own Disconnect removes it.
 */
describe('keepMetaPage, when the Page comes back without the Instagram account it had', () => {
  const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
  const INSTAGRAM = 'a0000000-0000-4000-8000-000000000013';
  const THEIR_INSTAGRAM = 'a0000000-0000-4000-8000-000000000014';
  const WAITING = 'b0000000-0000-4000-8000-000000000024';
  const meta = { token_expires_at: null, refresh_ciphertext: null };
  const page = { id: '1234', name: 'Corner Shop', access_token: 'page-access' };
  const withInstagram = (id: string) => ({ ...page, instagram_business_account: { id, username: 'cornershop' } });
  const rowOf = (id: string): Row | undefined => state.db.tables.publishing_accounts?.find((kept) => kept.id === id);
  const instagramRows = (orgId = ORG): Row[] => (state.db.tables.publishing_accounts ?? []).filter((kept) => kept.platform === 'instagram' && kept.org_id === orgId);

  beforeEach(() => {
    state.db.tables.publishing_accounts = [
      account({ platform: 'facebook', external_id: '1234', ...meta }),
      account({ id: INSTAGRAM, platform: 'instagram', external_id: '5678', parent_id: CHANNEL, ...meta }),
      account({ id: THEIR_INSTAGRAM, org_id: OTHER_ORG, platform: 'instagram', external_id: '5678', parent_id: CHANNEL, ...meta }),
    ];
    state.db.tables.publications = [
      { id: 'b0000000-0000-4000-8000-000000000023', org_id: ORG, account_id: INSTAGRAM, status: 'published' },
      { id: WAITING, org_id: ORG, account_id: INSTAGRAM, status: 'scheduled' },
    ];
    state.db.objects[`covers/${ORG}/${WAITING}.jpg`] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
  });

  it('keeps the account, its publications and the cover that waits, and marks it unlinked', async () => {
    expect(await keepMetaPage(ORG, 'u-1', page)).toEqual({ page: 'Corner Shop', instagram: null });
    expect(rowOf(INSTAGRAM)).toMatchObject({ status: 'error', last_error: 'pub.err.unlinked' });
    expect(state.db.tables.publications).toHaveLength(2);
    expect(Object.keys(state.db.objects)).toHaveLength(1);
    expect(await listAccounts(ORG)).toContainEqual(expect.objectContaining({ id: INSTAGRAM, status: 'error', unlinked: true }));
  });

  it('uses its key no more, and says why', async () => {
    await keepMetaPage(ORG, 'u-1', page);
    expect(await reachAccount(ORG, INSTAGRAM, NOW)).toEqual({ ok: false, key: 'pub.err.unlinked' });
  });

  it('says unlinked of an account whose sign-in had also stopped working', async () => {
    Object.assign(rowOf(INSTAGRAM) ?? {}, { status: 'error', last_error: 'Session has expired' });
    await keepMetaPage(ORG, 'u-1', page);
    expect(await reachAccount(ORG, INSTAGRAM, NOW)).toEqual({ ok: false, key: 'pub.err.unlinked' });
  });

  it('is not turned into “sign in again” by a call that was already on its way', async () => {
    await keepMetaPage(ORG, 'u-1', page);
    await markExpired(ORG, INSTAGRAM, 'Invalid OAuth access token.');
    expect(rowOf(INSTAGRAM)).toMatchObject({ last_error: 'pub.err.unlinked' });
  });

  it('keeps the old account as unlinked beside the one the Page is linked to now', async () => {
    await keepMetaPage(ORG, 'u-1', withInstagram('9999'));
    expect(instagramRows()).toEqual([
      expect.objectContaining({ id: INSTAGRAM, external_id: '5678', last_error: 'pub.err.unlinked' }),
      expect.objectContaining({ external_id: '9999', status: 'connected', last_error: null }),
    ]);
  });

  it('brings the same account back, connected and with its records, when it is linked again', async () => {
    await keepMetaPage(ORG, 'u-1', page);
    await keepMetaPage(ORG, 'u-1', withInstagram('5678'));
    expect(instagramRows()).toEqual([expect.objectContaining({ id: INSTAGRAM, status: 'connected', last_error: null })]);
    expect(await reachAccount(ORG, INSTAGRAM, NOW)).toMatchObject({ token: 'page-access' });
    expect(state.db.tables.publications?.every((kept) => kept.account_id === INSTAGRAM)).toBe(true);
  });

  it('never marks the account that is still linked, so it keeps working when writing it again fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.beforeWrite = (query) => {
      // every update after the marking one fails: the linked account is not written again
      if ((query.values as Row).last_error === 'pub.err.unlinked') state.db.failures['publishing_accounts:update'] = { code: '57014', message: 'timeout' };
    };
    expect(await keepMetaPage(ORG, 'u-1', withInstagram('5678'))).toMatchObject({ ok: false });
    expect(rowOf(INSTAGRAM)).toMatchObject({ status: 'connected' });
  });

  it('leaves another organisation’s account as it is', async () => {
    const theirs = { ...rowOf(THEIR_INSTAGRAM) };
    await keepMetaPage(ORG, 'u-1', page);
    await keepMetaPage(ORG, 'u-1', withInstagram('9999'));
    expect(rowOf(THEIR_INSTAGRAM)).toEqual(theirs);
  });

  it('is removed by the person’s own Disconnect, cover and all', async () => {
    await keepMetaPage(ORG, 'u-1', page);
    expect(await removeAccount(ORG, INSTAGRAM)).toMatchObject({ platform: 'instagram' });
    expect(rowOf(INSTAGRAM)).toBeUndefined();
    expect(Object.keys(state.db.objects)).toEqual([]);
  });

  it('says so when the account could not be marked', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // the Page's own row is written first; only what follows it fails
    state.db.beforeWrite = (query) => {
      if (query.op === 'update') state.db.failures['publishing_accounts:update'] = { code: '57014', message: 'timeout' };
    };
    expect(await keepMetaPage(ORG, 'u-1', page)).toMatchObject({ ok: false });
  });
});

/**
 * An account removed (Disconnect, and a fallen channel forgotten): its publications leave with it by the database's
 * cascade, and a cover kept for one of them is not a row that could follow (ADR-151), so it is let go here. The
 * in-memory storage holds the covers as the bucket would; the cascade itself is the database's and is not played.
 */
describe('removeAccount', () => {
  const WAITING = 'b0000000-0000-4000-8000-000000000021';
  const coverOf = (publicationId: string, orgId: string = ORG): string => `covers/${orgId}/${publicationId}.jpg`;
  const keep = (...paths: string[]): void => {
    for (const path of paths) state.db.objects[path] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
  };
  const publication = (overrides: Row = {}): Row => ({ id: WAITING, org_id: ORG, account_id: CHANNEL, status: 'scheduled', ...overrides });
  const kept = (): string[] => Object.keys(state.db.objects).sort();

  it('lets go of the cover a waiting publication of the account kept', async () => {
    state.db.tables.publications = [publication()];
    keep(coverOf(WAITING));

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop', platform: 'youtube' });
    expect(state.db.tables.publishing_accounts).toEqual([]);
    expect(kept()).toEqual([]);
  });

  it('leaves the cover of another account’s publication where it is, and reads nothing outside the organisation', async () => {
    const OTHER_ACCOUNT = 'a0000000-0000-4000-8000-000000000012';
    const THEIRS = 'b0000000-0000-4000-8000-000000000022';
    state.db.tables.publishing_accounts = [account(), account({ id: OTHER_ACCOUNT, external_id: 'UCzzzzzzzzzzzzzzzzzzzzzz' })];
    state.db.tables.publications = [publication(), publication({ id: THEIRS, account_id: OTHER_ACCOUNT })];
    keep(coverOf(WAITING), coverOf(THEIRS));

    await removeAccount(ORG, CHANNEL);

    expect(kept()).toEqual([coverOf(THEIRS)]);
    for (const query of state.db.queries) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('lets go of the cover kept for a Reel of the Instagram account that leaves with its Page', async () => {
    const INSTAGRAM = 'a0000000-0000-4000-8000-000000000013';
    const REEL = 'b0000000-0000-4000-8000-000000000024';
    const meta = { token_expires_at: null, refresh_ciphertext: null };
    state.db.tables.publishing_accounts = [
      account({ platform: 'facebook', external_id: '1234', ...meta }),
      account({ id: INSTAGRAM, platform: 'instagram', external_id: '5678', parent_id: CHANNEL, ...meta }),
    ];
    state.db.tables.publications = [publication({ id: REEL, account_id: INSTAGRAM, status: 'processing' })];
    keep(coverOf(REEL));

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ platform: 'facebook' });
    expect(kept()).toEqual([]);
  });

  it('asks nothing of the storage when no publication of the account waits', async () => {
    state.db.tables.publications = [publication({ status: 'published' }), publication({ id: 'b0000000-0000-4000-8000-000000000025', status: 'failed' })];

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop' });
    expect(state.db.calls.filter((call) => call.fn.startsWith('storage.'))).toEqual([]);
  });

  it('lets go of a thousand and one covers past the rows one read answers with, a thousand at a time, the most the storage takes in one call', async () => {
    const waiting = Array.from({ length: 1001 }, (_, n) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
    state.db.maxRows = 1000;
    state.db.tables.publications = waiting.map((id) => publication({ id }));
    keep(...waiting.map((id) => coverOf(id)));

    await removeAccount(ORG, CHANNEL);

    expect(kept()).toEqual([]);
    const asked = state.db.calls.filter((call) => call.fn === 'storage.remove').map((call) => (call.args as { paths: string[] }).paths.length);
    expect(asked).toEqual([1000, 1]);
  });

  it('keeps every cover when the account could not be removed: its publications still wait, with it', async () => {
    state.db.tables.publications = [publication()];
    keep(coverOf(WAITING));
    state.db.failures['publishing_accounts:delete'] = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ ok: false });
    expect(kept()).toEqual([coverOf(WAITING)]);
  });

  it('lets no cover go for another organisation: it removes nothing, and takes nothing away', async () => {
    state.db.tables.publications = [publication()];
    keep(coverOf(WAITING));

    expect(await removeAccount('99999999-9999-4999-8999-999999999999', CHANNEL)).toEqual({ ok: false, key: 'err.notFound' });
    expect(kept()).toEqual([coverOf(WAITING)]);
  });

  it('removes the account all the same when its waiting publications cannot be read, and the log says a cover may be left', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    keep(coverOf(WAITING));
    state.db.failures['publications:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop' });
    expect(state.db.tables.publishing_accounts).toEqual([]);
    expect(logged()).toContain(`a cover kept for account ${CHANNEL}`);
  });
});

/**
 * What YouTube said of a channel's videos leaves the runs with the channel (YouTube's policies III.E.4), on Disconnect
 * and when a fallen channel is forgotten: the drafts still in our plain words, which carry a video's title, are set
 * aside, then the runs lose the title, the channel and the owner record they were found by. The runs stay.
 */
describe('removeAccount, for a YouTube channel’s runs', () => {
  const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
  const CHANNEL_ID = 'UCa1b2c3d4e5f6g7h8i9j0kL';
  const FILE = { name: 'talk.mp4', sizeBytes: 5000 };
  const told = (channelId = CHANNEL_ID) => ({ v: 1, source: 'youtube', videoId: 'v1aaaaaaaaa', title: 'A talk', channel: 'Corner Shop', quality: 'max', count: 3, destinations: [], owner: { videoId: 'v1aaaaaaaaa', channelId }, file: FILE });
  const FORGOTTEN = { v: 1, source: 'youtube', videoId: 'v1aaaaaaaaa', title: null, channel: null, quality: 'max', count: 3, destinations: [], file: FILE };
  const run = (id: string, overrides: Row = {}): Row => ({ id, org_id: ORG, started_at: '2026-11-17T09:00:00.000Z', request: told(), ...overrides });
  const draft = (id: string, runId: string, overrides: Row = {}): Row => ({ id, org_id: ORG, run_id: runId, request: { youtube: { title: 'A talk' } }, written: false, status: 'ready', sent_at: null, ...overrides });
  const requests = (): unknown[] => (state.db.tables.workflow_runs ?? []).map((kept) => kept.request);
  const timedOut = { code: '57014', message: 'canceling statement due to statement timeout' };

  it('forgets what its runs were told and sets their plain drafts aside, and touches no other channel’s, no other organisation’s and no written draft', async () => {
    const elsewhere = told('UCzzzzzzzzzzzzzzzzzzzzzz');
    state.db.tables.workflow_runs = [run('r1'), run('r2', { request: elsewhere }), run('r3', { org_id: OTHER_ORG }), run('r4', { request: null })];
    const stays = [draft('written', 'r1', { written: true }), draft('sent', 'r1', { status: 'sent' }), draft('other', 'r2'), draft('theirs', 'r3', { org_id: OTHER_ORG })];
    state.db.tables.clip_drafts = [draft('d1', 'r1'), ...stays.map((kept) => ({ ...kept }))];

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop', platform: 'youtube' });

    expect(requests()).toEqual([FORGOTTEN, elsewhere, told(), null]);
    expect(state.db.tables.clip_drafts?.[0]).toMatchObject({ status: 'discarded', request: {} });
    expect(state.db.tables.clip_drafts?.slice(1)).toEqual(stays);
    for (const query of state.db.queries) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('forgets every run of a channel that has more than one read answers with', async () => {
    state.db.maxRows = 100;
    state.db.tables.workflow_runs = Array.from({ length: 230 }, (_, n) => run(`r${String(n).padStart(3, '0')}`));

    await removeAccount(ORG, CHANNEL);

    expect(requests()).toEqual(Array.from({ length: 230 }, () => FORGOTTEN));
  });

  it('reads no run for an account that is not a YouTube channel, and none for one of another organisation', async () => {
    state.db.tables.publishing_accounts = [account({ platform: 'facebook', token_expires_at: null, refresh_ciphertext: null })];
    state.db.tables.workflow_runs = [run('r1')];
    await removeAccount(ORG, CHANNEL);
    state.db.tables.publishing_accounts = [account()];
    expect(await removeAccount(OTHER_ORG, CHANNEL)).toEqual({ ok: false, key: 'err.notFound' });

    expect(requests()).toEqual([told()]);
    expect(state.db.queries.filter((query) => query.table === 'workflow_runs')).toEqual([]);
  });

  it('takes in a request that changed meanwhile, and what was added to it', async () => {
    state.db.tables.workflow_runs = [run('r1')];
    state.db.beforeWrite = (query) => {
      if (query.table !== 'workflow_runs') return;
      Object.assign(state.db.tables.workflow_runs?.[0] ?? {}, { request: { ...told(), fileWhole: true } });
      state.db.beforeWrite = undefined;
    };

    await removeAccount(ORG, CHANNEL);

    expect(requests()).toEqual([{ ...FORGOTTEN, fileWhole: true }]);
  });

  it('finishes on a second press what a first one could not: the runs are forgotten before the account goes', async () => {
    state.db.tables.workflow_runs = [run('r1')];
    state.db.failures['publishing_accounts:delete'] = timedOut;
    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ ok: false });
    expect(requests()).toEqual([FORGOTTEN]);

    state.db.failures = {};
    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ platform: 'youtube' });
  });

  it.each(['workflow_runs:select', 'workflow_runs:update', 'clip_drafts:update'])('removes the channel all the same when %s fails, and the log says what stays', async (failing) => {
    const logged = serverLog();
    state.db.tables.workflow_runs = [run('r1')];
    state.db.tables.clip_drafts = [draft('d1', 'r1')];
    state.db.failures[failing] = timedOut;

    expect(await removeAccount(ORG, CHANNEL)).toMatchObject({ platform: 'youtube' });

    expect(state.db.tables.publishing_accounts).toEqual([]);
    expect(logged()).toContain(`the runs of channel ${CHANNEL}`);
  });
});
