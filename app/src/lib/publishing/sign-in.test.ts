import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * Connecting a YouTube channel, a TikTok account (ADR-118), a Snapchat public profile (ADR-119), an X account
 * (ADR-120), a Pinterest account (ADR-121) or a Vimeo account (ADR-136), at `finishSignIn`:
 * the code is taken only with the state sealed for the same person in the same organisation; a refusal on the
 * platform's screen is a word, not an error; a grant without a scope it needs (YouTube needs both of its two) or without
 * a channel is revoked (where the platform has a revoke) and not kept; a channel, an account or a profile is kept with
 * both its tokens sealed, a YouTube channel with its picture. The platforms' calls are stubbed; the database is an
 * in-memory Supabase.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = 'u-1';
const NOW = Date.parse('2026-11-18T09:00:00.000Z');
const STATE = 's'.repeat(43);
const VERIFIER = 'v'.repeat(43);
const UPLOAD = 'https://www.googleapis.com/auth/youtube.upload';
const READ = 'https://www.googleapis.com/auth/youtube.readonly';
const PICTURE = 'https://yt3.ggpht.com/corner-shop=s240-c-k-c0x00ffffff-no-rj';

const state = vi.hoisted(() => ({
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
  db: null as unknown as FakeDatabase,
  google: { exchange: vi.fn(), revoke: vi.fn(), channel: vi.fn() },
  tiktok: { exchange: vi.fn(), revoke: vi.fn(), user: vi.fn(), creator: vi.fn() },
  snapchat: { exchange: vi.fn(), profile: vi.fn() },
  x: { exchange: vi.fn(), revoke: vi.fn(), user: vi.fn() },
  pinterest: { exchange: vi.fn(), user: vi.fn() },
  vimeo: { exchange: vi.fn(), revoke: vi.fn() },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/env')>()),
  youtubeSettings: () => ({ ok: true, clientId: 'google-client', clientSecret: 'google-words' }),
  tiktokSettings: () => ({ ok: true, clientId: 'tiktok-key', clientSecret: 'tiktok-words' }),
  snapchatSettings: () => ({ ok: true, clientId: 'snap-client', clientSecret: 'snap-words' }),
  xSettings: () => ({ ok: true, clientId: 'x-client', clientSecret: 'x-words' }),
  pinterestSettings: () => ({ ok: true, clientId: '1234567', clientSecret: 'pin-words' }),
  vimeoSettings: () => ({ ok: true, clientId: 'vimeo-client', clientSecret: 'vimeo-words' }),
}));
vi.mock('@/lib/youtube/google', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/youtube/google')>()),
  exchangeGoogleCode: state.google.exchange,
  revokeGoogleToken: state.google.revoke,
}));
vi.mock('@/lib/youtube/videos', () => ({ readOwnChannel: state.google.channel }));
vi.mock('@/lib/tiktok/oauth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tiktok/oauth')>()),
  exchangeTikTokCode: state.tiktok.exchange,
  revokeTikTokToken: state.tiktok.revoke,
  readTikTokUser: state.tiktok.user,
}));
vi.mock('@/lib/tiktok/posting', () => ({ readTikTokCreator: state.tiktok.creator }));
vi.mock('@/lib/snapchat/oauth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/snapchat/oauth')>()),
  exchangeSnapCode: state.snapchat.exchange,
  readSnapProfile: state.snapchat.profile,
}));
vi.mock('@/lib/x/oauth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/x/oauth')>()),
  exchangeXCode: state.x.exchange,
  revokeXToken: state.x.revoke,
  readXUser: state.x.user,
}));
vi.mock('@/lib/pinterest/oauth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pinterest/oauth')>()),
  exchangePinterestCode: state.pinterest.exchange,
  readPinterestUser: state.pinterest.user,
}));
vi.mock('@/lib/vimeo/oauth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vimeo/oauth')>()),
  exchangeVimeoCode: state.vimeo.exchange,
  revokeVimeoToken: state.vimeo.revoke,
}));
vi.mock('./sealed', () => ({
  seal: (value: unknown) => JSON.stringify(value),
  unseal: (sealed: string | undefined, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    if (!sealed) return null;
    const parsed = schema.safeParse(JSON.parse(sealed));
    return parsed.success ? parsed.data : null;
  },
}));

const { finishSignIn } = await import('./sign-in');

