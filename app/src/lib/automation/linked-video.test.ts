import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

import { fail } from '@/lib/action-result';
import type { ErrorReader, PlatformCall } from '@/lib/publishing/platform-http';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * Whose video a pasted link names, at its seam: the fake Supabase plays the accounts and the kept lists, and a faked
 * `platformCall` plays the Data API, counting every call, since each is a unit of quota. Its answers go through the
 * real parser. Nothing but `videos.list` may be asked, and never for the file.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_A = '33333333-3333-4333-8333-333333333333';
const ACCOUNT_B = '88888888-8888-4888-8888-888888888888';
const FOREIGN_ACCOUNT = '00000000-0000-4000-8000-000000000001';
const VIDEO = 'dQw4w9WgXcQ';
const ROW = 'c0000000-0000-4000-8000-000000000001';
const FOREIGN_ROW = 'c0000000-0000-4000-8000-000000000002';
const SOURCE = '44444444-4444-4444-8444-444444444444';
const UPLOADS = `UU${'3'.repeat(22)}`;

const channelIdOf = (accountId: string): string => `UC${accountId.slice(0, 1).repeat(22)}`;

type Seen = { channel: string; title: string; duration: string; privacy: string; upload: string; live: string };

const state: {
  db: FakeDatabase;
  /** what YouTube shows of the video to each account; an account left out is shown nothing */
  shown: Record<string, Partial<Seen>>;
  /** the accounts YouTube refuses, with the status and reason it gives */
  refused: Record<string, { status: number; reason: string }>;
  /** the accounts whose sign-in cannot be used */
  unreachable: string[];
  calls: { url: URL; method: string; account: string }[];
  told: { site: string; line: string; level: unknown }[];
} = { db: fakeDatabase(), shown: {}, refused: {}, unreachable: [], calls: [], told: [] };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (site: string, line: string, level: unknown) => {
    state.told.push({ site, line, level });
  },
}));
vi.mock('@/lib/publishing/accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/publishing/accounts')>()),
  reachAccount: async (orgId: string, accountId: string) =>
    orgId !== ORG || state.unreachable.includes(accountId)
      ? fail('pub.err.expired')
      : { id: accountId, platform: 'youtube', externalId: channelIdOf(accountId), name: 'Channel', handle: null, token: `token-${accountId}`, parentId: null },
}));
vi.mock('@/lib/publishing/platform-http', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/publishing/platform-http')>();
  return {
    ...real,
    platformCall: <T,>(call: PlatformCall, schema: z.ZodType<T>, readError: ErrorReader) => real.platformAnswer(youtube(call), schema, readError),
  };
});

const { readLinkedVideo } = await import('./linked-video');

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function youtube(call: PlatformCall): Response {
  const url = new URL(call.url);
  const account = (call.headers?.authorization ?? '').replace('Bearer token-', '');
  state.calls.push({ url, method: call.method, account });
  const refused = state.refused[account];
  // the channel's list names nothing new: what is kept of it is in the database
  if (!url.pathname.endsWith('/videos')) return json({ items: [] });
  if (refused) return json({ error: { code: refused.status, message: refused.reason, errors: [{ reason: refused.reason }] } }, refused.status);
  const seen = state.shown[account];
  if (!seen) return json({ items: [] });
  return json({
    items: [
      {
        id: VIDEO,
        snippet: { title: seen.title ?? 'Opening day', publishedAt: '2026-12-01T10:00:00Z', liveBroadcastContent: seen.live ?? 'none', channelId: seen.channel ?? channelIdOf(ACCOUNT_A) },
        contentDetails: { duration: seen.duration ?? 'PT20M' },
        status: { uploadStatus: seen.upload ?? 'processed', privacyStatus: seen.privacy ?? 'public' },
      },
    ],
  });
}

const account = (id: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  platform: 'youtube',
  external_id: channelIdOf(id),
  name: 'Channel',
  handle: null,
  parent_id: null,
  status: 'connected',
  last_error: null,
  connected_at: '2026-12-01T00:00:00.000Z',
  picture_url: null,
  ...overrides,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [account(ACCOUNT_B), account(ACCOUNT_A), account(FOREIGN_ACCOUNT, { org_id: OTHER_ORG })];
  state.db.tables.channel_videos = [
    { id: FOREIGN_ROW, org_id: OTHER_ORG, video_id: VIDEO, title: 'Someone else’s copy' },
    { id: ROW, org_id: ORG, video_id: VIDEO, title: 'Opening day' },
  ];
  state.shown = { [ACCOUNT_A]: {}, [ACCOUNT_B]: {} };
  state.refused = {};
  state.unreachable = [];
  state.calls = [];
  state.told = [];
});

const read = (fromGoogle = false) => readLinkedVideo(ORG, VIDEO, fromGoogle);

