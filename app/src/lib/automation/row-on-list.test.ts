import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { VideoFacts } from '@/lib/youtube/uploads';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The row a named video stands in on its channel's kept list, at its seam: the fake Supabase plays the lists, and
 * `fetch` plays the Data API for a channel of seven videos, two on a page, counting every call. The list's own reading
 * is the real one (`sources.ts`), since what is held here is that a video named by a link never leaves a hole in it.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const SOURCE = '44444444-4444-4444-8444-444444444444';
const FOREIGN_SOURCE = '44444444-4444-4444-8444-444444444445';
const CHANNEL = `UC${'a'.repeat(22)}`;
const UPLOADS = `UU${'a'.repeat(22)}`;
const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const PAGE = 2;

/** How long YouTube takes over a page of the list. */
const PAGE_TAKES_MS = 2000;

const state: { db: FakeDatabase; refused: boolean; calls: URL[]; elapsedMs: number } = { db: fakeDatabase(), refused: false, calls: [], elapsedMs: 0 };

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: () => undefined }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/publishing/accounts', () => ({
  reachAccount: async () => ({ id: ACCOUNT, platform: 'youtube', externalId: CHANNEL, name: 'Channel', handle: null, token: 'ya29.token', parentId: null }),
}));

const { rowOnList, READING_BUDGET_MS } = await import('./row-on-list');

/** The channel's videos, newest first: `v7` published on the 17th down to `v1` on the 11th. */
const CHANNEL_VIDEOS = [7, 6, 5, 4, 3, 2, 1].map((n) => ({ videoId: `v${n}aaaaaaaaa`, publishedAt: `2026-12-1${n}T10:00:00.000Z` }));
const video = (n: number) => CHANNEL_VIDEOS.find(({ videoId }) => videoId === `v${n}aaaaaaaaa`)!;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function youtube(videos: readonly { videoId: string; publishedAt: string }[]): void {
  vi.stubGlobal('fetch', async (address: string) => {
    const url = new URL(String(address));
    state.calls.push(url);
    if (state.refused) return json({ error: { code: 403, message: 'quotaExceeded', errors: [{ reason: 'quotaExceeded' }] } }, 403);
    if (url.pathname.endsWith('/channels')) return json({ items: [{ id: CHANNEL, contentDetails: { relatedPlaylists: { uploads: UPLOADS } } }] });
    if (url.pathname.endsWith('/playlistItems')) {
      state.elapsedMs += PAGE_TAKES_MS;
      const from = Number((url.searchParams.get('pageToken') ?? 'P0').slice(1));
      const items = videos.slice(from, from + PAGE).map(({ videoId, publishedAt }) => ({ contentDetails: { videoId, ...(publishedAt ? { videoPublishedAt: publishedAt } : {}) }, snippet: { title: videoId } }));
      return json({ items, ...(from + PAGE < videos.length ? { nextPageToken: `P${from + PAGE}` } : {}) });
    }
    const ids = (url.searchParams.get('id') ?? '').split(',');
    return json({
      items: videos
        .filter(({ videoId }) => ids.includes(videoId))
        .map(({ videoId, publishedAt }) => ({
          id: videoId,
          snippet: { title: videoId, publishedAt, liveBroadcastContent: 'none', channelId: CHANNEL },
          contentDetails: { duration: 'PT20M' },
          status: { uploadStatus: 'processed', privacyStatus: 'public' },
        })),
    });
  });
}

const pagesAsked = (): (string | null)[] => state.calls.filter((url) => url.pathname.endsWith('/playlistItems')).map((url) => url.searchParams.get('pageToken'));
const keptIds = (): unknown[] => (state.db.tables.channel_videos ?? []).filter((row) => row.org_id === ORG).map((row) => row.video_id).sort();

const source = (overrides: Row = {}): Row => ({
  id: SOURCE,
  org_id: ORG,
  account_id: ACCOUNT,
  channel_id: CHANNEL,
  uploads_playlist: UPLOADS,
  next_page_token: null,
  list_complete: false,
  first_page_at: new Date(NOW).toISOString(),
  reading_until: null,
  updated_at: '2026-12-20T11:00:00.000Z',
  ...overrides,
});
const kept = (n: number, overrides: Row = {}): Row => {
  const { videoId, publishedAt } = video(n);
  return { id: `row-${n}`, org_id: ORG, source_id: SOURCE, video_id: videoId, title: videoId, published_at: publishedAt, list_key: `${publishedAt}|${videoId}`, state: 'listed', run_id: null, ...overrides };
};

