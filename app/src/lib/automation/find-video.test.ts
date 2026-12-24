import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

import type { ErrorReader, PlatformCall } from '@/lib/publishing/platform-http';
import type { FileFacts, FindAnswer, FindCursor, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';


/**
 * The search at its seam: the fake Supabase plays the database (the accounts and the kept lists are read by the real
 * modules) and a faked `platformCall` plays the Data API, counting every call, since each one is a unit of quota.
 * Every answer of the fake goes through the real parser, so the real schemas read it.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_A = '33333333-3333-4333-8333-333333333333';
const ACCOUNT_B = '88888888-8888-4888-8888-888888888888';
const FOREIGN_ACCOUNT = '00000000-0000-4000-8000-000000000001';
const SOURCE_A = '44444444-4444-4444-8444-444444444444';
const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const HOUR = 3_600_000;
const SECONDS = 1200;

type Video = {
  id: string;
  publishedAt: string;
  title: string;
  seconds: number;
  size: number;
  ms: number;
  /** the uploads list names it with no publication time, as it does a private one */
  unpublished?: true;
};

const state: {
  db: FakeDatabase;
  /** each account's uploads, newest first */
  channels: Record<string, Video[]>;
  calls: { kind: string; url: URL; account: string }[];
  /** what the Data API refuses: every call of a kind, one page of the uploads (`page`), or all but the first (`after`) */
  refused: { kind: string; status: number; reason: string; page?: string; after?: number } | null;
  reached: string[];
} = { db: fakeDatabase(), channels: {}, calls: [], refused: null, reached: [] };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/publishing/accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/publishing/accounts')>()),
  reachAccount: async (orgId: string, accountId: string) => {
    state.reached.push(orgId);
    return { id: accountId, platform: 'youtube', externalId: channelIdOf(accountId), name: 'Channel', handle: null, token: `token-${accountId}`, parentId: null };
  },
}));
vi.mock('@/lib/publishing/platform-http', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/publishing/platform-http')>();
  return {
    ...real,
    platformCall: <T,>(call: PlatformCall, schema: z.ZodType<T>, readError: ErrorReader) => real.platformAnswer(youtube(call), schema, readError),
  };
});

const { findVideo, walkVideos } = await import('./find-video');

const channelIdOf = (accountId: string): string => `UC${accountId.slice(0, 1).repeat(22)}`;
const uploadsOf = (accountId: string): string => `UU${accountId.slice(0, 1).repeat(22)}`;
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The Data API, for the account whose token the call carries: its playlist, its uploads in pages, and facts by id. */
function youtube(call: PlatformCall): Response {
  const url = new URL(call.url);
  const kind = url.pathname.split('/').at(-1) ?? '';
  const account = (call.headers?.authorization ?? '').replace('Bearer token-', '');
  state.calls.push({ kind, url, account });
  const { page: refusedPage, after = 0 } = state.refused ?? {};
  const isRefused =
    state.refused?.kind === kind &&
    (refusedPage === undefined || url.searchParams.get('pageToken') === refusedPage) &&
    state.calls.filter((made) => made.kind === kind).length > after;
  if (state.refused && isRefused) {
    return json({ error: { code: state.refused.status, message: state.refused.reason, errors: [{ reason: state.refused.reason }] } }, state.refused.status);
  }
  const videos = state.channels[account] ?? [];
  if (kind === 'channels') return json({ items: [{ id: channelIdOf(account), contentDetails: { relatedPlaylists: { uploads: uploadsOf(account) } } }] });
  if (kind === 'playlistItems') {
    const page = Number(url.searchParams.get('pageToken')?.slice(1) ?? 0);
    const items = videos
      .slice(page * 50, (page + 1) * 50)
      .map((v) => ({ contentDetails: { videoId: v.id, ...(v.unpublished ? {} : { videoPublishedAt: v.publishedAt }) }, snippet: { title: v.title } }));
    return json({ items, ...(videos.length > (page + 1) * 50 ? { nextPageToken: `P${page + 1}` } : {}) });
  }
  const withFile = url.searchParams.get('part')?.includes('fileDetails') ?? false;
  const asked = (url.searchParams.get('id') ?? '').split(',');
  const items = videos
    .filter((v) => asked.includes(v.id))
    .map((v) => ({
      id: v.id,
      snippet: { title: v.title, publishedAt: v.publishedAt, liveBroadcastContent: 'none' },
      contentDetails: { duration: `PT${v.seconds}S` },
      status: { uploadStatus: 'processed', privacyStatus: 'public' },
      ...(withFile ? { fileDetails: { fileSize: String(v.size), durationMs: String(v.ms) } } : {}),
    }));
  return json({ items });
}

