import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-28T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const ago = (days: number, from = NOW): string => new Date(from - days * DAY).toISOString();
const channelId = (n: number): string => `UC${String(n).padStart(22, 'a')}`;
const accountId = (n: number): string => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sourceId = (n: number): string => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const videoId = (n: number, of = 1): string => `v${of}${String(n).padStart(9, '0')}`;

type Reached = { id: string; platform: 'youtube'; externalId: string; name: string; handle: null; token: string; parentId: null } | { ok: false; key: string };

const state: { db: FakeDatabase; dead: boolean; reach: (orgId: string, id: string) => Reached; told: string[] } = {
  db: fakeDatabase(),
  dead: false,
  reach: () => ({ ok: false, key: 'err.notFound' }),
  told: [],
};

vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    if (state.dead) throw new Error('no database here');
    return fakeClient(state.db, 'admin');
  },
}));
vi.mock('@/lib/live/publish', () => ({ publishLive: async (orgId: string, topic: string) => void state.told.push(`${orgId} ${topic}`) }));
vi.mock('@/lib/publishing/accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/publishing/accounts')>()),
  reachAccount: async (orgId: string, id: string) => state.reach(orgId, id),
}));

const { DELETE_AFTER_MS, keepFactsFresh, REREAD_AFTER_MS, SOURCES_PER_MINUTE } = await import('./kept-facts');
const { COPY_LIFE_MS, POLICY_DELETE_WITHIN_MS } = await import('@/lib/publishing/freshness');
const { listSource } = await import('./sources');

/**
 * What YouTube told us, never kept past 30 days (Developer Policies III.E.4), at the minute's seam: a video's facts
 * are asked again from their 20th day, source by source, and one YouTube no longer returns leaves the list without
 * restarting its reading; whatever could not be asked about by its 24th day is deleted and its list read again when
 * next opened; a run forgets the title, the channel and the owner record it was started with, and a draft still in our
 * plain words, which carry that title, is set aside. A channel that is busy, signed out or failing never holds up
 * another, and nothing here ever throws. `fetch` is a fake that answers like the Data API, by the token it is sent.
 */

const source = (n: number, overrides: Row = {}): Row => ({
  id: sourceId(n),
  org_id: ORG,
  account_id: accountId(n),
  channel_id: channelId(n),
  uploads_playlist: `UU${channelId(n).slice(2)}`,
  next_page_token: 'PAGE7',
  list_complete: false,
  first_page_at: new Date(NOW - 60_000).toISOString(),
  reading_until: null,
  updated_at: new Date(NOW - 60 * 60_000 + n).toISOString(),
  ...overrides,
});
/** Where reading a source's list stopped. */
const positionOf = (row: Row | undefined): Row => ({ next_page_token: row?.next_page_token, list_complete: row?.list_complete, first_page_at: row?.first_page_at });

const video = (n: number, daysOld: number | null, overrides: Row = {}, of = 1): Row => ({
  id: `c0000000-0000-4000-8${String(of).padStart(3, '0')}-${String(n).padStart(12, '0')}`,
  org_id: ORG,
  source_id: sourceId(of),
  video_id: videoId(n, of),
  title: `Old title ${n}`,
  published_at: '2026-11-01T10:00:00.000Z',
  list_key: `2026-11-01T10:00:00.000Z|${videoId(n, of)}`,
  seconds: 1200,
  privacy: 'public',
  eligibility: 'eligible',
  state: 'listed',
  run_id: null,
  facts_at: daysOld === null ? null : ago(daysOld),
  created_at: ago(daysOld ?? 1),
  ...overrides,
});