/** What Postgres fills in by itself on a new row of each table, and the stand-in does not (migration `0028`). */
const DEFAULTS: Readonly<Record<string, () => Row>> = {
  source_channels: () => ({ next_page_token: null, list_complete: false, first_page_at: null, reading_until: null, updated_at: new Date(NOW).toISOString() }),
  channel_videos: () => ({ id: crypto.randomUUID(), state: 'listed', run_id: null }),
};
const withDefaults: NonNullable<FakeDatabase['beforeWrite']> = ({ table, op, values }) => {
  if (op !== 'insert' && op !== 'upsert') return;
  for (const row of [values].flat() as Row[]) Object.assign(row, { ...DEFAULTS[table]?.(), ...row });
};

const waited: number[] = [];
/** The clock of an ask; `meanwhile` is what happens on the list while it waits. */
const clock = (meanwhile: () => void = () => undefined) => ({
  now: () => NOW + state.elapsedMs,
  wait: async (ms: number) => {
    waited.push(ms);
    state.elapsedMs += ms;
    meanwhile();
  },
});
/** What YouTube just said of the video a link names. */
const facts = (videoId: string, publishedAt: string): VideoFacts => ({ videoId, title: videoId, publishedAt, channelId: CHANNEL, seconds: 1200, privacy: 'public', uploadStatus: 'processed', live: 'none' });
const ask = (videoId: string, publishedAt = '2026-12-01T10:00:00.000Z') => rowOnList(ORG, ACCOUNT, facts(videoId, publishedAt), clock());
const find = (n: number, meanwhile?: () => void) => rowOnList(ORG, ACCOUNT, facts(video(n).videoId, video(n).publishedAt), clock(meanwhile));
const rowIdOf = (n: number): unknown => state.db.tables.channel_videos?.find((row) => row.org_id === ORG && row.video_id === video(n).videoId)?.id;

/** Every read and every change of a kept row names whose it is, and every read of a list's videos which list. */
const expectScoped = (): void => {
  const asked = queriesBy(state.db, 'admin').filter(({ op }) => op !== 'insert' && op !== 'upsert');
  expect(asked).not.toEqual([]);
  for (const query of asked) expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  for (const query of asked.filter(({ table, op }) => table === 'channel_videos' && op === 'select')) expect(query.filters).toContainEqual(['source_id', 'eq', SOURCE]);
};

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.beforeWrite = withDefaults;
  state.db.unique = { source_channels: ['org_id', 'account_id'], channel_videos: ['source_id', 'video_id'] };
  state.refused = false;
  state.calls = [];
  state.elapsedMs = 0;
  waited.length = 0;
  youtube(CHANNEL_VIDEOS);
});
afterEach(() => vi.unstubAllGlobals());

describe('a video already on the list', () => {
  it('is its row, and YouTube is asked nothing', async () => {
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [kept(7), kept(6)];
    expect(await find(6)).toBe('row-6');
    expect(state.calls).toEqual([]);
  });

  it('is told what YouTube just said of it, since an export older than the day it was made public does not hold it', async () => {
    const drafted = '2026-12-02T08:00:00.000Z';
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [kept(7), kept(6, { privacy: 'private', eligibility: 'not-public', published_at: drafted, list_key: `${drafted}|${video(6).videoId}` })];
    expect(await find(6)).toBe('row-6');
    const { videoId, publishedAt } = video(6);
    expect(state.db.tables.channel_videos[1]).toMatchObject({ privacy: 'public', eligibility: 'eligible', published_at: publishedAt, list_key: `${publishedAt}|${videoId}`, facts_at: new Date(NOW).toISOString() });
    expect(state.db.tables.channel_videos[0]).toEqual(kept(7));
    expectScoped();
  });

  it('is no row to go by when that cannot be written', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [kept(6)];
    state.db.failures = { 'channel_videos:update': { code: '57014', message: 'canceling statement' } };
    expect(await find(6)).toBeNull();
    expect(said).toHaveBeenCalledOnce();
    said.mockRestore();
  });
});