/** `count` uploads, newest first: ids, titles and file sizes that are each their own, all `SECONDS` long. */
function uploads(count: number, prefix = 'v', change: (n: number) => Partial<Video> = () => ({})): Video[] {
  return Array.from({ length: count }, (_, n) => ({
    id: prefix + String(n).padStart(10, '0'),
    publishedAt: new Date(NOW - (n + 1) * HOUR).toISOString(),
    title: `Video ${prefix} ${n}`,
    seconds: SECONDS,
    size: 700_000_000 + n,
    ms: SECONDS * 1000 + 123,
    ...change(n),
  }));
}

const file = (overrides: Partial<FileFacts> = {}): FileFacts => ({ name: 'My Episode.mp4', sizeBytes: 123_456, durationMs: SECONDS * 1000, ...overrides });

const account = (id: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  platform: 'youtube',
  external_id: channelIdOf(id),
  name: 'Channel',
  handle: null,
  parent_id: null,
  status: 'connected',
  connected_at: '2026-12-01T00:00:00.000Z',
  picture_url: null,
  ...overrides,
});

const sourceRow = (overrides: Row = {}): Row => ({
  id: SOURCE_A,
  org_id: ORG,
  account_id: ACCOUNT_A,
  channel_id: channelIdOf(ACCOUNT_A),
  uploads_playlist: uploadsOf(ACCOUNT_A),
  next_page_token: null,
  list_complete: false,
  first_page_at: null,
  reading_until: null,
  updated_at: '2026-12-23T11:00:00.000Z',
  ...overrides,
});

const keptRow = (video: Video, overrides: Row = {}): Row => ({
  id: crypto.randomUUID(),
  org_id: ORG,
  source_id: SOURCE_A,
  video_id: video.id,
  title: video.title,
  published_at: video.publishedAt,
  list_key: `${video.publishedAt}|${video.id}`,
  seconds: video.seconds,
  eligibility: 'eligible',
  state: 'listed',
  run_id: null,
  worked_at: null,
  ...overrides,
});

const calls = (): string[] => state.calls.map((call) => call.kind);

async function step(looked: FileFacts, cursor: FindCursor | null = null, nowMs = NOW): Promise<FindAnswer> {
  const answer = await findVideo(ORG, looked, cursor, nowMs);
  if (!('state' in answer)) throw new Error(`refused: ${answer.key}`);
  return answer;
}

function cursorOf(answer: FindAnswer): FindCursor {
  if (answer.state !== 'more') throw new Error(`the search ended: ${JSON.stringify(answer)}`);
  return answer.cursor;
}

