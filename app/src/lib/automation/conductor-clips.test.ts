import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const AUTOMATION = '33333333-3333-4333-8333-333333333333';
const VIDEO_ROW = '44444444-4444-4444-8444-444444444444';
const JOB = '55555555-5555-4555-8555-555555555555';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const CONN = '77777777-7777-4777-8777-777777777777';
const RUN = '12121212-1212-4212-8212-121212121212';
const PAGE = '88888888-8888-4888-8888-888888888888';
const INSTAGRAM = '99999999-9999-4999-8999-999999999999';
const OWNER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const MINUTE = 60_000;
const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };

const state = vi.hoisted(() => ({
  view: vi.fn(),
  start: vi.fn(),
  file: vi.fn(),
  publish: vi.fn(),
  words: vi.fn(),
  live: vi.fn(),
}));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.view,
  askToStart: state.start,
  askForClip: state.file,
}));
vi.mock('@/lib/publishing/run-door', () => ({ openConnectionDoor: async () => DOOR }));
vi.mock('@/lib/publishing/publisher', () => ({ publishTo: state.publish }));
vi.mock('@/lib/publishing/accounts', () => ({
  listAccounts: async () => [
    { id: PAGE, platform: 'facebook', status: 'connected', name: 'Page', handle: null },
    { id: INSTAGRAM, platform: 'instagram', status: 'connected', name: 'Insta', handle: null },
  ],
  reachAccount: async (_org: string, id: string) => ({ id, platform: id === PAGE ? 'facebook' : 'instagram', token: 't' }),
}));
vi.mock('@/lib/live/publish', () => ({ publishLive: state.live }));
vi.mock('./clip-words', () => ({ writeClipsFor: state.words }));
vi.mock('./hooks', () => ({ writeLinesFor: vi.fn() }));

const { advanceJob } = await import('./conductor');

/**
 * The clips branch of the pipeline at the conductor's seam (ADR-143): a pasted link's job and an automation's run the
 * same steps. Its clips' words are written and each clip kept as a draft; a pasted link's job ends at its drafts; an
 * automation on a timeline sends the drafts that may go alone and leaves the rest waiting. The engine, the writer,
 * the publisher and the accounts are fakes; the database is the in-memory Supabase.
 */

const clipsSettings = (overrides: Row = {}): Row => ({
  v: 1,
  count: 2,
  quality: 'fast',
  destinations: [PAGE, INSTAGRAM],
  youtubePrivacy: 'public',
  pinterestBoards: {},
  locale: 'ar',
  publish: { mode: 'drafts' },
  ...overrides,
});

const manualJob = (overrides: Row = {}): Row => ({
  id: JOB,
  org_id: ORG,
  trigger: 'manual',
  automation_id: null,
  video_row_id: null,
  install_id: INSTALL,
  settings: { v: 1, format: 'clips', clips: clipsSettings() },
  step: 'make',
  run_id: RUN,
  burn_run_id: null,
  attempts: 0,
  next_at: new Date(NOW - MINUTE).toISOString(),
  claimed_until: null,
  last_error: null,
  updated_at: '2026-11-29T11:00:00.000Z',
  ...overrides,
});

const view = (overrides: Row = {}) => ({
  ok: true,
  value: {
    status: 'succeeded',
    finishedAt: '2026-11-29T11:58:00.000Z',
    error: null,
    progress: null,
    dropped: [],
    format: 'clips',
    clips: [
      { n: 1, seconds: 60, bytes: 1000, checks: [], preview: true },
      { n: 2, seconds: 80, bytes: 2000, checks: [], preview: true },
    ],
    ...overrides,
  },
});

const written = (text: string) => ({
  words: {
    facebook: { title: `Title ${text}`, text, tags: ['podcast'], alt: null },
    instagram: { title: null, text, tags: ['podcast'], alt: null },
  },
  held: {},
  sensitive: [],
});

const theJob = () => db.current.tables.automation_jobs?.[0] ?? {};
const drafts = () => db.current.tables.clip_drafts ?? [];

beforeEach(() => {
  db.current = fakeDatabase();
  db.current.tables.automation_jobs = [manualJob()];
  db.current.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN }];
  db.current.tables.workflow_runs = [
    { id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '31', status: 'succeeded', request: { v: 1, source: 'youtube', videoId: 'aaaaaaaaaa1', title: 'The whole episode', channel: null, quality: 'fast', count: 2, destinations: [PAGE, INSTAGRAM] } },
  ];
  db.current.tables.clip_drafts = [];
  db.current.tables.automations = [];
  state.view.mockReset().mockResolvedValue(view());
  state.start.mockReset();
  state.file.mockReset().mockResolvedValue({ ok: false, error: { kind: 'unreachable', message: 'no poster' } });
  state.publish.mockReset().mockResolvedValue({ accountId: 'x', status: 'scheduled', key: null });
  state.words.mockReset().mockResolvedValue({ byClip: new Map([[1, written('First')], [2, null]]), written: 1 });
  state.live.mockReset();
});

