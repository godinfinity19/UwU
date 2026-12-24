import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const SOURCE = '44444444-4444-4444-8444-444444444444';
const RUN = '55555555-5555-4555-8555-555555555555';
const CHANNEL = 'UC' + 'a'.repeat(22);
const UPLOADS = 'UU' + 'a'.repeat(22);
const NOW = Date.parse('2026-11-28T12:00:00.000Z');

const state: { db: FakeDatabase; reach: (orgId: string, accountId: string) => unknown } = {
  db: fakeDatabase(),
  reach: () => ({ id: ACCOUNT, platform: 'youtube', externalId: CHANNEL, name: 'Channel', handle: null, token: 'ya29.token', parentId: null }),
};

const told: unknown[][] = [];
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/publishing/accounts', () => ({ reachAccount: async (orgId: string, accountId: string) => state.reach(orgId, accountId) }));

const { chooseSource, listSource, markWorked, recheckEveryMs, recheckPending, READ_HOLD_MS, FIRST_PAGE_EVERY_MS } = await import('./sources');

/**
 * A source channel's list at its seam (ISSUES PRD-31, ADR-139 amendment #3): a channel is chosen once per account
 * and only with the channel its sign-in belongs to; its videos are kept in the database, so a refresh asks YouTube
 * nothing; YouTube is asked for a page never loaded, and for the first page at most every six hours; one page is
 * asked for once even when two people scroll at once; a video's facts are asked once; and "already worked on" is
 * the same table, filled from the runs kept before. `fetch` is a fake that answers like the Data API.
 */

type Call = { url: string };

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const item = (videoId: string, publishedAt: string, title = videoId) => ({ contentDetails: { videoId, videoPublishedAt: publishedAt }, snippet: { title } });
const facts = (videoId: string, publishedAt: string, duration = 'PT20M', privacy = 'public') => ({
  id: videoId,
  snippet: { title: videoId, publishedAt, liveBroadcastContent: 'none' },
  contentDetails: { duration },
  status: { uploadStatus: 'processed', privacyStatus: privacy },
});

/** A fake Data API: the uploads list in pages, and the facts of whatever ids are asked for. */
function youtube(pages: Record<string, { items: unknown[]; next?: string }>, allFacts: Record<string, unknown>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push({ url: String(url) });
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith('/channels')) return json({ items: [{ id: CHANNEL, contentDetails: { relatedPlaylists: { uploads: UPLOADS } } }] });
    if (parsed.pathname.endsWith('/playlistItems')) {
      const page = pages[parsed.searchParams.get('pageToken') ?? 'first'];
      return page ? json({ items: page.items, ...(page.next ? { nextPageToken: page.next } : {}) }) : json({ error: { code: 400, message: 'Invalid page token', errors: [{ reason: 'invalidPageToken' }] } }, 400);
    }
    if (parsed.pathname.endsWith('/videos')) {
      const ids = (parsed.searchParams.get('id') ?? '').split(',');
      return json({ items: ids.map((id) => allFacts[id]).filter(Boolean) });
    }
    throw new Error(`unexpected call ${url}`);
  });
  return calls;
}

const playlistCalls = (calls: Call[]) => calls.filter((c) => c.url.includes('/playlistItems'));
const factCalls = (calls: Call[]) => calls.filter((c) => c.url.includes('/videos?'));

const source = (overrides: Row = {}): Row => ({
  id: SOURCE,
  org_id: ORG,
  account_id: ACCOUNT,
  channel_id: CHANNEL,
  uploads_playlist: UPLOADS,
  next_page_token: null,
  list_complete: false,
  first_page_at: null,
  reading_until: null,
  updated_at: '2026-11-28T11:00:00.000Z',
  ...overrides,
});

const kept = (videoId: string, publishedAt: string, overrides: Row = {}): Row => ({
  id: crypto.randomUUID(),
  org_id: ORG,
  source_id: SOURCE,
  video_id: videoId,
  title: videoId,
  published_at: publishedAt,
  list_key: `${publishedAt}|${videoId}`,
  seconds: 1200,
  eligibility: 'eligible',
  state: 'listed',
  run_id: null,
  worked_at: null,
  ...overrides,
});