describe('a link to a video of a connected channel', () => {
  it('is that video, with its length and the picture the organisation’s own list keeps', async () => {
    expect(await read()).toEqual({
      state: 'yours',
      video: { videoId: VIDEO, accountId: ACCOUNT_A, title: 'Opening day', picture: `/api/channel-videos/${ROW}/picture`, seconds: 1200 },
    });
  });

  it('has no picture when no list of the organisation keeps it, whoever else does', async () => {
    state.db.tables.channel_videos = state.db.tables.channel_videos!.filter((row) => row.id !== ROW);
    expect(await read()).toMatchObject({ state: 'yours', video: { picture: null } });
  });

  it('is the video of the channel that made it, whichever account asked', async () => {
    state.shown = { [ACCOUNT_A]: { channel: channelIdOf(ACCOUNT_B) } };
    expect(await read()).toMatchObject({ state: 'yours', video: { accountId: ACCOUNT_B } });
  });

  it('reads the accounts and the lists of its own organisation alone', async () => {
    await read();
    for (const query of queriesBy(state.db, 'admin')) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });
});

describe('what a link costs', () => {
  it('is one ask of YouTube, by a GET of the facts, never of the file', async () => {
    await read();
    expect(state.calls).toHaveLength(1);
    const { url, method } = state.calls[0]!;
    expect([method, url.origin + url.pathname]).toEqual(['GET', 'https://www.googleapis.com/youtube/v3/videos']);
    expect(url.searchParams.get('part')).toBe('snippet,contentDetails,status');
    expect(url.searchParams.get('id')).toBe(VIDEO);
  });

  it('asks the next channel only when the first was shown nothing', async () => {
    state.shown = { [ACCOUNT_B]: { channel: channelIdOf(ACCOUNT_B), privacy: 'private' } };
    expect(await read()).toEqual({ state: 'refused', why: 'not-public' });
    expect(state.calls.map((call) => call.account)).toEqual([ACCOUNT_A, ACCOUNT_B]);
  });

  it('never asks as another organisation’s account', async () => {
    state.shown = {};
    await read();
    expect(state.calls.map((call) => call.account)).toEqual([ACCOUNT_A, ACCOUNT_B]);
  });
});