/** Every request of a search, from the start to its end. */
async function search(looked: FileFacts): Promise<FindAnswer[]> {
  const answers: FindAnswer[] = [];
  let cursor: FindCursor | null = null;
  for (let request = 0; request < 30; request += 1) {
    const answer: FindAnswer = await step(looked, cursor);
    answers.push(answer);
    if (answer.state !== 'more') return answers;
    cursor = answer.cursor;
  }
  throw new Error('the search never ended');
}

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.unique = { source_channels: ['org_id', 'account_id'] };
  // the columns' defaults of migration 0028, which the fake does not fill by itself
  state.db.beforeWrite = (query) => {
    if (query.table === 'source_channels' && query.op === 'insert') {
      Object.assign(query.values as Row, { next_page_token: null, list_complete: false, first_page_at: null, reading_until: null, updated_at: '2026-12-23T11:00:00.000Z' });
    }
    if (query.table === 'channel_videos' && query.op === 'upsert') {
      for (const row of query.values as Row[]) Object.assign(row, { id: crypto.randomUUID(), state: 'listed' });
    }
  };
  state.db.tables.publishing_accounts = [account(ACCOUNT_A)];
  state.channels = { [ACCOUNT_A]: uploads(50) };
  state.calls = [];
  state.refused = null;
  state.reached = [];
});

describe('the units a search spends', () => {
  it('costs the channel once, the page once and one look at fifty new videos and their files', async () => {
    // a full page may have more after it, so a second request finds the list's end, and asks YouTube nothing
    const answers = await search(file());
    expect(answers).toHaveLength(2);
    expect(answers.at(-1)).toEqual({ state: 'refused', why: 'length' });
    expect(calls()).toEqual(['channels', 'playlistItems', 'videos']);
    const look = state.calls.at(-1)!.url.searchParams;
    expect(look.get('part')).toBe('snippet,contentDetails,status,fileDetails');
    expect(look.get('id')?.split(',')).toHaveLength(50);
  });

  it('costs at most one unit to search the same channel again within six hours', async () => {
    await search(file());
    state.calls = [];
    expect((await search(file())).at(-1)).toEqual({ state: 'refused', why: 'length' });
    expect(calls()).toEqual(['videos']);
    expect(state.calls[0]!.url.searchParams.get('id')?.split(',')).toHaveLength(50);
  });

  it('asks about no file when no kept video is as long', async () => {
    await search(file());
    state.calls = [];
    expect((await search(file({ durationMs: 60_000 }))).at(-1)).toEqual({ state: 'refused', why: 'none' });
    expect(calls()).toEqual([]);
  });

  it('asks about the files of the videos within two seconds, and of any whose length is unknown', async () => {
    const list = uploads(4, 'v', (n) => ({ seconds: [SECONDS + 2, SECONDS + 3, SECONDS - 2, SECONDS][n]! }));
    state.channels = { [ACCOUNT_A]: list };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    state.db.tables.channel_videos = [keptRow(list[0]!), keptRow(list[1]!), keptRow(list[2]!), keptRow(list[3]!, { seconds: null })];
    await step(file());
    expect(state.calls[0]!.url.searchParams.get('id')).toBe(`${list[0]!.id},${list[2]!.id},${list[3]!.id}`);
  });

  it('asks about every video of the page when the file’s length is unknown', async () => {
    state.channels = { [ACCOUNT_A]: uploads(3, 'v', (n) => ({ seconds: 100 * (n + 1) })) };
    await step(file());
    state.calls = [];
    await step(file({ durationMs: null }), null, NOW + 1000);
    expect(calls()).toEqual(['videos']);
    expect(state.calls[0]!.url.searchParams.get('id')?.split(',')).toHaveLength(3);
  });

  it('looks for uploads made since the last look, for one unit more, once that look is a minute old', async () => {
    await search(file());
    state.calls = [];
    await step(file({ durationMs: 60_000 }), null, NOW + 59_000);
    expect(calls()).toEqual([]);
    await step(file({ durationMs: 60_000 }), null, NOW + 60_000);
    expect(calls()).toEqual(['playlistItems']);
  });
});