beforeEach(() => {
  told.length = 0;
  state.db = fakeDatabase();
  state.db.unique = { source_channels: ['org_id', 'account_id'], channel_videos: ['source_id', 'video_id'] };
  state.reach = () => ({ id: ACCOUNT, platform: 'youtube', externalId: CHANNEL, name: 'Channel', handle: null, token: 'ya29.token', parentId: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chooseSource', () => {
  it('keeps the account’s channel and its uploads list once, and answers the same source when chosen again', async () => {
    youtube({}, {});
    const first = await chooseSource(ORG, ACCOUNT);
    const again = await chooseSource(ORG, ACCOUNT);
    expect(first).toEqual({ sourceId: expect.any(String) });
    expect(again).toEqual(first);
    expect(state.db.tables.source_channels).toEqual([expect.objectContaining({ org_id: ORG, account_id: ACCOUNT, channel_id: CHANNEL, uploads_playlist: UPLOADS })]);
  });

  it('refuses an account that is not a YouTube channel, before YouTube is asked anything', async () => {
    const calls = youtube({}, {});
    state.reach = () => ({ id: ACCOUNT, platform: 'facebook', externalId: '123', name: 'Page', handle: null, token: 't', parentId: null });
    expect(await chooseSource(ORG, ACCOUNT)).toMatchObject({ ok: false, key: 'auto.err.notYouTube' });
    expect(calls).toHaveLength(0);
  });

  it('refuses when the sign-in now belongs to another channel than the account was connected with', async () => {
    youtube({}, {});
    state.reach = () => ({ id: ACCOUNT, platform: 'youtube', externalId: 'UC' + 'b'.repeat(22), name: 'Other', handle: null, token: 't', parentId: null });
    expect(await chooseSource(ORG, ACCOUNT)).toMatchObject({ ok: false, key: 'auto.err.otherChannel' });
    expect(state.db.tables.source_channels ?? []).toHaveLength(0);
  });

  it('answers the account’s own refusal when it cannot be reached (signed out, removed)', async () => {
    youtube({}, {});
    state.reach = () => ({ ok: false, key: 'pub.err.expired' });
    expect(await chooseSource(ORG, ACCOUNT)).toMatchObject({ ok: false, key: 'pub.err.expired' });
  });
});

describe('listSource', () => {
  it('reads the first page once, keeps each video with whether it is worked on, and lists them newest first', async () => {
    const calls = youtube(
      { first: { items: [item('v2aaaaaaaaa', '2026-11-27T10:00:00Z'), item('v1aaaaaaaaa', '2026-11-26T10:00:00Z')], next: 'PAGE2' } },
      { v2aaaaaaaaa: facts('v2aaaaaaaaa', '2026-11-27T10:00:00Z'), v1aaaaaaaaa: facts('v1aaaaaaaaa', '2026-11-26T10:00:00Z', 'PT3M') },
    );
    state.db.tables.source_channels = [source()];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(list).toMatchObject({
      more: true,
      videos: [
        { videoId: 'v2aaaaaaaaa', eligibility: 'eligible', publishedAt: '2026-11-27T10:00:00.000Z' },
        { videoId: 'v1aaaaaaaaa', eligibility: 'short', seconds: 180 },
      ],
    });
    expect(playlistCalls(calls)).toHaveLength(1);
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ next_page_token: 'PAGE2', first_page_at: new Date(NOW).toISOString(), reading_until: null });
    expect(state.db.tables.channel_videos?.map((row) => row.list_key)).toEqual(expect.arrayContaining(['2026-11-27T10:00:00.000Z|v2aaaaaaaaa']));
  });

  it('asks YouTube nothing on a refresh within six hours: what was loaded is read from the database', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW - FIRST_PAGE_EVERY_MS + 60_000).toISOString(), next_page_token: 'PAGE2' })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(calls).toHaveLength(0);
    expect(list).toMatchObject({ videos: [{ videoId: 'v1aaaaaaaaa' }], more: true });
  });

  it('asks for the first page again after six hours, and the facts of its new videos only', async () => {
    const calls = youtube(
      { first: { items: [item('v3aaaaaaaaa', '2026-11-28T09:00:00Z'), item('v1aaaaaaaaa', '2026-11-26T10:00:00Z')], next: 'PAGE2' } },
      { v3aaaaaaaaa: facts('v3aaaaaaaaa', '2026-11-28T09:00:00Z'), v1aaaaaaaaa: facts('v1aaaaaaaaa', '2026-11-26T10:00:00Z') },
    );
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW - FIRST_PAGE_EVERY_MS - 1).toISOString(), next_page_token: 'PAGE7' })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(factCalls(calls).map((c) => new URL(c.url).searchParams.get('id'))).toEqual(['v3aaaaaaaaa']);
    expect(list).toMatchObject({ videos: [{ videoId: 'v3aaaaaaaaa' }, { videoId: 'v1aaaaaaaaa' }] });
    // where reading stopped deeper in the list is never moved back by the first page
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ next_page_token: 'PAGE7' });
  });

  it('reads the next page from where reading stopped when a page past the cursor is not kept, and marks the end', async () => {
    const calls = youtube(
      { PAGE2: { items: [item('v0aaaaaaaaa', '2026-11-25T10:00:00Z')] } },
      { v0aaaaaaaaa: facts('v0aaaaaaaaa', '2026-11-25T10:00:00Z') },
    );
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW).toISOString(), next_page_token: 'PAGE2' })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, '2026-11-26T10:00:00.000Z|v1aaaaaaaaa', NOW);
    expect(new URL(playlistCalls(calls)[0]!.url).searchParams.get('pageToken')).toBe('PAGE2');
    expect(list).toMatchObject({ videos: [{ videoId: 'v0aaaaaaaaa' }], more: false });
    expect(state.db.tables.source_channels?.[0]).toMatchObject({ next_page_token: null, list_complete: true });
  });

  it('asks nothing past the end of a list already read whole', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW).toISOString(), list_complete: true })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, '2026-11-26T10:00:00.000Z|v1aaaaaaaaa', NOW);
    expect(calls).toHaveLength(0);
    expect(list).toMatchObject({ videos: [], more: false });
  });

  it('asks YouTube nothing while another request holds the reading, and lists what is kept', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source({ reading_until: new Date(NOW + READ_HOLD_MS - 1000).toISOString() })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(calls).toHaveLength(0);
    expect(list).toMatchObject({ videos: [{ videoId: 'v1aaaaaaaaa' }], busy: true });
  });

  it('says nothing of a held reading when YouTube was not to be asked', async () => {
    youtube({}, {});
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW).toISOString(), reading_until: new Date(NOW + READ_HOLD_MS).toISOString() })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    expect(await listSource(ORG, SOURCE, null, NOW)).not.toHaveProperty('busy');
  });

  it('asks YouTube nothing when another request took the reading between the read and the claim', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source()];
    state.db.beforeWrite = (query) => {
      if (query.table === 'source_channels' && query.op === 'update' && state.db.tables.source_channels?.[0]) {
        state.db.tables.source_channels[0].updated_at = '2026-11-28T11:59:59.000Z';
        state.db.beforeWrite = undefined;
      }
    };
    expect(await listSource(ORG, SOURCE, null, NOW)).toMatchObject({ busy: true });
    expect(calls).toHaveLength(0);
  });

  it('hands what each newly kept video’s file measures to the map it is given, and keeps it in no row', async () => {
    const measured = (videoId: string, publishedAt: string, fileSize: string) => ({ ...facts(videoId, publishedAt), fileDetails: { fileSize, durationMs: '1200400' } });
    const calls = youtube(
      {
        first: { items: [item('v2aaaaaaaaa', '2026-11-27T10:00:00Z'), item('v1aaaaaaaaa', '2026-11-26T10:00:00Z')], next: 'PAGE2' },
        PAGE2: { items: [item('v0aaaaaaaaa', '2026-11-25T10:00:00Z')] },
      },
      { v2aaaaaaaaa: measured('v2aaaaaaaaa', '2026-11-27T10:00:00Z', '734003200'), v0aaaaaaaaa: measured('v0aaaaaaaaa', '2026-11-25T10:00:00Z', '555000111') },
    );
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const files = new Map<string, { sizeBytes: number | null; durationMs: number | null }>();

    const top = await listSource(ORG, SOURCE, null, NOW, { files });
    expect(top).not.toHaveProperty('busy');
    expect([...files]).toEqual([['v2aaaaaaaaa', { sizeBytes: 734003200, durationMs: 1200400 }]]);
    await listSource(ORG, SOURCE, '2026-11-26T10:00:00.000Z|v1aaaaaaaaa', NOW, { files });

    expect(files.get('v0aaaaaaaaa')).toEqual({ sizeBytes: 555000111, durationMs: 1200400 });
    expect(factCalls(calls).map((c) => new URL(c.url).searchParams.get('part'))).toEqual(Array(2).fill('snippet,contentDetails,status,fileDetails'));
    expect(JSON.stringify(state.db.tables)).not.toMatch(/734003200|555000111|1200400/);
  });

  it('asks nothing about files when it is given no map', async () => {
    const calls = youtube({ first: { items: [item('v2aaaaaaaaa', '2026-11-27T10:00:00Z')] } }, { v2aaaaaaaaa: facts('v2aaaaaaaaa', '2026-11-27T10:00:00Z') });
    state.db.tables.source_channels = [source()];
    await listSource(ORG, SOURCE, null, NOW);
    expect(factCalls(calls).map((c) => new URL(c.url).searchParams.get('part'))).toEqual(['snippet,contentDetails,status']);
  });

  it('marks a new video worked on when a run of it was kept before the list existed', async () => {
    youtube({ first: { items: [item('v2aaaaaaaaa', '2026-11-27T10:00:00Z')] } }, { v2aaaaaaaaa: facts('v2aaaaaaaaa', '2026-11-27T10:00:00Z') });
    state.db.tables.source_channels = [source()];
    state.db.tables.workflow_runs = [
      // another organisation worked on the same public video earlier: its run is never this one's
      { id: crypto.randomUUID(), org_id: OTHER_ORG, started_at: '2026-11-27T11:00:00.000Z', request: { v: 1, videoId: 'v2aaaaaaaaa' } },
      { id: RUN, org_id: ORG, started_at: '2026-11-27T12:00:00.000Z', request: { v: 1, videoId: 'v2aaaaaaaaa' } },
    ];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(list).toMatchObject({ videos: [{ videoId: 'v2aaaaaaaaa', runId: RUN }] });
  });

  it('keeps a video YouTube no longer describes as gone, never as one to work on', async () => {
    youtube({ first: { items: [item('v2aaaaaaaaa', '2026-11-27T10:00:00Z')] } }, {});
    state.db.tables.source_channels = [source()];
    const list = await listSource(ORG, SOURCE, null, NOW);
    expect(list).toMatchObject({ videos: [{ videoId: 'v2aaaaaaaaa', eligibility: 'gone' }] });
  });

  it('walks again from the first page when YouTube no longer takes the page where reading stopped', async () => {
    const calls = youtube(
      {
        first: { items: [item('v1aaaaaaaaa', '2026-11-26T10:00:00Z')], next: 'FRESH2' },
        FRESH2: { items: [item('v0aaaaaaaaa', '2026-11-25T10:00:00Z')] },
      },
      { v0aaaaaaaaa: facts('v0aaaaaaaaa', '2026-11-25T10:00:00Z') },
    );
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW).toISOString(), next_page_token: 'STALE' })];
    state.db.tables.channel_videos = [kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z')];
    const list = await listSource(ORG, SOURCE, '2026-11-26T10:00:00.000Z|v1aaaaaaaaa', NOW);
    expect(playlistCalls(calls).map((c) => new URL(c.url).searchParams.get('pageToken'))).toEqual(['STALE', null, 'FRESH2']);
    expect(list).toMatchObject({ videos: [{ videoId: 'v0aaaaaaaaa' }], more: false });
  });

  it('tells what YouTube refused by its kind, and gives the reading back', async () => {
    vi.stubGlobal('fetch', async () => json({ error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, 403));
    state.db.tables.source_channels = [source()];
    expect(await listSource(ORG, SOURCE, null, NOW)).toEqual({ ok: false, key: 'pub.err.limit' });
    expect(told).toEqual([['automation.source', expect.stringContaining('reading the newest uploads'), 'warning', { kind: 'limit' }]]);
    expect(state.db.tables.source_channels[0]).toMatchObject({ reading_until: null });
  });

  it('finds no source of another organisation', async () => {
    youtube({}, {});
    state.db.tables.source_channels = [source({ org_id: OTHER_ORG })];
    expect(await listSource(ORG, SOURCE, null, NOW)).toMatchObject({ ok: false, key: 'err.notFound' });
  });

  it('refuses a cursor that is not one of its keys, before anything is read', async () => {
    youtube({}, {});
    state.db.tables.source_channels = [source()];
    expect(await listSource(ORG, SOURCE, 'x,y', NOW)).toMatchObject({ ok: false, key: 'err.invalid' });
  });
});