describe('a pasted link’s clips, through the pipeline', () => {
  it('moves from the run it waits on to writing its words once the run made clips', async () => {
    expect(await advanceJob(ORG, JOB, NOW)).toBe('write');
    expect(theJob()).toMatchObject({ step: 'write', claimed_until: null });
  });

  it('writes each clip’s words and keeps every clip as a draft, then ends: a pasted link waits for its person', async () => {
    db.current.tables.automation_jobs = [manualJob({ step: 'write' })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(drafts()).toHaveLength(2);
    const first = drafts().find((row) => row.clip === 1);
    const second = drafts().find((row) => row.clip === 2);
    expect(first).toMatchObject({ org_id: ORG, run_id: RUN, job_id: JOB, written: true, status: 'ready' });
    expect((first?.request as { facebook: { title: string } }).facebook.title).toBe('Title First');
    // the writer wrote nothing for clip 2: our plain words, the video's own title, and it waits for a person
    expect(second).toMatchObject({ written: false });
    expect((second?.request as { instagram: { caption: string } }).instagram.caption).toBe('The whole episode');
    expect(state.words.mock.calls[0]?.[4]).toEqual(['facebook', 'instagram']);
    expect(state.publish).not.toHaveBeenCalled();
  });

  it('stops a job whose plan this version does not take, and one whose run is gone', async () => {
    db.current.tables.automation_jobs = [manualJob({ settings: { v: 1, format: 'clips', clips: { count: 99 } } })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.settings' });

    db.current.tables.automation_jobs = [manualJob({ run_id: null })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.runGone' });
  });

  it('never takes stories for a clips plan', async () => {
    state.view.mockResolvedValue(view({ format: 'stories' }));
    expect(await advanceJob(ORG, JOB, NOW)).toBe('failed');
    expect(theJob()).toMatchObject({ last_error: 'clips.why.bad-format' });
  });
});

describe('an automation’s clips on a timeline', () => {
  const timeline = { mode: 'timeline', firstAt: '2026-11-29T18:00:00.000Z', gapMinutes: 60 };
  const loopJob = (step: string): Row =>
    manualJob({ trigger: 'loop', automation_id: AUTOMATION, video_row_id: VIDEO_ROW, install_id: null, settings: null, step });

  beforeEach(() => {
    db.current.tables.automation_jobs = [loopJob('write')];
    db.current.tables.automations = [
      { id: AUTOMATION, org_id: ORG, install_id: INSTALL, source_id: 's', format: 'clips', settings: clipsSettings({ publish: timeline }), enabled: true, rights_by: OWNER, created_by: OWNER, last_slot_at: null, updated_at: '2026-11-29T10:00:00.000Z' },
    ];
    db.current.tables.channel_videos = [{ id: VIDEO_ROW, org_id: ORG, video_id: 'aaaaaaaaaa1', title: 'The whole episode', run_id: RUN, eligibility: 'eligible' }];
  });

  it('keeps every clip as a draft, then moves on to the timeline', async () => {
    expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
    expect(drafts()).toHaveLength(2);
  });

  it('sends the drafts that may go alone on the timeline, each marked sent, and leaves the rest waiting for a person', async () => {
    await advanceJob(ORG, JOB, NOW);
    db.current.tables.automation_jobs = [{ ...theJob(), step: 'schedule', next_at: new Date(NOW - MINUTE).toISOString() }];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    // clip 1 to both accounts at the timeline's first time; clip 2 (no writer's words) is not sent
    expect(state.publish).toHaveBeenCalledTimes(2);
    const deliveries = state.publish.mock.calls.map((call) => call[3] as { when: { mode: string; at: string } });
    expect(deliveries.every((delivery) => delivery.when.mode === 'schedule' && delivery.when.at === '2026-11-29T18:00:00.000Z')).toBe(true);
    expect(state.publish.mock.calls.map((call) => (call[2] as { n: number }).n)).toEqual([1, 1]);
    expect(drafts().find((row) => row.clip === 1)).toMatchObject({ status: 'sent' });
    expect(drafts().find((row) => row.clip === 2)).toMatchObject({ status: 'ready' });
    expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.waitsForYou' });
    expect(db.current.tables.automations?.[0]?.last_slot_at).toBe('2026-11-29T18:00:00.000Z');
  });
});