describe('a video the list has not reached', () => {
  it('uploaded since the last look, however lately, is read from the top, with every upload between it and what is kept', async () => {
    state.db.tables.source_channels = [source({ next_page_token: 'P6' })];
    state.db.tables.channel_videos = [kept(3), kept(2)];
    expect(await find(7)).toBe(rowIdOf(7));
    expect(pagesAsked()).toEqual([null, 'P2', 'P4']);
    expect(keptIds()).toEqual([2, 3, 4, 5, 6, 7].map((n) => video(n).videoId));
    // where reading stopped is where the next person who scrolls goes on from
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ next_page_token: 'P6', reading_until: null });
  });

  it('older than what is kept is read down to, page after page, and no further', async () => {
    state.db.tables.source_channels = [source({ next_page_token: 'P2' })];
    state.db.tables.channel_videos = [kept(7), kept(6)];
    expect(await find(2)).toBe(rowIdOf(2));
    expect(pagesAsked()).toEqual([null, 'P2', 'P4']);
    expect(keptIds()).toEqual([2, 3, 4, 5, 6, 7].map((n) => video(n).videoId));
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ next_page_token: 'P6' });
    expectScoped();
  });

  it('on a channel whose list nobody opened yet is found on it, and the list is kept', async () => {
    expect(await find(4)).toBe(rowIdOf(4));
    expect(rowIdOf(4)).toEqual(expect.any(String));
    expect(state.db.tables.source_channels).toEqual([expect.objectContaining({ org_id: ORG, account_id: ACCOUNT, channel_id: CHANNEL, next_page_token: 'P4' })]);
  });

  it('is read down to on a list told to start again, whose top has not been looked at since', async () => {
    state.db.tables.source_channels = [source({ first_page_at: null })];
    state.db.tables.channel_videos = [kept(5), kept(1)];
    expect(await find(3)).toBe(rowIdOf(3));
    expect(rowIdOf(3)).toEqual(expect.any(String));
  });

  it('is read down to past a first page that names no publication time', async () => {
    youtube([{ videoId: 'draftaaaaaa', publishedAt: '' }, { videoId: 'draftbbbbbb', publishedAt: '' }, ...CHANNEL_VIDEOS]);
    expect(await find(7)).toBe(rowIdOf(7));
    expect(rowIdOf(7)).toEqual(expect.any(String));
  });

  it('is waited for while another request reads the list, and found once that one has it', async () => {
    state.db.tables.source_channels = [source({ reading_until: new Date(NOW + 20_000).toISOString() })];
    state.db.tables.channel_videos = [kept(6)];
    const other = (): void => {
      state.db.tables.channel_videos?.push(kept(7));
    };
    expect(await find(7, other)).toBe('row-7');
    expect(waited).toHaveLength(1);
    expect(state.calls).toEqual([]);
  });
});

describe('a video with no row to give', () => {
  it('is none once the list was read to its end', async () => {
    expect(await ask('notthereaaa')).toBeNull();
    expect(pagesAsked()).toEqual([null, 'P2', 'P4', 'P6']);
  });

  it('is none when the list is longer than one ask has time for, says so, and the next ask reads on', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const long = Array.from({ length: 60 }, (_, at) => ({ videoId: `long${String(at).padStart(7, '0')}`, publishedAt: new Date(NOW - at * 86_400_000).toISOString() }));
    youtube(long);
    const last = long[30]!.videoId;
    expect(await ask(last)).toBeNull();
    expect(pagesAsked()).toHaveLength(READING_BUDGET_MS / PAGE_TAKES_MS);
    expect(said).toHaveBeenCalledOnce();
    expect(said.mock.calls[0]?.[0]).not.toContain(last);
    expect(await ask(last)).toEqual(expect.any(String));
    said.mockRestore();
  });

  it('is none while another request keeps the list, after a bounded wait', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.tables.source_channels = [source({ reading_until: new Date(NOW + 60_000).toISOString() })];
    expect(await find(7)).toBeNull();
    expect(waited.reduce((sum, ms) => sum + ms, 0)).toBe(READING_BUDGET_MS);
    expect(state.calls).toEqual([]);
    said.mockRestore();
  });

  it('is none when YouTube refuses the list, and the reading is given back', async () => {
    state.db.tables.source_channels = [source()];
    state.refused = true;
    expect(await find(4)).toBeNull();
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ reading_until: null });
  });

  it('never is another organisation’s row, nor another channel’s', async () => {
    state.db.tables.source_channels = [source({ list_complete: true })];
    state.db.tables.channel_videos = [
      kept(4, { id: 'theirs', org_id: OTHER_ORG, source_id: FOREIGN_SOURCE }),
      kept(4, { id: 'on another channel', source_id: FOREIGN_SOURCE }),
    ];
    youtube([]);
    expect(await find(4)).toBeNull();
    expectScoped();
  });
});