const sealedFor = (extra: Record<string, unknown> = {}): string => JSON.stringify({ state: STATE, orgId: ORG, userId: USER, verifier: VERIFIER, ...extra });
const back = (query: string): URL => new URL(`https://dashboard.example.com/auth/youtube/callback?${query}`);
const who = { orgId: ORG, userId: USER };
const grant = { accessToken: 'access-1', accessExpiresAt: '2026-11-18T10:00:00.000Z', refreshToken: 'refresh-1', refreshExpiresAt: null, scopes: [UPLOAD, READ] };
const cornerShop = { id: 'UCa1b2c3d4e5f6g7h8i9j0kL', title: 'Corner Shop TV', handle: '@cornershoptv', picture: PICTURE };

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [];
  for (const fn of [state.google, state.tiktok, state.snapchat, state.x, state.pinterest, state.vimeo].flatMap((platform) => Object.values(platform))) fn.mockReset();
  state.google.revoke.mockResolvedValue({ ok: true, value: undefined });
  state.vimeo.revoke.mockResolvedValue({ ok: true, value: undefined });
  state.tiktok.revoke.mockResolvedValue({ ok: true, value: undefined });
  state.x.revoke.mockResolvedValue({ ok: true, value: undefined });
});

describe('finishSignIn', () => {
  it('takes nothing back without the state sealed for this sign-in', async () => {
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${'x'.repeat(43)}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('failed');
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: undefined, who, nowMs: NOW })).toBe('failed');
    expect(state.google.exchange).not.toHaveBeenCalled();
  });

  it('takes nothing back for someone other than the person who started it', async () => {
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who: { orgId: ORG, userId: 'someone-else' }, nowMs: NOW })).toBe('failed');
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who: null, nowMs: NOW })).toBe('failed');
    expect(state.google.exchange).not.toHaveBeenCalled();
  });

  it('reads a refusal on the platform’s screen as such', async () => {
    expect(await finishSignIn('youtube', { url: back(`error=access_denied&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('denied');
  });

  it.each([
    ['youtube', state.google.exchange],
    ['tiktok', state.tiktok.exchange],
    ['snapchat', state.snapchat.exchange],
    ['x', state.x.exchange],
    ['pinterest', state.pinterest.exchange],
    ['vimeo', state.vimeo.exchange],
  ] as const)('tells a %s sign-in the platform refused, in the platform’s words', async (platform, exchange) => {
    state.told = [];
    exchange.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 401, code: null, detail: 'invalid_client' } });
    expect(await finishSignIn(platform, { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('failed');
    expect(state.told).toEqual([['account.sign-in', expect.stringContaining('invalid_client'), 'error', { platform, kind: 'rejected' }]]);
  });

  it('keeps a YouTube channel with both tokens sealed and its picture, exchanging the code with the sealed verifier', async () => {
    state.google.exchange.mockResolvedValue({ ok: true, value: grant });
    state.google.channel.mockResolvedValue({ ok: true, value: cornerShop });
    expect(await finishSignIn('youtube', { url: back(`code=4%2Fabc&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('connected');
    expect(state.google.exchange).toHaveBeenCalledWith(expect.objectContaining({ code: '4/abc', verifier: VERIFIER }));
    const kept = state.db.tables.publishing_accounts?.[0];
    expect(kept).toMatchObject({
      org_id: ORG,
      platform: 'youtube',
      external_id: 'UCa1b2c3d4e5f6g7h8i9j0kL',
      name: 'Corner Shop TV',
      handle: '@cornershoptv',
      picture_url: PICTURE,
      error_since: null,
      token_ciphertext: 'sealed(access-1)',
      refresh_ciphertext: 'sealed(refresh-1)',
      connected_by: USER,
    });
    expect(kept?.identity_at).toEqual(expect.any(String));
  });

  it('keeps a channel whose picture is not on YouTube’s own hosts without one', async () => {
    state.google.exchange.mockResolvedValue({ ok: true, value: grant });
    state.google.channel.mockResolvedValue({ ok: true, value: { ...cornerShop, picture: 'https://pictures.example.com/corner.jpg' } });
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('connected');
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({ external_id: cornerShop.id, picture_url: null });
  });

  it.each([
    ['the upload scope', [READ]],
    ['the read scope', [UPLOAD]],
  ])('revokes and keeps nothing when %s was unticked', async (_unticked, scopes) => {
    state.google.exchange.mockResolvedValue({ ok: true, value: { ...grant, scopes } });
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    expect(state.google.revoke).toHaveBeenCalledWith('refresh-1');
    expect(state.google.channel).not.toHaveBeenCalled();
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  it('revokes and keeps nothing for a Google account without a channel', async () => {
    state.google.exchange.mockResolvedValue({ ok: true, value: grant });
    state.google.channel.mockResolvedValue({ ok: true, value: null });
    expect(await finishSignIn('youtube', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('nochannel');
    expect(state.google.revoke).toHaveBeenCalledWith('refresh-1');
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  it('keeps a TikTok account by its open id, with its username for a post’s link', async () => {
    state.tiktok.exchange.mockResolvedValue({
      ok: true,
      value: { accessToken: 'act.1', accessExpiresAt: '2026-11-18T11:00:00.000Z', refreshToken: 'rft.1', refreshExpiresAt: '2027-05-17T09:00:00.000Z', openId: '723f24d7-e717-40f8-a2b6-cb8464cd23b4', scopes: ['user.info.basic', 'video.publish'] },
    });
    state.tiktok.user.mockResolvedValue({ ok: true, value: { openId: '723f24d7-e717-40f8-a2b6-cb8464cd23b4', name: 'Corner Shop' } });
    state.tiktok.creator.mockResolvedValue({ ok: true, value: { nickname: 'Corner Shop', username: 'cornershop', privacyOptions: ['SELF_ONLY'], commentDisabled: false, duetDisabled: false, stitchDisabled: false, maxSeconds: 600 } });
    expect(await finishSignIn('tiktok', { url: back(`code=c&state=${STATE}`), sealed: sealedFor({ verifier: undefined }), who, nowMs: NOW })).toBe('connected');
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({
      platform: 'tiktok',
      external_id: '723f24d7-e717-40f8-a2b6-cb8464cd23b4',
      handle: 'cornershop',
      refresh_ciphertext: 'sealed(rft.1)',
      refresh_expires_at: '2027-05-17T09:00:00.000Z',
    });
  });

  it('revokes and keeps nothing when TikTok’s posting scope was not granted', async () => {
    state.tiktok.exchange.mockResolvedValue({
      ok: true,
      value: { accessToken: 'act.1', accessExpiresAt: '2026-11-18T11:00:00.000Z', refreshToken: 'rft.1', refreshExpiresAt: '2027-05-17T09:00:00.000Z', openId: 'o-1', scopes: ['user.info.basic'] },
    });
    expect(await finishSignIn('tiktok', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    expect(state.tiktok.revoke).toHaveBeenCalledWith({ clientKey: 'tiktok-key', clientSecret: 'tiktok-words' }, 'act.1');
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  const snapGrant = { accessToken: 'snap-act.1', accessExpiresAt: '2026-11-18T10:00:00.000Z', refreshToken: 'snap-rft.1', refreshExpiresAt: null, scopes: null };
  const SNAP_PROFILE = 'b2f4c1d8-1e0a-4f6b-9c3d-7a5e2f1b0c9d';

  it('keeps a Snapchat public profile by its id, judged by the profile read when Snap names no scope', async () => {
    state.snapchat.exchange.mockResolvedValue({ ok: true, value: snapGrant });
    state.snapchat.profile.mockResolvedValue({ ok: true, value: { id: SNAP_PROFILE, name: 'Corner Shop', username: 'cornershop' } });
    expect(await finishSignIn('snapchat', { url: back(`code=c&state=${STATE}`), sealed: sealedFor({ verifier: undefined }), who, nowMs: NOW })).toBe('connected');
    expect(state.snapchat.exchange).toHaveBeenCalledWith(
      expect.objectContaining({ app: expect.objectContaining({ clientId: 'snap-client' }), code: 'c', redirectUri: expect.stringMatching(/\/auth\/snapchat\/callback$/) }),
    );
    expect(state.snapchat.profile).toHaveBeenCalledWith('snap-act.1');
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({
      org_id: ORG,
      platform: 'snapchat',
      external_id: SNAP_PROFILE,
      name: 'Corner Shop',
      handle: 'cornershop',
      token_ciphertext: 'sealed(snap-act.1)',
      refresh_ciphertext: 'sealed(snap-rft.1)',
    });
  });

  it('keeps nothing when Snap names the sign-in’s scopes without the profile one', async () => {
    state.snapchat.exchange.mockResolvedValue({ ok: true, value: { ...snapGrant, scopes: ['snapchat-marketing-api'] } });
    expect(await finishSignIn('snapchat', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    expect(state.snapchat.profile).not.toHaveBeenCalled();
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  it('reads a profile Snap refuses to hand over as no profile to post to, and anything else as a failure', async () => {
    state.snapchat.exchange.mockResolvedValue({ ok: true, value: snapGrant });
    state.snapchat.profile.mockResolvedValue({ ok: false, error: { kind: 'permission', detail: 'AUTHORIZATION_PERMISSION_DENIED' } });
    expect(await finishSignIn('snapchat', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('nochannel');
    state.snapchat.profile.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });
    expect(await finishSignIn('snapchat', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('failed');
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  const xGrant = {
    accessToken: 'x-act.1',
    accessExpiresAt: '2026-11-18T11:00:00.000Z',
    refreshToken: 'x-rft.1',
    refreshExpiresAt: null,
    scopes: ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'],
  };

  it('keeps an X account by its id, with its handle for a post’s link, exchanging the code with the sealed verifier', async () => {
    state.x.exchange.mockResolvedValue({ ok: true, value: xGrant });
    state.x.user.mockResolvedValue({ ok: true, value: { id: '2244994945', name: 'Corner Shop', username: 'cornershop' } });
    expect(await finishSignIn('x', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('connected');
    expect(state.x.exchange).toHaveBeenCalledWith(expect.objectContaining({ code: 'c', verifier: VERIFIER }));
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({
      platform: 'x',
      external_id: '2244994945',
      handle: 'cornershop',
      token_ciphertext: 'sealed(x-act.1)',
      refresh_ciphertext: 'sealed(x-rft.1)',
    });
  });

  it('revokes and keeps nothing when X’s answer names its scopes without the upload one', async () => {
    state.x.exchange.mockResolvedValue({ ok: true, value: { ...xGrant, scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'] } });
    expect(await finishSignIn('x', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    expect(state.x.revoke).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'x-client' }), 'x-rft.1');
    expect(state.x.user).not.toHaveBeenCalled();
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  const pinGrant = {
    accessToken: 'pina-1',
    accessExpiresAt: '2026-12-18T09:00:00.000Z',
    refreshToken: 'pinr-1',
    refreshExpiresAt: '2027-01-17T09:00:00.000Z',
    scopes: ['boards:read', 'boards:write', 'pins:read', 'pins:write', 'user_accounts:read'],
  };

  it('keeps a Pinterest account by its id, with its continuous refresh token and its end', async () => {
    state.pinterest.exchange.mockResolvedValue({ ok: true, value: pinGrant });
    state.pinterest.user.mockResolvedValue({ ok: true, value: { id: '549755813888', name: 'Corner Shop', username: 'cornershop' } });
    expect(await finishSignIn('pinterest', { url: back(`code=c&state=${STATE}`), sealed: sealedFor({ verifier: undefined }), who, nowMs: NOW })).toBe('connected');
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({
      platform: 'pinterest',
      external_id: '549755813888',
      handle: 'cornershop',
      refresh_ciphertext: 'sealed(pinr-1)',
      refresh_expires_at: '2027-01-17T09:00:00.000Z',
    });
  });

  it('keeps nothing when Pinterest names the sign-in’s scopes without one a Pin needs, or will not hand the account over', async () => {
    state.pinterest.exchange.mockResolvedValue({ ok: true, value: { ...pinGrant, scopes: ['boards:read', 'pins:read'] } });
    expect(await finishSignIn('pinterest', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    state.pinterest.exchange.mockResolvedValue({ ok: true, value: pinGrant });
    state.pinterest.user.mockResolvedValue({ ok: false, error: { kind: 'permission', detail: 'PINNER_DATA_ACCESS_DENIED' } });
    expect(await finishSignIn('pinterest', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('nochannel');
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });

  const vimeoGrant = { token: 'vimeo-access', scopes: ['public', 'private', 'upload', 'edit'], user: { id: '1234567', name: 'Corner Shop' } };

  it('keeps a Vimeo account by its id, with a token that lasts while it is used and no refresh token', async () => {
    state.vimeo.exchange.mockResolvedValue({ ok: true, value: vimeoGrant });
    expect(await finishSignIn('vimeo', { url: back(`code=c&state=${STATE}`), sealed: sealedFor({ verifier: undefined }), who, nowMs: NOW })).toBe('connected');
    expect(state.vimeo.exchange).toHaveBeenCalledWith(expect.objectContaining({ code: 'c', app: { ok: true, clientId: 'vimeo-client', clientSecret: 'vimeo-words' } }));
    expect(state.db.tables.publishing_accounts?.[0]).toMatchObject({
      platform: 'vimeo',
      external_id: '1234567',
      name: 'Corner Shop',
      handle: null,
      token_ciphertext: 'sealed(vimeo-access)',
      token_expires_at: null,
      refresh_ciphertext: null,
      refresh_expires_at: null,
    });
  });

  it('revokes and keeps nothing when the person unticked the upload or edit scope on Vimeo’s screen', async () => {
    state.vimeo.exchange.mockResolvedValue({ ok: true, value: { ...vimeoGrant, scopes: ['public', 'private', 'edit'] } });
    expect(await finishSignIn('vimeo', { url: back(`code=c&state=${STATE}`), sealed: sealedFor(), who, nowMs: NOW })).toBe('scope');
    expect(state.vimeo.revoke).toHaveBeenCalledWith('vimeo-access');
    expect(state.db.tables.publishing_accounts).toEqual([]);
  });
});
