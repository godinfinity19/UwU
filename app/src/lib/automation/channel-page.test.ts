import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const SHOP = '33333333-3333-4333-8333-333333333331';
const TALKS = '33333333-3333-4333-8333-333333333332';
const PAGE = '33333333-3333-4333-8333-333333333333';
const THEIRS = '33333333-3333-4333-8333-333333333334';
const SHOP_SOURCE = '44444444-4444-4444-8444-444444444441';
const TALKS_SOURCE = '44444444-4444-4444-8444-444444444442';
const THEIR_SOURCE = '44444444-4444-4444-8444-444444444443';
const INSTALL = '55555555-5555-4555-8555-555555555555';
const CHANNEL = 'UC' + 'a'.repeat(22);
const UPLOADS = 'UU' + 'a'.repeat(22);
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
/** read from YouTube an hour ago: a fresh first page, so opening the list asks YouTube nothing */
const FRESH = '2026-11-29T11:00:00.000Z';

type Account = { id: string; platform: string; status: string; name: string; handle: string | null; externalId: string };

const state: { db: FakeDatabase; accounts: Account[] } = { db: fakeDatabase(), accounts: [] };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/publishing/accounts', () => ({
  listAccounts: async (orgId: string) => (orgId === ORG ? state.accounts : []),
  reachAccount: async (orgId: string, accountId: string) => {
    const account = orgId === ORG ? state.accounts.find((a) => a.id === accountId) : undefined;
    return account ? { ...account, token: 'test-token', parentId: null } : { ok: false, key: 'err.notFound' };
  },
}));

const { readChannelPage, channelVideoIdOf } = await import('./channel-page');

/**
 * A channel's videos as its tab shows them, at the seam the page's action calls: the organisation's connected YouTube
 * channels, the one shown (the one asked for, else the one full automation watches, else the first), a page of its
 * kept videos newest first, and since when an automation still on has watched it, so a video published after that is
 * new. A channel of another organisation, or an account that is not a YouTube channel, is never shown. A video's
 * picture is found by its row, in the organisation that asks. `fetch` plays YouTube and records every call.
 */

let calls: string[];

function youtubeAnswers(): void {
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url));
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith('/channels')) {
      return new Response(JSON.stringify({ items: [{ id: CHANNEL, contentDetails: { relatedPlaylists: { uploads: UPLOADS } } }] }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    if (parsed.pathname.endsWith('/playlistItems')) return new Response(JSON.stringify({ items: [] }), { headers: { 'content-type': 'application/json' } });
    throw new Error(`unexpected call ${url}`);
  });
}

const account = (id: string, name: string, platform = 'youtube', status = 'connected'): Account => ({ id, platform, status, name, handle: `@${name}`, externalId: CHANNEL });

const source = (id: string, accountId: string, orgId = ORG): Row => ({
  id,
  org_id: orgId,
  account_id: accountId,
  channel_id: CHANNEL,
  uploads_playlist: UPLOADS,
  next_page_token: null,
  list_complete: true,
  first_page_at: FRESH,
  reading_until: null,
  updated_at: FRESH,
});

const video = (sourceId: string, videoId: string, publishedAt: string, orgId = ORG): Row => ({
  id: crypto.randomUUID(),
  org_id: orgId,
  source_id: sourceId,
  video_id: videoId,
  title: `Talk ${videoId}`,
  published_at: publishedAt,
  list_key: `${publishedAt}|${videoId}`,
  seconds: 1200,
  eligibility: 'eligible',
  state: 'listed',
  run_id: null,
  worked_at: null,
});

const automation = (sourceId: string, format: 'clips' | 'stories', enabled: boolean, enabledAt: string | null, orgId = ORG): Row => ({
  id: crypto.randomUUID(),
  org_id: orgId,
  install_id: INSTALL,
  source_id: sourceId,
  format,
  settings: { v: 1 },
  enabled,
  enabled_at: enabledAt,
});