describe('what a search answers', () => {
  it('takes a video of the very size at once, without reading further, with its row’s picture', async () => {
    state.channels = { [ACCOUNT_A]: uploads(120) };
    const wanted = state.channels[ACCOUNT_A]![7]!;
    const answer = await step(file({ sizeBytes: wanted.size }));
    const row = state.db.tables.channel_videos!.find((kept) => kept.video_id === wanted.id)!;
    expect(answer).toEqual({ state: 'found', video: { videoId: wanted.id, accountId: ACCOUNT_A, title: wanted.title, picture: `/api/channel-videos/${String(row.id)}/picture` } });
    expect(calls()).toEqual(['channels', 'playlistItems', 'videos']);
  });

  it('holds a title match until the list ends, since a later video may be the very size', async () => {
    state.channels = { [ACCOUNT_A]: uploads(60, 'v', (n) => (n === 3 ? { title: 'My Episode' } : {})) };
    const [match, last] = [state.channels[ACCOUNT_A]![3]!, state.channels[ACCOUNT_A]![49]!];
    const first = await step(file());
    expect(first).toEqual({
      state: 'more',
      cursor: { channel: 0, after: `${last.publishedAt}|${last.id}`, studio: [expect.objectContaining({ videoId: match.id })], length: true },
    });
    expect(await step(file(), cursorOf(first))).toMatchObject({ state: 'found', video: { videoId: match.id } });
    expect(calls()).toEqual(['channels', 'playlistItems', 'videos', 'playlistItems', 'videos']);
  });

  it('takes a later video of the very size over an earlier title match', async () => {
    state.channels = { [ACCOUNT_A]: uploads(60, 'v', (n) => (n === 3 ? { title: 'My Episode' } : {})) };
    const exact = state.channels[ACCOUNT_A]![55]!;
    expect((await search(file({ sizeBytes: exact.size }))).at(-1)).toMatchObject({ state: 'found', video: { videoId: exact.id } });
  });

  it('reads the file’s own length, and the listed one only when the file has none', async () => {
    // listed as long as the file, but the file itself is five seconds longer: not the one
    state.channels = { [ACCOUNT_A]: uploads(1, 'v', () => ({ title: 'My Episode', ms: SECONDS * 1000 + 5000 })) };
    expect(await step(file())).toEqual({ state: 'refused', why: 'none' });
    state.channels = { [ACCOUNT_A]: uploads(1, 'v', () => ({ title: 'My Episode', ms: 0 })) };
    expect(await step(file(), null, NOW + HOUR)).toMatchObject({ state: 'found' });
  });

  it('finds a video published after the search that refused its file, without waiting for the list’s six hours', async () => {
    const [fresh, ...older] = uploads(4);
    state.channels = { [ACCOUNT_A]: older };
    const looked = file({ sizeBytes: fresh!.size });
    expect(await step(looked)).toMatchObject({ state: 'refused' });
    state.channels = { [ACCOUNT_A]: [fresh!, ...older] };
    expect(await step(looked, null, NOW + 5 * 60_000)).toMatchObject({ state: 'found', video: { videoId: fresh!.id } });
  });

  describe('after more uploads than a page holds since the last look', () => {
    /** A list read whole, then `added` uploads made since; the wanted file is the one `depth` from the top. */
    const grown = async (added: number, depth: number) => {
      const all = uploads(added + 30);
      state.channels = { [ACCOUNT_A]: all.slice(added) };
      expect((await search(file({ durationMs: 60_000 }))).at(-1)).toEqual({ state: 'refused', why: 'none' });
      state.channels = { [ACCOUNT_A]: all };
      state.calls = [];
      return { all, wanted: all[depth]!, looked: file({ sizeBytes: all[depth]!.size }) };
    };
    const later = NOW + HOUR;
    const searchLater = async (looked: FileFacts): Promise<FindAnswer | undefined> => {
      let cursor: FindCursor | null = null;
      for (let request = 0; request < 30; request += 1) {
        const answer: FindAnswer = await step(looked, cursor, later);
        if (answer.state !== 'more') return answer;
        cursor = answer.cursor;
      }
      throw new Error('the search never ended');
    };

    it.each([
      [60, 55],
      [160, 125],
    ])('finds the one among %i new uploads that is %i from the top, in the same search', async (added, depth) => {
      const { all, wanted, looked } = await grown(added, depth);
      expect(await searchLater(looked)).toMatchObject({ state: 'found', video: { videoId: wanted.id } });
      expect(state.db.tables.channel_videos).toHaveLength(all.length);
    });

    it('leaves no hole in the list when one of the pages cannot be read: the next look brings them all', async () => {
      const { all, wanted, looked } = await grown(60, 55);
      const [first] = all;
      state.refused = { kind: 'playlistItems', status: 403, reason: 'quotaExceeded', page: 'P1' };
      expect(await findVideo(ORG, looked, null, later)).toEqual({ ok: false, key: 'pub.err.limit' });
      expect(state.db.tables.channel_videos!.some((row) => row.video_id === first!.id)).toBe(false);

      state.refused = null;
      expect(await searchLater(looked)).toMatchObject({ state: 'found', video: { videoId: wanted.id } });
      expect(state.db.tables.channel_videos).toHaveLength(all.length);
    });

    it('leaves no hole when the facts of the newer page are refused after the older one was kept', async () => {
      const { all, wanted, looked } = await grown(60, 5);
      state.refused = { kind: 'videos', status: 403, reason: 'quotaExceeded', after: 1 };
      expect(await findVideo(ORG, looked, null, later)).toEqual({ ok: false, key: 'pub.err.limit' });

      state.refused = null;
      expect(await searchLater(looked)).toMatchObject({ state: 'found', video: { videoId: wanted.id } });
      expect(state.db.tables.channel_videos).toHaveLength(all.length);
    });

    it('reads one page when it holds a video already kept', async () => {
      const { looked } = await grown(10, 3);
      await step(looked, null, later);
      expect(calls().filter((kind) => kind === 'playlistItems')).toHaveLength(1);
    });
  });

  it('compares the name with the title YouTube gives now, not the one kept before the video was renamed', async () => {
    const list = uploads(2, 'v', (n) => (n === 0 ? { title: 'My Episode' } : { title: 'Another' }));
    state.channels = { [ACCOUNT_A]: list };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    // the names the two were kept under: the file's is on the wrong one
    state.db.tables.channel_videos = [keptRow(list[0]!, { title: 'Working title' }), keptRow(list[1]!, { title: 'My Episode' })];
    expect(await step(file())).toMatchObject({ state: 'found', video: { videoId: list[0]!.id, title: 'My Episode' } });
    expect(calls()).toEqual(['videos']);
  });

  it('searches every connected channel, one after another, in the order of their ids', async () => {
    state.db.tables.publishing_accounts = [account(ACCOUNT_B, { connected_at: '2026-11-01T00:00:00.000Z' }), account(ACCOUNT_A)];
    state.channels = { [ACCOUNT_A]: uploads(2), [ACCOUNT_B]: uploads(2, 'w') };
    const wanted = state.channels[ACCOUNT_B]![1]!;
    const first = await step(file({ sizeBytes: wanted.size + 1000, durationMs: SECONDS * 1000 }));
    expect(first).toEqual({ state: 'more', cursor: { channel: 1, after: null, studio: [], length: true } });
    state.channels[ACCOUNT_B]![1]!.size = 9_999_999;
    expect(await step(file({ sizeBytes: 9_999_999 }), cursorOf(first))).toMatchObject({ state: 'found', video: { videoId: wanted.id, accountId: ACCOUNT_B } });
    expect(state.calls.map((call) => `${call.account}:${call.kind}`)).toEqual([
      `${ACCOUNT_A}:channels`,
      `${ACCOUNT_A}:playlistItems`,
      `${ACCOUNT_A}:videos`,
      `${ACCOUNT_B}:channels`,
      `${ACCOUNT_B}:playlistItems`,
      `${ACCOUNT_B}:videos`,
    ]);
  });

  it('refuses when the organisation has no connected YouTube channel, and asks YouTube nothing', async () => {
    state.db.tables.publishing_accounts = [
      account(ACCOUNT_A, { status: 'error' }),
      account(ACCOUNT_B, { platform: 'facebook' }),
      account(FOREIGN_ACCOUNT, { org_id: OTHER_ORG }),
    ];
    expect(await findVideo(ORG, file(), null, NOW)).toEqual({ ok: false, key: 'clips.err.connectChannel' });
    expect(calls()).toEqual([]);
  });

  it.each([
    ['none', () => ({ seconds: 600, ms: 600_000 })],
    ['length', () => ({})],
    ['many', () => ({ title: 'My Episode' })],
    ['many', () => ({ size: 123_456 })],
  ] as const)('refuses as %s', async (why, change) => {
    state.channels = { [ACCOUNT_A]: uploads(2, 'v', change) };
    expect(await step(file())).toEqual({ state: 'refused', why });
  });

  it('refuses two title matches found on two channels', async () => {
    state.db.tables.publishing_accounts = [account(ACCOUNT_A), account(ACCOUNT_B)];
    const title = () => ({ title: 'My Episode' });
    state.channels = { [ACCOUNT_A]: uploads(1, 'v', title), [ACCOUNT_B]: uploads(1, 'w', title) };
    expect((await search(file())).at(-1)).toEqual({ state: 'refused', why: 'many' });
  });

  it('judges a cursor past the last channel by what it carried', async () => {
    const studio = [{ videoId: 'v0000000000', accountId: ACCOUNT_A, title: 'My Episode', picture: null }];
    expect(await step(file(), { channel: 1, after: null, studio, length: true })).toEqual({ state: 'found', video: studio[0] });
    expect(await step(file(), { channel: 7, after: null, studio: [], length: false })).toEqual({ state: 'refused', why: 'none' });
    expect(calls()).toEqual([]);
  });

  it('takes no video YouTube stopped describing since it was kept, nor one kept as gone', async () => {
    const list = uploads(3, 'v', () => ({ title: 'My Episode' }));
    // the first was deleted and uploaded again: YouTube no longer describes it
    state.channels = { [ACCOUNT_A]: list.slice(1) };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    state.db.tables.channel_videos = [keptRow(list[0]!), keptRow(list[1]!), keptRow(list[2]!, { eligibility: 'gone' })];
    expect(await step(file())).toMatchObject({ state: 'found', video: { videoId: list[1]!.id } });
    expect(state.calls[0]!.url.searchParams.get('id')).toBe(`${list[0]!.id},${list[1]!.id}`);
  });

  it('asks about a kept video whose length is 0, YouTube’s word for not known yet', async () => {
    const list = uploads(1);
    state.channels = { [ACCOUNT_A]: list };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    state.db.tables.channel_videos = [keptRow(list[0]!, { seconds: 0 })];
    expect(await step(file({ sizeBytes: list[0]!.size }))).toMatchObject({ state: 'found', video: { videoId: list[0]!.id } });
  });

  it('reads on from the top when the newest page lists nothing to keep', async () => {
    state.channels = { [ACCOUNT_A]: uploads(60, 'v', (n) => (n < 50 ? { unpublished: true } : {})) };
    const wanted = state.channels[ACCOUNT_A]![55]!;
    const looked = file({ sizeBytes: wanted.size });
    const first = await step(looked);
    expect(first).toEqual({ state: 'more', cursor: { channel: 0, after: null, studio: [], length: false } });
    expect(await step(looked, cursorOf(first))).toMatchObject({ state: 'found', video: { videoId: wanted.id } });
    expect(calls()).toEqual(['channels', 'playlistItems', 'playlistItems', 'videos']);
  });

  it('returns what YouTube refused instead of throwing', async () => {
    state.refused = { kind: 'playlistItems', status: 403, reason: 'quotaExceeded' };
    expect(await findVideo(ORG, file(), null, NOW)).toEqual({ ok: false, key: 'pub.err.limit' });

    state.refused = null;
    await step(file());
    state.refused = { kind: 'videos', status: 403, reason: 'quotaExceeded' };
    expect(await findVideo(ORG, file(), null, NOW + HOUR)).toEqual({ ok: false, key: 'pub.err.limit' });
  });
});

