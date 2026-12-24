import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { standInGoogle } from '@/lib/google-portability/stand-in';
import { MESSAGES } from '@/lib/messages';
import { platformFail, platformOk } from '@/lib/publishing/platform-error';
import { farStorage } from '@/test/far-storage';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';
import { videoBytes, zipOf } from '@/test/zip-builder';

/**
 * A video picked from the channel, from its waiting job to its run, at the conductor's own door: the export asked of
 * Google's stand-in, its archive read from a stand-in of Google's storage, and the start the engine is sent. What is
 * stood in for beside those is the engine, YouTube's answer about the video and the database.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const GRANT = '44444444-4444-4444-8444-444444444444';
const VIDEO_ROW = '55555555-5555-4555-8555-555555555555';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const CONN = '77777777-7777-4777-8777-777777777777';
const SOURCE = '88888888-8888-4888-8888-888888888888';
const ACCOUNT = '99999999-9999-4999-8999-999999999999';
const JOB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHANNEL = `UC${'a'.repeat(22)}`;
const VIDEO = 'dQw4w9WgXcQ';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-12-24T12:00:00.000Z');
const ADDRESS = 'https://storage.googleapis.com/export/1.zip?X-Goog-Signature=one';
const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };
/** What a start is named by (`start-key.ts`, ADR-202). */
const START_KEY = /^start-[0-9a-f]{32}$/;

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, start: vi.fn(), video: vi.fn(), door: vi.fn(), live: vi.fn() }));
let google = standInGoogle();

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/s, '$1'),
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askToStart: state.start,
}));
vi.mock('@/lib/publishing/run-door', () => ({ openConnectionDoor: state.door, filesRunOf: vi.fn() }));
vi.mock('@/lib/youtube/owned-video', () => ({ readOwnedVideo: state.video }));
vi.mock('@/lib/live/publish', () => ({ publishLive: state.live }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));

const { advanceJob } = await import('./conductor');
const { openPass } = await import('@/lib/engine-model/pass');

const iso = (ms: number): string => new Date(ms).toISOString();
const clips = (overrides: Row = {}): Row => ({
  v: 1,
  format: 'clips',
  clips: { v: 1, count: 4, quality: 'fhd', hooks: false, destinations: [], youtubePrivacy: 'public', pinterestBoards: {}, locale: 'en', publish: { mode: 'drafts' }, ...overrides },
});
const waiting = (overrides: Row = {}): Row => ({
  id: JOB,
  org_id: ORG,
  trigger: 'manual',
  automation_id: null,
  video_row_id: VIDEO_ROW,
  install_id: INSTALL,
  settings: clips(),
  step: 'start',
  run_id: null,
  burn_run_id: null,
  attempts: 0,
  next_at: iso(START),
  claimed_until: null,
  last_error: null,
  updated_at: 'v',
  ...overrides,
});
const owned = (overrides: Row = {}) => ({
  videoId: VIDEO,
  channelId: CHANNEL,
  channelTitle: 'The shop',
  title: 'Opening day',
  live: 'none',
  privacy: 'public',
  publishedAt: '2026-12-01T09:00:00.000Z',
  file: { name: 'opening.mp4', sizeBytes: 5000, durationMs: 1_800_000 },
  contentDurationMs: 1_800_000,
  ...overrides,
});

const theJob = (id = JOB): Row => state.db.tables.automation_jobs?.find((row) => row.id === id) ?? {};
const googleAsked = (): string[] => google.calls.map(({ url }) => new URL(url).pathname);
const runs = (): Row[] => state.db.tables.workflow_runs ?? [];

/** The minute that finds the job due, `ms` being the hour. */
const minute = (ms: number, id = JOB) => {
  vi.setSystemTime(ms);
  return advanceJob(ORG, id, ms);
};