const OWNER = { videoId: videoId(1), channelId: channelId(1), fileName: '', fileSizeBytes: 5000, durationMs: 1_200_000, durationSource: 'fileDetails', publishedAt: '2026-11-01T10:00:00.000Z', privacyStatus: 'public' };
const REQUEST = { v: 1, source: 'youtube', videoId: videoId(1), title: 'A talk', channel: 'Corner Shop', quality: 'max', count: 3, destinations: [], owner: OWNER, file: { name: 'talk.mp4', sizeBytes: 5000 } };
const FORGOTTEN = { v: 1, source: 'youtube', videoId: videoId(1), title: null, channel: null, quality: 'max', count: 3, destinations: [], file: { name: 'talk.mp4', sizeBytes: 5000 } };
const run = (id: string, daysOld: number, overrides: Row = {}): Row => ({ id, org_id: ORG, started_at: ago(daysOld), status: 'succeeded', request: { ...REQUEST }, ...overrides });
const draft = (id: string, daysOld: number, overrides: Row = {}): Row => ({ id, org_id: ORG, run_id: 'run-1', clip: 1, request: { youtube: { title: 'A talk' } }, written: false, status: 'ready', sent_at: null, created_at: ago(daysOld), ...overrides });

type Answer = 'all' | 'broken' | readonly string[];

/** A fake Data API: what `videos.list` returns of the ids asked, by the channel's token; the ids each call asked for. */
function youtube(answers: Record<string, Answer> = {}): Array<{ token: string; ids: string[] }> {
  const calls: Array<{ token: string; ids: string[] }> = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const parsed = new URL(String(url));
    if (!parsed.pathname.endsWith('/videos')) throw new Error(`unexpected call ${url}`);
    const token = String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '');
    const ids = (parsed.searchParams.get('id') ?? '').split(',');
    calls.push({ token, ids });
    const answer = answers[token] ?? 'all';
    if (answer === 'broken') return new Response(JSON.stringify({ error: { code: 500, message: 'backend', errors: [{ reason: 'backendError' }] } }), { status: 500 });
    const items = ids
      .filter((id) => answer === 'all' || answer.includes(id))
      .map((id) => ({
        id,
        snippet: { title: `New title of ${id}`, publishedAt: '2026-11-01T10:00:00Z', liveBroadcastContent: 'none' },
        contentDetails: { duration: 'PT21M' },
        status: { uploadStatus: 'processed', privacyStatus: 'unlisted' },
      }));
    return new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

const videos = (): Row[] => state.db.tables.channel_videos ?? [];
const sources = (): Row[] => state.db.tables.source_channels ?? [];
const runs = (): Row[] => state.db.tables.workflow_runs ?? [];
const drafts = (): Row[] => state.db.tables.clip_drafts ?? [];