beforeEach(() => {
  calls = [];
  youtubeAnswers();
  state.accounts = [account(SHOP, 'Shop'), account(TALKS, 'Talks'), account(PAGE, 'Page', 'facebook')];
  state.db = fakeDatabase();
  state.db.tables.source_channels = [source(SHOP_SOURCE, SHOP), source(TALKS_SOURCE, TALKS), source(THEIR_SOURCE, THEIRS, OTHER_ORG)];
  state.db.tables.channel_videos = [
    video(TALKS_SOURCE, 'aaaaaaaaaa1', '2026-11-20T10:00:00.000Z'),
    video(TALKS_SOURCE, 'aaaaaaaaaa2', '2026-11-28T18:00:00.000Z'),
    video(SHOP_SOURCE, 'bbbbbbbbbb1', '2026-11-25T10:00:00.000Z'),
    video(THEIR_SOURCE, 'ccccccccccc', '2026-11-27T10:00:00.000Z', OTHER_ORG),
  ];
  state.db.tables.automations = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a channel’s videos for its tab', () => {
  it('lists the connected YouTube channels only, and shows nothing when there is none, asking YouTube nothing', async () => {
    state.accounts = [account(PAGE, 'Page', 'facebook'), account(SHOP, 'Shop', 'youtube', 'error')];
    const page = await readChannelPage(ORG, { accountId: null, after: null }, NOW);
    expect(page).toEqual({ channels: [], accountId: null, videos: [], cursor: null, more: false, watchedSince: null });
    expect(calls).toEqual([]);
  });

  it('shows the channel full automation watches when none is asked for, newest first, with since when it is watched', async () => {
    state.db.tables.automations = [automation(TALKS_SOURCE, 'stories', true, '2026-11-28T17:00:00.000Z')];
    const page = await readChannelPage(ORG, { accountId: null, after: null }, NOW);
    if ('key' in page) throw new Error(page.key);
    expect(page.channels.map((channel) => channel.id)).toEqual([SHOP, TALKS]);
    expect(page.accountId).toBe(TALKS);
    expect(page.videos.map((v) => v.videoId)).toEqual(['aaaaaaaaaa2', 'aaaaaaaaaa1']);
    expect(page.watchedSince).toBe('2026-11-28T17:00:00.000Z');
    expect(page.more).toBe(false);
    // the first page was read an hour ago: nothing was asked of YouTube
    expect(calls).toEqual([]);
  });

  it('shows the first channel when nothing watches one, and the one asked for when asked', async () => {
    const first = await readChannelPage(ORG, { accountId: null, after: null }, NOW);
    if ('key' in first) throw new Error(first.key);
    expect(first.accountId).toBe(SHOP);
    expect(first.videos.map((v) => v.videoId)).toEqual(['bbbbbbbbbb1']);
    expect(first.watchedSince).toBeNull();

    const asked = await readChannelPage(ORG, { accountId: TALKS, after: null }, NOW);
    if ('key' in asked) throw new Error(asked.key);
    expect(asked.accountId).toBe(TALKS);
    expect(asked.videos).toHaveLength(2);
  });

  it('dates the watch from the earliest automation still on for that channel, never from one turned off', async () => {
    state.db.tables.automations = [
      automation(TALKS_SOURCE, 'clips', false, '2026-11-01T00:00:00.000Z'),
      automation(TALKS_SOURCE, 'stories', true, '2026-11-28T17:00:00.000Z'),
      automation(TALKS_SOURCE, 'clips', true, '2026-11-28T20:00:00.000Z'),
      // another organisation's automation on a channel with the same id is never counted
      automation(THEIR_SOURCE, 'stories', true, '2026-10-01T00:00:00.000Z', OTHER_ORG),
    ];
    const page = await readChannelPage(ORG, { accountId: TALKS, after: null }, NOW);
    if ('key' in page) throw new Error(page.key);
    expect(page.watchedSince).toBe('2026-11-28T17:00:00.000Z');
  });

  it('refuses an account that is not one of the organisation’s connected YouTube channels', async () => {
    for (const accountId of [THEIRS, PAGE]) {
      const page = await readChannelPage(ORG, { accountId, after: null }, NOW);
      expect(page).toEqual({ ok: false, key: 'err.notFound' });
    }
    expect(calls).toEqual([]);
  });

  it('makes a channel never opened before a source once, asking YouTube for its uploads list, then asks nothing', async () => {
    state.db.tables.source_channels = state.db.tables.source_channels!.filter((row) => row.id !== SHOP_SOURCE);
    const first = await readChannelPage(ORG, { accountId: SHOP, after: null }, NOW);
    if ('key' in first) throw new Error(first.key);
    expect(calls.filter((url) => url.includes('/channels'))).toHaveLength(1);
    expect(state.db.tables.source_channels!.filter((row) => row.account_id === SHOP && row.org_id === ORG)).toHaveLength(1);

    calls = [];
    await readChannelPage(ORG, { accountId: SHOP, after: null }, NOW + 60_000);
    expect(calls.filter((url) => url.includes('/channels'))).toEqual([]);
  });

  it('reads every table in the organisation it is handed', async () => {
    state.db.tables.automations = [automation(TALKS_SOURCE, 'stories', true, '2026-11-28T17:00:00.000Z')];
    await readChannelPage(ORG, { accountId: null, after: null }, NOW);
    expect(state.db.queries.length).toBeGreaterThan(0);
    for (const query of state.db.queries) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });
});

describe('the video a picture is asked for', () => {
  it('is found by its row in the organisation that asks, and never in another', async () => {
    const ours = state.db.tables.channel_videos!.find((row) => row.video_id === 'aaaaaaaaaa1')!;
    const theirs = state.db.tables.channel_videos!.find((row) => row.org_id === OTHER_ORG)!;
    expect(await channelVideoIdOf(ORG, ours.id as string)).toBe('aaaaaaaaaa1');
    expect(await channelVideoIdOf(ORG, theirs.id as string)).toBeNull();
    expect(await channelVideoIdOf(ORG, crypto.randomUUID())).toBeNull();
  });
});