let storage = farStorage({});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', 'client');
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'made-up');
  vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
  google = standInGoogle();
  storage = farStorage({ [ADDRESS]: zipOf([{ name: 'videos/Another.mp4', bytes: videoBytes(4000) }, { name: 'videos/Opening day.mp4', bytes: videoBytes(5000) }]) });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (new URL(url).hostname === 'storage.googleapis.com' ? storage.fetch(url, init) : google.fetch(url, init)));

  state.db = fakeDatabase();
  let made = 0;
  state.db.beforeWrite = (query) => {
    if (query.op === 'insert' && query.table === 'portability_exports') {
      const id = `eeeeeeee-eeee-4eee-8eee-${String((made += 1)).padStart(12, '0')}`;
      Object.assign(query.values as Row, { id, job_id: null, job_at: null, checked_at: null, created_at: iso(Date.now()), updated_at: 'v' });
    }
  };
  Object.assign(state.db.tables, {
    automation_jobs: [waiting()],
    workflow_installs: [{ id: INSTALL, org_id: ORG, connection_id: CONN }],
    workflow_runs: [],
    portability_exports: [],
    publishing_accounts: [
      { id: ACCOUNT, org_id: ORG, platform: 'youtube', external_id: CHANNEL, name: 'The shop', status: 'connected', token_ciphertext: 'sealed(youtube)', token_expires_at: iso(START + 90 * 24 * HOUR), refresh_ciphertext: 'sealed(r)' },
    ],
    source_channels: [{ id: SOURCE, org_id: ORG, account_id: ACCOUNT, channel_id: CHANNEL }],
    channel_videos: [{ id: VIDEO_ROW, org_id: ORG, source_id: SOURCE, video_id: VIDEO, title: 'Opening day', published_at: '2026-12-01T09:00:00.000Z', eligibility: 'eligible', state: 'listed', run_id: null }],
    portability_grants: [
      { id: GRANT, org_id: ORG, channel_id: CHANNEL, token_ciphertext: 'sealed(access-0)', token_expires_at: iso(START + 90 * 24 * HOUR), refresh_ciphertext: 'sealed(refresh-0)', grant_ends_at: iso(START + 90 * 24 * HOUR) },
    ],
  });
  for (const fn of [state.start, state.video, state.door, state.live]) fn.mockReset();
  state.door.mockResolvedValue(DOOR);
  state.start.mockResolvedValue({ ok: true, value: { runId: '42' } });
  state.video.mockResolvedValue(platformOk(owned()));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The export asked for at START and finished by Google. */
async function exported(): Promise<void> {
  await minute(START);
  google.settle('job-1', 'COMPLETE', [ADDRESS]);
}