beforeEach(() => {
  state.db = fakeDatabase();
  state.dead = false;
  state.told = [];
  state.reach = (orgId, id) => {
    const row = sources().find((kept) => kept.org_id === orgId && kept.account_id === id);
    return row ? { id, platform: 'youtube', externalId: row.channel_id as string, name: 'Channel', handle: null, token: `token-${id}`, parentId: null } : { ok: false, key: 'err.notFound' };
  };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a video’s facts, asked again', () => {
  it('asks YouTube again about a video at 21 days, keeps what it is now, and leaves the reading free and where it was', async () => {
    const calls = youtube();
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, 21), video(2, 19)];
    const before = positionOf(sources()[0]);

    expect(await keepFactsFresh({ now: NOW })).toEqual({ reread: 1, gone: 0, aged: 0, runs: 0, drafts: 0 });

    expect(calls).toEqual([{ token: `token-${accountId(1)}`, ids: [videoId(1)] }]);
    expect(videos()[0]).toMatchObject({ title: `New title of ${videoId(1)}`, seconds: 1260, privacy: 'unlisted', eligibility: 'not-public', facts_at: new Date(NOW).toISOString() });
    expect(videos()[1]).toMatchObject({ title: 'Old title 2', facts_at: ago(19) });
    expect(positionOf(sources()[0])).toEqual(before);
    expect(sources()[0]).toMatchObject({ reading_until: null });
  });

  it('deletes a video YouTube no longer returns, and the channel’s reading goes on from where it stopped', async () => {
    const calls = youtube({ [`token-${accountId(1)}`]: [videoId(2)] });
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, 21), video(2, 21), video(3, 2)];
    const before = positionOf(sources()[0]);

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 1, gone: 1, aged: 0 });

    expect(videos().map((row) => row.video_id)).toEqual([videoId(2), videoId(3)]);
    expect(positionOf(sources()[0])).toEqual(before);
    // opened again, the list is answered from what is kept: nothing of it is read again
    calls.length = 0;
    expect(await listSource(ORG, sourceId(1), null, NOW)).toMatchObject({ videos: [{ videoId: videoId(3) }, { videoId: videoId(2) }] });
    expect(calls).toEqual([]);
  });

  it('reads fifty of a channel with two hundred due, the oldest first, and a second channel in the same minute', async () => {
    const calls = youtube();
    state.db.tables.source_channels = [source(1), source(2, { org_id: OTHER_ORG })];
    state.db.tables.channel_videos = [
      ...Array.from({ length: 200 }, (_, i) => video(i + 1, 20.5 + (i % 100) / 100)),
      video(1, 21, { org_id: OTHER_ORG }, 2),
    ];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 51 });

    expect(calls.map((call) => call.ids.length)).toEqual([50, 1]);
    expect(calls[0]?.ids).toContain(videoId(100));
    expect(calls[0]?.ids).not.toContain(videoId(1));
    expect(videos().find((row) => row.org_id === OTHER_ORG)).toMatchObject({ facts_at: new Date(NOW).toISOString() });
  });

  it.each<[string, () => void]>([
    ['another request holds its reading', () => Object.assign(sources()[0] ?? {}, { reading_until: new Date(NOW + 20_000).toISOString() })],
    ['its sign-in ended', () => signInFails({ ok: false, key: 'pub.err.expired' })],
    ['its sign-in now names another channel', () => signInFails({ id: accountId(1), platform: 'youtube', externalId: channelId(9), name: 'Other', handle: null, token: 'x', parentId: null })],
    ['reaching it throws', () => signInThrows()],
    ['YouTube fails to answer for it', () => youtube({ [`token-${accountId(1)}`]: 'broken' })],
  ])('goes on to the next channel when %s', async (_why, break1) => {
    youtube();
    state.db.tables.source_channels = [source(1), source(2)];
    state.db.tables.channel_videos = [video(1, 21), video(1, 21, {}, 2)];
    break1();

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 1, gone: 0, aged: 0 });

    // the first is as it was, due again next minute; the second was read
    expect(videos()[0]).toMatchObject({ title: 'Old title 1', facts_at: ago(21) });
    expect(videos()[1]).toMatchObject({ facts_at: new Date(NOW).toISOString() });
    expect(positionOf(sources()[0])).toEqual(positionOf(source(1)));
  });

  it('asks nothing when another delivery of the minute took the reading first', async () => {
    const calls = youtube();
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, 21)];
    state.db.beforeWrite = (query) => {
      if (query.table !== 'source_channels') return;
      Object.assign(sources()[0] ?? {}, { updated_at: new Date(NOW).toISOString() });
      state.db.beforeWrite = undefined;
    };

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 0, gone: 0 });
    expect(calls).toEqual([]);
    expect(videos()).toHaveLength(1);
  });

  it(`reads ${SOURCES_PER_MINUTE} channels a minute, the longest untouched first, and one with nothing due takes no turn`, async () => {
    const calls = youtube();
    const idle = source(9, { updated_at: ago(20) });
    state.db.tables.source_channels = [source(5), source(4), source(3), source(2), idle];
    state.db.tables.channel_videos = [2, 3, 4, 5].map((n) => video(1, 21, {}, n));

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: SOURCES_PER_MINUTE });
    expect(calls.map((call) => call.token)).toEqual([2, 3, 4].map((n) => `token-${accountId(n)}`));
  });

  it('stops asking once the minute’s time is spent, says so, and still deletes what is past its age', async () => {
    const calls = youtube();
    state.db.tables.source_channels = [source(1), source(2)];
    state.db.tables.channel_videos = [video(1, 21), video(1, 24.5, {}, 2)];
    let tick = 0;
    const clock = (): number => (tick += 6000);

    expect(await keepFactsFresh({ now: NOW, budgetMs: 10_000, clock })).toMatchObject({ reread: 1, aged: 1 });

    expect(calls).toHaveLength(1);
    expect(vi.mocked(console.warn).mock.calls.map((call) => String(call[0])).join('\n')).toContain('time');
  });

  it('keeps a video it could not write as it was, so the next minute asks again, and deletes nothing it was told of', async () => {
    youtube();
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, 21)];
    state.db.failures['channel_videos:update'] = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 0, gone: 0 });
    expect(videos()[0]).toMatchObject({ facts_at: ago(21) });
    expect(sources()[0]).toMatchObject({ reading_until: null });
  });
});