describe('a list another request is reading', () => {
  const held = { reading_until: new Date(NOW + 10_000).toISOString() };

  it('answers busy from the top, even with videos kept: the newest upload may be missing', async () => {
    const list = uploads(2);
    state.db.tables.source_channels = [sourceRow(held)];
    state.db.tables.channel_videos = [keptRow(list[0]!)];
    expect(await step(file({ sizeBytes: list[0]!.size }))).toEqual({ state: 'more', cursor: { channel: 0, after: null, studio: [], length: false }, busy: true });
    expect(calls()).toEqual([]);
  });

  it('answers busy deeper down only when nothing is kept past the cursor', async () => {
    const list = uploads(2);
    const cursor: FindCursor = { channel: 0, after: `${list[0]!.publishedAt}|${list[0]!.id}`, studio: [], length: false };
    state.db.tables.source_channels = [sourceRow({ ...held, first_page_at: new Date(NOW).toISOString(), next_page_token: 'P1' })];
    state.db.tables.channel_videos = [keptRow(list[0]!)];
    expect(await step(file(), cursor)).toEqual({ state: 'more', cursor, busy: true });

    state.db.tables.channel_videos.push(keptRow(list[1]!));
    const judged = await step(file(), cursor);
    expect(judged).toMatchObject({ state: 'more', cursor: { after: `${list[1]!.publishedAt}|${list[1]!.id}` } });
    expect(judged).not.toHaveProperty('busy');
  });

  it.each([
    ['never read', { first_page_at: null }],
    ['read a moment ago', { first_page_at: new Date(NOW).toISOString() }],
  ])('walks 120 kept videos whose reading position was reset (top %s) to the end without answering busy', async (_name, top) => {
    state.channels = { [ACCOUNT_A]: uploads(120) };
    state.db.tables.source_channels = [sourceRow(top)];
    state.db.tables.channel_videos = state.channels[ACCOUNT_A]!.map((video) => keptRow(video));
    const answers = await search(file({ durationMs: 60_000 }));
    expect(answers.at(-1)).toEqual({ state: 'refused', why: 'none' });
    expect(answers.length).toBeGreaterThan(2);
    for (const answer of answers) expect(answer).not.toHaveProperty('busy');
  });

  it('asks again from the same cursor, not busy, when a page it read brought nothing past it', async () => {
    const list = uploads(150);
    const last = list[149]!;
    const cursor: FindCursor = { channel: 0, after: `${last.publishedAt}|${last.id}`, studio: [], length: true };
    state.channels = { [ACCOUNT_A]: list };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), next_page_token: 'P1' })];
    state.db.tables.channel_videos = list.map((video) => keptRow(video));
    expect(await step(file(), cursor)).toEqual({ state: 'more', cursor });
    expect(await step(file(), cursor)).toEqual({ state: 'refused', why: 'length' });
    expect(calls()).toEqual(['playlistItems', 'playlistItems']);
  });
});