describe('a video picked from the channel', () => {
  it('waits while Google prepares it, then starts one run from Google’s file, with nothing for the person to do', async () => {
    expect(await minute(START)).toBe('start');
    expect(theJob()).toMatchObject({ step: 'start', next_at: iso(START + 5 * MINUTE), attempts: 0, last_error: null, run_id: null });
    expect(state.start).not.toHaveBeenCalled();

    google.settle('job-1', 'COMPLETE', [ADDRESS]);
    expect(await minute(START + HOUR)).toBe('make');
    expect(state.start).toHaveBeenCalledTimes(1);
    const [door, key, videoId, choices, handoff] = state.start.mock.calls[0] ?? [];
    expect([door, videoId, choices]).toEqual([DOOR, VIDEO, { format: 'clips', quality: 'fhd', count: 4 }]);
    expect(key).toMatch(START_KEY);
    expect(handoff).toMatchObject({ fromGoogle: true, owner: { videoId: VIDEO, fileSizeBytes: 5000 }, model: { url: 'https://dashboard.example.com/api/engine-model' } });
    expect(openPass(handoff.model.pass, START + HOUR)?.file).toMatchObject({ export: state.db.tables.portability_exports?.[0]?.id, at: 0, size: 5000, method: 'stored' });
    expect(runs()).toHaveLength(1);
    expect(runs()[0]).toMatchObject({ org_id: ORG, engine_run_id: '42', request: { videoId: VIDEO, title: 'Opening day', fromGoogle: true, owner: { fileSizeBytes: 5000 } } });
    // from here it is a run like any other: its job no longer goes with the channel's list
    expect(theJob()).toMatchObject({ step: 'make', run_id: runs()[0]?.id, video_row_id: null });
    expect(state.db.tables.channel_videos?.[0]?.run_id).toBe(runs()[0]?.id);
  });

  it('carries the length its clips were asked for, and a stories run its style', async () => {
    Object.assign(theJob(), { settings: clips({ seconds: 120 }) });
    await exported();
    await minute(START + HOUR);
    expect(state.start.mock.calls[0]?.[3]).toEqual({ format: 'clips', quality: 'fhd', count: 4, seconds: 120 });

    state.db.tables.automation_jobs = [
      waiting({ settings: { v: 1, format: 'stories', stories: { v: 1, style: 'passage', count: 6, quality: 'max', hooks: true, destinations: [], stories: { facebook: { aiLabel: false }, instagram: { aiLabel: false } }, publish: { mode: 'drafts' } } } }),
    ];
    await minute(START + 2 * HOUR);
    expect(state.start.mock.calls[1]?.[3]).toEqual({ format: 'stories', style: 'passage', quality: 'max', count: 6 });
  });

  it('shares one export with a second video of the same day', async () => {
    // one runs at a time per grant: 0049's own index (`test/sql/portability-exports.test.ts`)
    state.db.unique = { portability_exports: ['grant_id'] };
    const second = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    state.db.tables.automation_jobs?.push(waiting({ id: second }));
    await Promise.all([minute(START), minute(START, second)]);
    google.settle('job-1', 'COMPLETE', [ADDRESS]);
    await minute(START + HOUR);
    await minute(START + HOUR, second);
    expect(googleAsked().filter((path) => path.endsWith(':initiate'))).toHaveLength(1);
    expect(state.start).toHaveBeenCalledTimes(2);
  });

  it('waits for the next allowed export when it came out after the last one was asked for', async () => {
    await exported();
    Object.assign(state.db.tables.channel_videos?.[0] ?? {}, { published_at: iso(START + MINUTE) });
    expect(await minute(START + HOUR)).toBe('start');
    expect(theJob()).toMatchObject({ next_at: iso(START + 24 * HOUR) });
    expect(state.start).not.toHaveBeenCalled();
  });

  it('is asked about at YouTube again before its run, and refused as a start is: its owner, and that it is public', async () => {
    await exported();
    state.video.mockResolvedValue(platformOk(owned({ channelId: `UC${'b'.repeat(22)}` })));
    await minute(START + HOUR);
    expect(theJob()).toMatchObject({ step: 'failed', last_error: 'clips.err.notOnChannel' });

    state.db.tables.automation_jobs = [waiting()];
    state.video.mockResolvedValue(platformOk(owned({ privacy: 'unlisted' })));
    await minute(START + HOUR);
    expect(theJob()).toMatchObject({ step: 'failed', last_error: 'google.why.not-public' });
    expect(state.start).not.toHaveBeenCalled();
    expect(state.video).toHaveBeenCalledWith('youtube', VIDEO);
  });

  it.each([
    ['the grant is gone', 'google.why.grant-ended', () => (state.db.tables.portability_grants = [])],
    ['the grant is another workspace’s', 'google.why.grant-ended', () => Object.assign(state.db.tables.portability_grants?.[0] ?? {}, { org_id: OTHER_ORG })],
    ['the way is shut for the workspace', 'google.why.closed', () => vi.stubEnv('DOOR_TRIALS', `automatic:${OTHER_ORG}`)],
    ['the account cannot use it', 'google.why.account', () => google.answerNext(403, { error: { code: 403, message: 'No.', status: 'PERMISSION_DENIED' } })],
    ['the choices cannot be read', 'auto.why.settings', () => Object.assign(theJob(), { settings: { v: 9 } })],
  ])('stops with a sentence when %s', async (_why, word, arrange) => {
    arrange();
    expect(await minute(START)).toBe('failed');
    expect(theJob()).toMatchObject({ step: 'failed', last_error: word });
    for (const locale of ['en', 'ar'] as const) expect(MESSAGES[locale][word as keyof (typeof MESSAGES)['en']]).toBeTruthy();
    expect(state.start).not.toHaveBeenCalled();
  });

  it('starts nothing when the video is not in what Google handed over', async () => {
    await exported();
    state.video.mockResolvedValue(platformOk(owned({ title: 'Renamed', file: { name: '', sizeBytes: 77, durationMs: 1000 } })));
    await minute(START + HOUR);
    expect(theJob()).toMatchObject({ step: 'failed', last_error: 'google.why.not-in-export' });
    expect(state.start).not.toHaveBeenCalled();
  });

  it('stops at once, with no second try, when the engine refuses the start for good', async () => {
    await exported();
    state.start.mockResolvedValue({ ok: false, error: { kind: 'unauthorized', detail: 'x' } });
    await minute(START + HOUR);
    expect(theJob()).toMatchObject({ step: 'failed', last_error: 'auto.why.engine' });
  });

  it.each([
    ['Google does not answer', () => google.answerNext(503, {}), 'google.why.no-answer'],
    ['YouTube does not answer', () => state.video.mockResolvedValue(platformFail({ kind: 'unreachable', detail: 'x' })), 'google.why.no-answer'],
    ['the archive does not answer', () => storage.answers(ADDRESS, () => new Response(null, { status: 503 })), 'google.why.no-answer'],
    ['the engine does not answer', () => state.start.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'x' } }), 'auto.why.engine'],
  ])('is tried again after ten minutes and an hour when %s, and then stops', async (_why, arrange, word) => {
    const said = serverLog();
    await exported();
    let now = START + HOUR;
    for (const [attempts, wait] of [[1, 10 * MINUTE], [2, HOUR]] as const) {
      arrange();
      await minute(now);
      expect(theJob()).toMatchObject({ step: 'start', attempts, next_at: iso(now + wait), last_error: word });
      now += wait;
    }
    arrange();
    await minute(now);
    expect(theJob()).toMatchObject({ step: 'failed', last_error: word });
    expect(said()).not.toMatch(/Signature|access-|refresh-/);
  });

  it('asks again under the same key when a start’s answer was lost, so the engine begins one run (ADR-202)', async () => {
    await exported();
    state.start.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'x' } });
    await minute(START + HOUR);
    expect(theJob()).toMatchObject({ step: 'start', attempts: 1 });
    await minute(START + HOUR + 10 * MINUTE);
    const keys = state.start.mock.calls.map((call) => call[1]);
    expect(keys).toEqual([expect.stringMatching(START_KEY), keys[0]]);
    expect(runs()).toHaveLength(1);
  });

  it('forgets the tries that failed once an answer comes', async () => {
    Object.assign(theJob(), { attempts: 2, last_error: 'google.why.no-answer' });
    await minute(START);
    expect(theJob()).toMatchObject({ step: 'start', attempts: 0, last_error: null });
  });

  it('keeps no token and no address in the clear in any row, and none in what the engine is sent', async () => {
    await exported();
    await minute(START + HOUR);
    const rows = JSON.stringify({ jobs: state.db.tables.automation_jobs, runs: runs() });
    expect(rows).not.toMatch(/Signature|access-0|refresh-0/);
    expect(JSON.stringify(state.start.mock.calls)).not.toMatch(/Signature|access-0|refresh-0/);
    expect(state.db.tables.portability_exports?.[0]?.addresses_ciphertext).toMatch(/^sealed\(/);
  });

  it('names its organisation in every query', async () => {
    await exported();
    await minute(START + HOUR);
    for (const query of state.db.queries.filter((q) => q.op !== 'insert')) expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  });
});