describe('markWorked', () => {
  it('writes the run on this organisation’s rows of the video that no run claimed yet', async () => {
    state.db.tables.channel_videos = [
      kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z'),
      kept('v1aaaaaaaaa', '2026-11-26T10:00:00.000Z', { org_id: OTHER_ORG }),
      kept('v2aaaaaaaaa', '2026-11-27T10:00:00.000Z', { run_id: 'earlier-run' }),
    ];
    await markWorked(ORG, 'v1aaaaaaaaa', RUN, new Date(NOW).toISOString());
    await markWorked(ORG, 'v2aaaaaaaaa', RUN, new Date(NOW).toISOString());
    const [own, other, claimed] = state.db.tables.channel_videos;
    expect(own).toMatchObject({ run_id: RUN, worked_at: new Date(NOW).toISOString() });
    expect(other).toMatchObject({ run_id: null });
    expect(claimed).toMatchObject({ run_id: 'earlier-run' });
  });
});

describe('recheckEveryMs', () => {
  it('asks again every quarter of an hour in a video’s first day, hourly in its first week, then twice a day', () => {
    const MINUTE = 60_000;
    const DAY = 24 * 60 * MINUTE;
    expect(recheckEveryMs(NOW - 2 * 60 * MINUTE, NOW)).toBe(15 * MINUTE);
    expect(recheckEveryMs(NOW - 3 * DAY, NOW)).toBe(60 * MINUTE);
    expect(recheckEveryMs(NOW - 40 * DAY, NOW)).toBe(12 * 60 * MINUTE);
  });
});