describe('a link that is refused', () => {
  it('says it is not theirs when another channel made it, whatever else is wrong with it', async () => {
    state.shown = { [ACCOUNT_A]: { channel: channelIdOf(FOREIGN_ACCOUNT), privacy: 'unlisted', duration: 'P0D' } };
    expect(await read()).toEqual({ state: 'refused', why: 'not-yours' });
    expect(state.calls).toHaveLength(1);
  });

  it('leaves nothing behind when it is not theirs: no row, no line in a log, and no word of it in the answer', async () => {
    const logged = (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    state.shown = { [ACCOUNT_A]: { channel: channelIdOf(FOREIGN_ACCOUNT), title: 'A stranger’s video' } };
    expect(await read()).toEqual({ state: 'refused', why: 'not-yours' });
    expect(state.db.queries.map((query) => query.op)).toEqual(['select']);
    expect(state.told).toEqual([]);
    for (const line of logged) {
      expect(line).not.toHaveBeenCalled();
      line.mockRestore();
    }
  });

  it('says it was not found when no channel was shown it', async () => {
    state.shown = {};
    expect(await read()).toEqual({ state: 'refused', why: 'not-found' });
  });

  it.each([
    ['is private', { privacy: 'private' }, 'not-public'],
    ['is unlisted', { privacy: 'unlisted' }, 'not-public'],
    ['is live', { live: 'live', duration: 'P0D' }, 'live'],
    ['is announced and not begun', { live: 'upcoming', duration: 'P0D' }, 'live'],
    ['is still being processed', { upload: 'uploaded', duration: 'P0D' }, 'not-ready'],
    ['was taken down', { upload: 'rejected' }, 'gone'],
    ['has no length', { duration: 'P0D' }, 'no-length'],
    ['is under five minutes', { duration: 'PT4M59S' }, 'short'],
  ] as const)('says why when the video %s', async (_name, seen, why) => {
    state.shown = { [ACCOUNT_A]: seen };
    expect(await read()).toEqual({ state: 'refused', why });
  });

  it('is not called theirs when YouTube names no channel', async () => {
    state.shown = { [ACCOUNT_A]: { channel: '' } };
    expect(await read()).toEqual({ state: 'refused', why: 'not-yours' });
  });
});

describe('a link nobody could judge', () => {
  it('asks for a channel to be connected when there is none', async () => {
    state.db.tables.publishing_accounts = [account(ACCOUNT_A, { platform: 'facebook' }), account(FOREIGN_ACCOUNT, { org_id: OTHER_ORG })];
    expect(await read()).toEqual(fail('clips.err.connectChannel'));
    expect(state.calls).toEqual([]);
  });

  it('tells the platform’s refusal in our words, and its own to the server', async () => {
    state.db.tables.publishing_accounts = [account(ACCOUNT_A)];
    state.refused = { [ACCOUNT_A]: { status: 403, reason: 'quotaExceeded' } };
    expect(await read()).toEqual(fail('pub.err.limit'));
    expect(state.told).toEqual([expect.objectContaining({ site: 'youtube.link', line: expect.stringContaining('quotaExceeded') })]);
    expect(state.told[0]?.line).not.toContain(VIDEO);
  });

  it('goes on to a channel that can ask when the first one’s sign-in has ended', async () => {
    state.unreachable = [ACCOUNT_A];
    expect(await read()).toMatchObject({ state: 'yours', video: { accountId: ACCOUNT_A } });
    expect(state.calls.map((call) => call.account)).toEqual([ACCOUNT_B]);
  });

  it('does not say a video was not found while a channel that may hold it could not be asked', async () => {
    state.unreachable = [ACCOUNT_A];
    state.shown = {};
    expect(await read()).toEqual(fail('pub.err.expired'));
  });

  it('asks for the sign-in again when the video is on a channel whose own has ended, and never calls it someone else’s', async () => {
    state.db.tables.publishing_accounts = [account(ACCOUNT_A, { status: 'error' }), account(ACCOUNT_B)];
    state.shown = { [ACCOUNT_B]: { channel: channelIdOf(ACCOUNT_A) } };
    expect(await read()).toEqual(fail('pub.err.expired'));
  });
});

describe('a link where Google may hand the file over (ADR-253)', () => {
  beforeEach(() => vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`));
  afterEach(() => vi.unstubAllEnvs());

  /** The list of account A's channel, looked at just now and read to its end. */
  const list = (overrides: Row = {}): Row => ({
    id: SOURCE,
    org_id: ORG,
    account_id: ACCOUNT_A,
    channel_id: channelIdOf(ACCOUNT_A),
    uploads_playlist: UPLOADS,
    next_page_token: null,
    list_complete: true,
    first_page_at: new Date().toISOString(),
    reading_until: null,
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  });

  it('answers with the row its video stands in on its own channel’s list, by which the file is asked for', async () => {
    state.db.tables.source_channels = [list()];
    state.db.tables.channel_videos = [
      { id: FOREIGN_ROW, org_id: OTHER_ORG, source_id: SOURCE, video_id: VIDEO },
      { id: ROW, org_id: ORG, source_id: SOURCE, video_id: VIDEO },
    ];
    expect(await read(true)).toEqual({
      state: 'yours',
      video: { videoId: VIDEO, accountId: ACCOUNT_A, title: 'Opening day', picture: `/api/channel-videos/${ROW}/picture`, seconds: 1200, rowId: ROW },
    });
    expect(state.calls).toHaveLength(1);
  });

  it('is named without one when its list has none to give, and the file is then added by hand', async () => {
    state.db.tables.source_channels = [list()];
    state.db.tables.channel_videos = [];
    const answer = await read(true);
    expect(answer).toEqual({ state: 'yours', video: { videoId: VIDEO, accountId: ACCOUNT_A, title: 'Opening day', picture: null, seconds: 1200 } });
    expect(answer).not.toHaveProperty('video.rowId');
  });

  it('reads no list for a video that is not theirs, or that cannot be made', async () => {
    state.db.tables.source_channels = [list()];
    state.shown = { [ACCOUNT_A]: { channel: channelIdOf(FOREIGN_ACCOUNT) } };
    expect(await read(true)).toEqual({ state: 'refused', why: 'not-yours' });
    state.shown = { [ACCOUNT_A]: { privacy: 'private' } };
    expect(await read(true)).toEqual({ state: 'refused', why: 'not-public' });
    expect(state.db.queries.map(({ table, op }) => `${op} ${table}`)).toEqual(['select publishing_accounts', 'select publishing_accounts']);
  });

  it('is only for a person the page offers that way: anyone else’s video waits for its file, and no list is read', async () => {
    state.db.tables.source_channels = [];
    const answer = await read(false);
    expect(answer).toMatchObject({ state: 'yours', video: { picture: `/api/channel-videos/${ROW}/picture` } });
    expect(answer).not.toHaveProperty('video.rowId');
    expect(state.db.queries.map(({ table, op }) => `${op} ${table}`)).toEqual(['select publishing_accounts', 'select channel_videos']);
    expect(state.calls).toHaveLength(1);
  });

  it('is only for the workspace that is named: any other reads what is kept, and asks YouTube for no list', async () => {
    vi.stubEnv('DOOR_TRIALS', `automatic:${OTHER_ORG}`);
    state.db.tables.source_channels = [];
    const answer = await read(true);
    expect(answer).toMatchObject({ state: 'yours', video: { picture: `/api/channel-videos/${ROW}/picture` } });
    expect(answer).not.toHaveProperty('video.rowId');
    expect(state.db.queries.map(({ table, op }) => `${op} ${table}`)).toEqual(['select publishing_accounts', 'select channel_videos']);
    expect(state.calls).toHaveLength(1);
  });
});
