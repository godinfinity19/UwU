import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MemberRole } from '@/lib/org/types';
import { standInGoogle } from '@/lib/google-portability/stand-in';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * Where Google returns from two consents, at the one address both come back to: publishing to a YouTube channel, and
 * having Google hand its videos over. Both are really opened, so what is sealed is what the pages seal; the cookie jar,
 * the session, the database and Google are stood in for. The promise held: neither touches what the other keeps.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = 'u-1';
const CHANNEL = `UC${'a'.repeat(22)}`;
const VIDEO_ROW = '55555555-5555-4555-8555-555555555555';
const VIDEO = { channelId: CHANNEL, rowId: VIDEO_ROW };
const SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'owner' as MemberRole, orgId: '11111111-1111-4111-8111-111111111111', jar: new Map<string, string>(), channel: vi.fn() }));
let google = standInGoogle();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name) } : undefined),
    delete: ({ name }: { name: string }) => state.jar.delete(name),
  }),
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: state.orgId, role: state.role }) }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => {
    const opened = /^sealed\((.*)\)$/s.exec(sealed);
    if (!opened?.[1]) throw new Error('not sealed');
    return opened[1];
  },
}));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));
vi.mock('@/lib/live/publish', () => ({ publishLive: vi.fn() }));
vi.mock('@/lib/youtube/videos', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/youtube/videos')>()), readOwnChannel: state.channel }));

const { GET } = await import('./route');
const { openExportConsent, leaveExport } = await import('@/lib/google-way');
const { openSignIn } = await import('@/lib/publishing/sign-in');

const COOKIE = 'uwu_youtube_state';
const table = (name: string): Row[] => state.db.tables[name] ?? [];
const asked = (): string[] => google.calls.map(({ url }) => new URL(url).pathname);
const land = async (query: string): Promise<string | null> => (await GET(new Request(`https://dashboard.example.com/auth/youtube/callback?${query}`))).headers.get('location');

/** A consent opened as its page opens it: the state Google hands back, and the dialog's address. */
async function opened(which: 'export' | 'channel'): Promise<{ readonly state: string; readonly dialog: URL }> {
  const who = { orgId: ORG, userId: USER };
  const consent = which === 'export' ? await openExportConsent(who, VIDEO) : await openSignIn('youtube', who);
  if ('missing' in consent) throw new Error('the app is not set up');
  state.jar.set(COOKIE, consent.sealed);
  const dialog = new URL(consent.url);
  return { state: dialog.searchParams.get('state') ?? '', dialog };
}

beforeEach(() => {
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', 'client');
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'made-up');
  vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
  google = standInGoogle();
  vi.stubGlobal('fetch', google.fetch);
  state.db = fakeDatabase();
  state.db.user = { id: USER };
  state.role = 'owner';
  state.orgId = ORG;
  state.jar.clear();
  state.channel.mockReset().mockResolvedValue({ ok: true, value: { id: CHANNEL, title: 'The shop', handle: null, picture: null } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('back from the consent to have videos handed over', () => {
  it('keeps the grant for its channel, sealed, and comes back to the picked video', async () => {
    const consent = await opened('export');
    expect(consent.dialog.searchParams.get('redirect_uri')).toBe('https://dashboard.example.com/auth/youtube/callback');
    expect(await land(`code=abc&state=${consent.state}`)).toBe(`https://dashboard.example.com/workflows/long-to-shorts?google=given&video=${VIDEO_ROW}`);
    expect(table('portability_grants')).toEqual([expect.objectContaining({ org_id: ORG, channel_id: CHANNEL, granted_by: USER, token_ciphertext: 'sealed(access-1)', refresh_ciphertext: 'sealed(refresh-1)' })]);
    expect(state.jar.has(COOKIE)).toBe(false);
    // the YouTube connection is neither read nor written
    expect(state.db.queries.map((query) => query.table)).not.toContain('publishing_accounts');
  });

  it('is told apart from the YouTube connection, whose own return keeps an account and no grant', async () => {
    const connect = await opened('channel');
    google.answerNext(200, { access_token: 'youtube-access', expires_in: 3599, refresh_token: 'youtube-refresh', scope: SCOPES });
    expect(await land(`code=abc&state=${connect.state}`)).toBe('https://dashboard.example.com/publishing?youtube=connected');
    expect(table('publishing_accounts')).toHaveLength(1);
    expect(state.db.queries.map((query) => query.table)).not.toContain('portability_grants');
  });

  it.each([
    ['they said no', 'denied', async () => (await opened('export')).state, 'error=access_denied'],
    ['they left the permission out', 'scope', async () => { google.answerNext(200, { access_token: 'a', expires_in: 3599, refresh_token: 'r', scope: 'openid' }); return (await opened('export')).state; }, 'code=abc'],
    ['Google would not take the code', 'failed', async () => { google.answerNext(400, { error: 'invalid_request' }); return (await opened('export')).state; }, 'code=abc'],
    ['the code is no code', 'failed', async () => (await opened('export')).state, `code=${'x'.repeat(4097)}`],
    ['no code came', 'failed', async () => (await opened('export')).state, 'x=1'],
    ['another person is signed in', 'failed', async () => { const { state: sent } = await opened('export'); state.db.user = { id: 'someone-else' }; return sent; }, 'code=abc'],
    ['another workspace is open', 'failed', async () => { const { state: sent } = await opened('export'); state.orgId = '22222222-2222-4222-8222-222222222222'; return sent; }, 'code=abc'],
    ['they may not connect accounts', 'failed', async () => { const { state: sent } = await opened('export'); state.role = 'member'; return sent; }, 'code=abc'],
    ['the way was shut meanwhile', 'failed', async () => { const { state: sent } = await opened('export'); vi.stubEnv('DOOR_TRIALS', ''); return sent; }, 'code=abc'],
  ])('keeps nothing when %s, and says %s', async (_why, outcome, arrange, query) => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sent = await arrange();
    expect(await land(`${query}&state=${sent}`)).toBe(`https://dashboard.example.com/workflows/long-to-shorts?google=${outcome}&video=${VIDEO_ROW}`);
    expect(table('portability_grants')).toEqual([]);
    said.mockRestore();
  });

  it('takes no code with a state that is not the one sealed', async () => {
    await opened('export');
    expect(await land(`code=abc&state=${'x'.repeat(43)}`)).toBe('https://dashboard.example.com/workflows/long-to-shorts?google=failed');
    expect(asked()).toEqual([]);
  });
});

describe('a grant the person ends', () => {
  it('goes here and at Google, and leaves the YouTube connection as it was kept', async () => {
    const account = { id: 'a', org_id: ORG, platform: 'youtube', external_id: CHANNEL, status: 'connected' };
    state.db.tables.publishing_accounts = [account];
    const consent = await opened('export');
    await land(`code=abc&state=${consent.state}`);
    expect(await leaveExport(ORG, CHANNEL)).toBe(true);
    expect(table('portability_grants')).toEqual([]);
    expect(table('publishing_accounts')).toEqual([account]);
    expect(google.calls.at(-1)?.url).toBe('https://oauth2.googleapis.com/revoke');
    expect(String(google.calls.at(-1)?.init.body)).toBe('token=refresh-1');
  });
});