describe('recheckPending', () => {
  const HOUR_AGO = new Date(NOW - 3600_000).toISOString();
  const draft = (videoId: string, overrides: Row = {}): Row =>
    kept(videoId, HOUR_AGO, { eligibility: 'not-public', privacy: 'private', upload_status: 'processed', facts_at: new Date(NOW - 30 * 60_000).toISOString(), ...overrides });

  it('asks YouTube again about a draft whose facts are due, and lists it to be worked on once it is public', async () => {
    const madePublicAt = '2026-11-28T11:55:00.000Z';
    const calls = youtube({}, { d1aaaaaaaaa: facts('d1aaaaaaaaa', madePublicAt) });
    state.db.tables.source_channels = [source({ first_page_at: new Date(NOW).toISOString() })];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa')];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(1);
    expect(factCalls(calls)).toHaveLength(1);
    expect(state.db.tables.channel_videos?.[0]).toMatchObject({
      eligibility: 'eligible',
      privacy: 'public',
      published_at: madePublicAt,
      list_key: `${madePublicAt}|d1aaaaaaaaa`,
      facts_at: new Date(NOW).toISOString(),
    });
  });

  it('asks nothing while the facts it holds are still fresh', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa', { facts_at: new Date(NOW - 5 * 60_000).toISOString() }), kept('e1aaaaaaaaa', HOUR_AGO)];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('asks nothing about a draft that left the list or one already worked on', async () => {
    const calls = youtube({}, {});
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa', { state: 'removed' }), draft('d2aaaaaaaaa', { run_id: 'run' })];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('keeps a draft private while YouTube still says so, with the time it asked', async () => {
    youtube({}, { d1aaaaaaaaa: facts('d1aaaaaaaaa', HOUR_AGO, 'PT20M', 'private') });
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa')];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(0);
    expect(state.db.tables.channel_videos?.[0]).toMatchObject({ eligibility: 'not-public', facts_at: new Date(NOW).toISOString() });
  });

  it('keeps as gone a draft YouTube no longer describes, its title as old as the last read that brought it', async () => {
    const lastRead = new Date(NOW - 20 * 24 * 3600_000).toISOString();
    youtube({}, {});
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa', { facts_at: lastRead })];
    await recheckPending(ORG, SOURCE, NOW);
    expect(state.db.tables.channel_videos?.[0]).toMatchObject({ eligibility: 'gone', title: 'd1aaaaaaaaa', facts_at: lastRead });
  });

  it('never asks about or changes another organisation’s videos', async () => {
    const calls = youtube({}, { d2aaaaaaaaa: facts('d2aaaaaaaaa', HOUR_AGO) });
    state.db.tables.source_channels = [source()];
    state.db.tables.channel_videos = [draft('d2aaaaaaaaa', { org_id: OTHER_ORG })];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(0);
    expect(calls).toHaveLength(0);
    expect(state.db.tables.channel_videos?.[0]).toMatchObject({ eligibility: 'not-public' });
  });

  it('asks nothing while another request is reading the same list', async () => {
    const calls = youtube({}, { d1aaaaaaaaa: facts('d1aaaaaaaaa', HOUR_AGO) });
    state.db.tables.source_channels = [source({ reading_until: new Date(NOW + READ_HOLD_MS).toISOString() })];
    state.db.tables.channel_videos = [draft('d1aaaaaaaaa')];
    expect(await recheckPending(ORG, SOURCE, NOW)).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