describe('what a search leaves behind', () => {
  it('scopes every query and every sign-in to the organisation, and leaves another’s rows alone', async () => {
    const theirs = { ...keptRow(uploads(1)[0]!), org_id: OTHER_ORG, source_id: 'theirs' };
    state.db.tables.publishing_accounts = [account(ACCOUNT_A), account(FOREIGN_ACCOUNT, { org_id: OTHER_ORG })];
    state.db.tables.channel_videos = [{ ...theirs }];
    await search(file());
    await step(file(), null, NOW + HOUR);

    expect(state.db.queries.length).toBeGreaterThan(0);
    for (const query of state.db.queries) {
      if (query.op === 'insert' || query.op === 'upsert') {
        for (const row of [query.values].flat()) expect(row).toMatchObject({ org_id: ORG });
      } else {
        expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
      }
    }
    expect(state.reached.every((orgId) => orgId === ORG)).toBe(true);
    expect(state.calls.every((call) => call.account === ACCOUNT_A)).toBe(true);
    expect(state.db.tables.channel_videos?.[0]).toEqual(theirs);
  });

  it('writes no file size and no file length to the database', async () => {
    state.channels = { [ACCOUNT_A]: uploads(60) };
    await search(file());
    await search(file({ sizeBytes: 700_000_055 }));
    expect(state.db.tables.channel_videos).toHaveLength(60);
    const written = state.db.queries.filter((query) => query.op !== 'select').map((query) => query.values);
    const kept = JSON.stringify([state.db.tables, written]);
    expect(kept).not.toMatch(/7000000\d\d|1200123|123456/);
    expect(kept).not.toMatch(/size|duration|fileDetails/i);
  });
});