function signInFails(answer: Reached): void {
  const reach = state.reach;
  state.reach = (orgId, id) => (id === accountId(1) ? answer : reach(orgId, id));
}

function signInThrows(): void {
  const reach = state.reach;
  state.reach = (orgId, id) => {
    if (id === accountId(1)) throw new Error('a token that cannot be opened');
    return reach(orgId, id);
  };
}

describe('a video’s facts, past their age', () => {
  it('deletes them at 24 days while the channel is always busy, and has only that channel’s list read again', async () => {
    const calls = youtube();
    state.db.tables.source_channels = [source(1, { reading_until: '2999-01-01T00:00:00.000Z', list_complete: true, next_page_token: null }), source(2)];
    state.db.tables.channel_videos = [video(1, 24.01), video(2, 23), video(1, 3, {}, 2)];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ reread: 0, gone: 0, aged: 1 });

    expect(calls).toEqual([]);
    expect(videos().map((row) => row.id)).toEqual([video(2, 23).id, video(1, 3, {}, 2).id]);
    expect(positionOf(sources()[0])).toEqual({ first_page_at: null, next_page_token: null, list_complete: false });
    expect(positionOf(sources()[1])).toEqual(positionOf(source(2)));
  });

  it('has the list read again before anything of it is deleted, so a minute cut in the middle leaves no hole in it', async () => {
    youtube();
    state.db.tables.source_channels = [source(1, { list_complete: true, reading_until: '2999-01-01T00:00:00.000Z' })];
    state.db.tables.channel_videos = [video(1, 30)];
    state.db.failures['channel_videos:delete'] = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ aged: 0 });
    expect(positionOf(sources()[0])).toEqual({ first_page_at: null, next_page_token: null, list_complete: false });

    // the next minute finds the row still there
    state.db.failures = {};
    expect(await keepFactsFresh({ now: NOW + 60_000 })).toMatchObject({ aged: 1 });
    expect(videos()).toEqual([]);
  });

  it('deletes a video whose facts were never asked 24 days after it was listed, and no younger one', async () => {
    youtube();
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, null, { created_at: ago(24.5) }), video(2, null, { created_at: ago(23) })];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ aged: 1 });
    expect(videos().map((row) => row.video_id)).toEqual([videoId(2)]);
  });

  it('deletes each organisation’s within its own, a hundred ids at a time', async () => {
    youtube();
    state.db.tables.source_channels = [source(1, { reading_until: '2999-01-01T00:00:00.000Z' }), source(2, { org_id: OTHER_ORG, reading_until: '2999-01-01T00:00:00.000Z' })];
    state.db.tables.channel_videos = [...Array.from({ length: 150 }, (_, i) => video(i + 1, 30)), video(1, 30, { org_id: OTHER_ORG }, 2)];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ aged: 151 });

    const deletes = state.db.queries.filter((query) => query.table === 'channel_videos' && query.op === 'delete');
    expect(deletes.map((query) => [query.filters.find(([column]) => column === 'org_id')?.[2], (query.filters.find(([column]) => column === 'id')?.[2] as string[]).length])).toEqual([
      [ORG, 100],
      [ORG, 50],
      [OTHER_ORG, 1],
    ]);
  });
});

describe('what a run was told of its video', () => {
  it('loses the title, the channel and the owner record at 24 days, keeps the video’s id, the file and the choices, and tells the open pages', async () => {
    state.db.tables.workflow_runs = [run('run-1', 24.1), run('run-2', 23), run('run-3', 24.1, { org_id: OTHER_ORG })];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ runs: 2 });

    expect(runs()[0]?.request).toEqual(FORGOTTEN);
    expect(runs()[1]?.request).toEqual(REQUEST);
    expect(runs()[2]?.request).toEqual(FORGOTTEN);
    expect(state.told.sort()).toEqual([`${ORG} runs`, `${OTHER_ORG} runs`]);
    for (const write of state.db.queries.filter((query) => query.op === 'update')) expect(write.filters.map(([column]) => column)).toContain('org_id');
    // forgotten once: the next minute finds nothing to do
    expect(await keepFactsFresh({ now: NOW + 60_000 })).toMatchObject({ runs: 0 });
  });

  it('finds a run that kept only an owner record or only a title, and leaves alone one that kept neither or no request at all', async () => {
    const { owner: _owner, ...titled } = REQUEST;
    state.db.tables.workflow_runs = [
      run('run-1', 31, { request: { ...REQUEST, title: null, channel: null } }),
      run('run-2', 31, { request: titled }),
      run('run-3', 31, { request: FORGOTTEN }),
      run('run-4', 31, { request: null }),
      run('run-5', 31, { request: { v: 1, hooksOf: 'run-1', written: 1, plain: 0 } }),
    ];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ runs: 2 });
    expect(runs().map((row) => row.request)).toEqual([FORGOTTEN, FORGOTTEN, FORGOTTEN, null, { v: 1, hooksOf: 'run-1', written: 1, plain: 0 }]);
  });

  it('never writes over a request that changed after it was read: the next minute forgets it, with what was added', async () => {
    state.db.tables.workflow_runs = [run('run-1', 31)];
    state.db.beforeWrite = (query) => {
      if (query.table !== 'workflow_runs') return;
      Object.assign(runs()[0] ?? {}, { request: { ...REQUEST, fileWhole: true } });
      state.db.beforeWrite = undefined;
    };

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ runs: 0 });
    expect(await keepFactsFresh({ now: NOW + 60_000 })).toMatchObject({ runs: 1 });
    expect(runs()[0]?.request).toEqual({ ...FORGOTTEN, fileWhole: true });
  });
});

describe('a draft in our plain words', () => {
  it('is set aside at 24 days, and one the writer wrote, one sent and a younger one stay', async () => {
    const kept = [draft('d2', 25, { written: true }), draft('d3', 25, { status: 'sent' }), draft('d4', 23)];
    state.db.tables.clip_drafts = [draft('d1', 24.1), ...kept.map((row) => ({ ...row })), draft('d5', 30, { org_id: OTHER_ORG })];

    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ drafts: 2 });

    expect(drafts()[0]).toMatchObject({ status: 'discarded', request: {} });
    expect(drafts().slice(1, 4)).toEqual(kept);
    expect(drafts()[4]).toMatchObject({ status: 'discarded', request: {} });
    expect(state.told.sort()).toEqual([`${ORG} runs`, `${OTHER_ORG} runs`]);
  });

  it('goes with its run’s title when the run is past its age and the draft is not: the title is as old as the run', async () => {
    state.db.tables.workflow_runs = [run('run-1', 24.1)];
    state.db.tables.clip_drafts = [draft('d1', 22), draft('d2', 22, { clip: 2, written: true }), draft('d3', 22, { run_id: 'run-2' })];

    await keepFactsFresh({ now: NOW });

    expect(drafts().map((row) => row.status)).toEqual(['discarded', 'ready', 'ready']);
  });

  it('that could not be set aside keeps its run’s facts for the next minute, which finds both again', async () => {
    state.db.tables.workflow_runs = [run('run-1', 24.1)];
    state.db.tables.clip_drafts = [draft('d1', 22)];
    state.db.failures['clip_drafts:update'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await keepFactsFresh({ now: NOW })).toMatchObject({ runs: 0 });

    state.db.failures = {};
    expect(await keepFactsFresh({ now: NOW + 60_000 })).toMatchObject({ runs: 1 });
    expect(drafts()[0]).toMatchObject({ status: 'discarded' });
  });
});