describe('the walk of the channels for an archive', () => {
  /** Every answer of a walk, from the first call to the one that has no cursor. */
  async function walked(): Promise<WalkAnswer[]> {
    const answers: WalkAnswer[] = [];
    let cursor: WalkCursor | null = null;
    do {
      const answer = await walkVideos(ORG, cursor, NOW);
      if (!('videos' in answer)) throw new Error(`refused: ${answer.key}`);
      answers.push(answer);
      cursor = answer.cursor;
    } while (cursor && answers.length < 10);
    return answers;
  }

  it('hands out every video of every channel once, with what its file measures and the run it has', async () => {
    const first = uploads(60, 'a');
    const second = uploads(1, 'b');
    state.channels = { [ACCOUNT_A]: first, [ACCOUNT_B]: second };
    state.db.tables.publishing_accounts = [account(ACCOUNT_A), account(ACCOUNT_B)];
    state.db.tables.source_channels = [sourceRow()];
    state.db.tables.channel_videos = [keptRow(first[0]!, { run_id: 'run-made' })];

    const videos = (await walked()).flatMap((answer) => answer.videos);

    expect(videos.map((video) => video.videoId).sort()).toEqual([...first, ...second].map((video) => video.id).sort());
    expect(videos.find((video) => video.videoId === first[0]!.id)).toMatchObject({
      accountId: ACCOUNT_A,
      title: first[0]!.title,
      sizeBytes: first[0]!.size,
      durationMs: first[0]!.ms,
      runId: 'run-made',
    });
    expect(videos.find((video) => video.videoId === second[0]!.id)).toMatchObject({ accountId: ACCOUNT_B, runId: null });
    // 61 videos on two channels: each page and each video is asked for once
    expect(calls().filter((kind) => kind === 'playlistItems')).toHaveLength(3);
  });

  it('answers busy, and never that the channel is read, while another request reads its newest page', async () => {
    state.db.tables.source_channels = [sourceRow({ reading_until: new Date(NOW + 10_000).toISOString() })];

    expect(await walkVideos(ORG, null, NOW)).toEqual({ videos: [], cursor: { channel: 0, after: null }, busy: true });
  });

  it('names a video kept before it was renamed by the title it has now', async () => {
    const list = uploads(1);
    state.channels = { [ACCOUNT_A]: list };
    state.db.tables.source_channels = [sourceRow({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    state.db.tables.channel_videos = [keptRow(list[0]!, { title: 'An older title' })];

    expect((await walked()).flatMap((answer) => answer.videos)).toMatchObject([{ title: list[0]!.title }]);
  });

  it('says a channel is needed when none is connected', async () => {
    state.db.tables.publishing_accounts = [];

    expect(await walkVideos(ORG, null, NOW)).toMatchObject({ key: 'clips.err.connectChannel' });
  });
});