describe('the thirty days', () => {
  it('leave room for our own copies of the database, and a day more: read again from 20 days, gone from 24', () => {
    expect(REREAD_AFTER_MS).toBe(20 * DAY);
    expect(DELETE_AFTER_MS).toBe(24 * DAY);
    expect(DELETE_AFTER_MS + COPY_LIFE_MS).toBeLessThan(POLICY_DELETE_WITHIN_MS);
  });

  it('count a copy’s life as the server’s own script keeps it', () => {
    const kept = /No copy lives longer than (\d+) days/.exec(readFileSync(path.join(process.cwd(), '../infra/database/stack/copies.py'), 'utf8'));
    expect(Number(kept?.[1]) * DAY).toBe(COPY_LIFE_MS);
  });

  it('are never reached by any fact, hour after hour, on a channel that answers, one always busy and one that always fails', async () => {
    youtube({ [`token-${accountId(3)}`]: 'broken' });
    const start = NOW;
    state.db.tables.source_channels = [source(1), source(2, { reading_until: '2999-01-01T00:00:00.000Z' }), source(3)];
    state.db.tables.channel_videos = [video(1, 0), video(1, 0, {}, 2), video(1, 0, {}, 3), video(2, null, { created_at: ago(0) }, 3)];
    state.db.tables.workflow_runs = [run('run-1', 0)];
    // the words were written two days after the run began
    state.db.tables.clip_drafts = [draft('d1', -2)];

    let oldest = 0;
    for (let hour = 0; hour <= 32 * 24; hour += 1) {
      const now = start + hour * 60 * 60_000;
      await keepFactsFresh({ now });
      for (const row of videos()) oldest = Math.max(oldest, now - Date.parse((row.facts_at ?? row.created_at) as string));
      if (JSON.stringify([runs(), drafts()]).includes('A talk')) oldest = Math.max(oldest, now - start);
    }

    // a copy taken in a fact's last hour here still holds it for its own life
    expect(oldest + COPY_LIFE_MS).toBeLessThan(POLICY_DELETE_WITHIN_MS);
    // the one that answers was read again and is still listed; nothing of the other two is left
    expect(videos().map((row) => row.source_id)).toEqual([sourceId(1)]);
    expect(runs()[0]?.request).toEqual(FORGOTTEN);
  });
});

describe('the minute', () => {
  it('with nothing kept asks nothing, writes nothing and tells nobody', async () => {
    const calls = youtube();
    expect(await keepFactsFresh({ now: NOW })).toEqual({ reread: 0, gone: 0, aged: 0, runs: 0, drafts: 0 });
    expect(calls).toEqual([]);
    expect(state.db.queries.filter((query) => query.op !== 'select')).toEqual([]);
    expect(state.told).toEqual([]);
  });

  it('never throws: with no database at all it answers nothing done, and says so in the log', async () => {
    state.dead = true;
    expect(await keepFactsFresh({ now: NOW })).toEqual({ reread: 0, gone: 0, aged: 0, runs: 0, drafts: 0 });
    expect(console.error).toHaveBeenCalled();
  });

  it('does each part whatever became of the one before it', async () => {
    youtube();
    state.db.tables.source_channels = [source(1)];
    state.db.tables.channel_videos = [video(1, 30)];
    state.db.tables.workflow_runs = [run('run-1', 31)];
    state.db.tables.clip_drafts = [draft('d1', 30, { run_id: 'elsewhere' })];
    state.db.failures['source_channels:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await keepFactsFresh({ now: NOW })).toEqual({ reread: 0, gone: 0, aged: 1, runs: 1, drafts: 1 });
  });
});
