import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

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
const PIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const MINUTE = 60_000;
const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };

const state = vi.hoisted(() => ({
  view: vi.fn(),
  start: vi.fn(),
  burn: vi.fn(),
  file: vi.fn(),
  files: vi.fn(),
  publish: vi.fn(),
  words: vi.fn(),
  lines: vi.fn(),
  live: vi.fn(),
}));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.view,
  askToStart: state.start,
  askToBurn: state.burn,
  askForClip: state.file,
}));
vi.mock('@/lib/publishing/run-door', () => ({ openConnectionDoor: async () => DOOR, filesRunOf: state.files }));
vi.mock('@/lib/publishing/publisher', async () => (await import('@/test/start-journal')).publisherOf(state.publish));
vi.mock('@/lib/publishing/accounts', () => ({
  listAccounts: async () => [
    { id: PAGE, platform: 'facebook', status: 'connected', name: 'Page', handle: null },
    { id: INSTAGRAM, platform: 'instagram', status: 'connected', name: 'Insta', handle: null },
    { id: PIN, platform: 'pinterest', status: 'connected', name: 'Pins', handle: null },
  ],
  reachAccount: async (_org: string, id: string) => ({ id, platform: id === PAGE ? 'facebook' : id === PIN ? 'pinterest' : 'instagram', token: 't' }),
}));
vi.mock('@/lib/live/publish', () => ({ publishLive: state.live }));
vi.mock('./clip-words', () => ({ writeClipsFor: state.words }));
vi.mock('./hooks', () => ({ writeLinesFor: state.lines }));

const { advanceJob, WAIT_BURN_MS } = await import('./conductor');

/**
 * The clips branch of the pipeline at the conductor's seam (ADR-143, ADR-152): a pasted link's job and an
 * automation's run the same steps. Its clips' hook lines are burned first when asked for, then its words are written
 * and each clip kept as a draft; a pasted link's job ends at its drafts; an automation on a timeline sends the drafts
 * that may go alone, as the burn made them, and leaves the rest waiting. The engine, the writers, the publisher and
 * the accounts are fakes; the database is the in-memory Supabase.
 */

// the hooks off here: their own describe, below, burns them
const clipsSettings = (overrides: Row = {}): Row => ({
  v: 1,
  count: 2,
  quality: 'fast',
  hooks: false,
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

// each clip's line as the writer with no page open hands it to the burn
const LINES = [
  { n: 1, hook: 'سطر', destination: 'الحلقة كاملة بالقناة', seconds: 60 },
  { n: 2, hook: '', destination: 'الحلقة كاملة بالقناة', seconds: 80 },
];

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
  state.burn.mockReset().mockResolvedValue({ ok: true, value: { runId: '90' } });
  state.lines.mockReset().mockResolvedValue({ written: 1, lines: LINES });
  // no burn of hook lines succeeded: the run's own files go out
  state.files.mockReset().mockImplementation(async (_org: string, _run: string, _connection: string, own: string) => own);
  state.file.mockReset().mockResolvedValue({ ok: false, error: { kind: 'unreachable', message: 'no poster' } });
  state.publish.mockReset().mockResolvedValue({ accountId: 'x', status: 'scheduled', key: null });
  state.words.mockReset().mockResolvedValue({ byClip: new Map([[1, written('First')], [2, null]]), written: 1 });
  state.live.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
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
    // nobody chose these publications: a platform that asks for a person's choice refuses them (Pinterest, ADR-156)
    expect(state.publish.mock.calls.map((call) => (call[3] as { alone: boolean }).alone)).toEqual([true, true]);
    expect(state.publish.mock.calls.map((call) => (call[2] as { n: number }).n)).toEqual([1, 1]);
    expect(drafts().find((row) => row.clip === 1)).toMatchObject({ status: 'sent' });
    expect(drafts().find((row) => row.clip === 2)).toMatchObject({ status: 'ready' });
    expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.waitsForYou' });
    expect(db.current.tables.automations?.[0]?.last_slot_at).toBe('2026-11-29T18:00:00.000Z');
  });

  it('leaves a draft no account took waiting with its words, since no publication holds them', async () => {
    state.publish.mockResolvedValue({ accountId: 'x', status: 'failed', key: 'pub.err.network' });
    await advanceJob(ORG, JOB, NOW);
    db.current.tables.automation_jobs = [{ ...theJob(), step: 'schedule', next_at: new Date(NOW - MINUTE).toISOString() }];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');

    const first = drafts().find((row) => row.clip === 1);
    expect(first).toMatchObject({ status: 'ready' });
    expect((first?.request as { facebook: { title: string } }).facebook.title).toBe('Title First');
    expect(theJob()).toMatchObject({ last_error: 'auto.why.somePublishFailed' });
  });

  describe('on a server the company runs (ADR-199)', () => {
    const HOUR = 60 * MINUTE;
    const timelineEnd = () => db.current.tables.automations?.[0]?.last_slot_at;
    beforeEach(async () => {
      state.words.mockResolvedValue({ byClip: new Map([[1, written('First')], [2, written('Second')]]), written: 2 });
      await advanceJob(ORG, JOB, NOW);
      db.current.tables.automation_jobs = [{ ...theJob(), step: 'schedule', next_at: new Date(NOW - MINUTE).toISOString() }];
    });

    it('sends every clip to every account under one lease of the server', async () => {
      runOnOurServer(db.current, ORG, CONN);
      expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
      expect(state.publish).toHaveBeenCalledTimes(4);
      expect(leasesTaken(db.current)).toEqual([{ kind: 'publication', outcome: 'settled' }]);
    });

    it('sends nothing while the server is being handed over: every draft waits, and so does the timeline', async () => {
      runOnOurServer(db.current, ORG, CONN, 'held');
      expect(await advanceJob(ORG, JOB, NOW)).toBe('schedule');
      expect(theJob()).toMatchObject({ attempts: 0, next_at: new Date(NOW + HOUR).toISOString(), last_error: 'err.handover', claimed_until: null });
      expect(state.publish).not.toHaveBeenCalled();
      expect(drafts().map((row) => row.status)).toEqual(['ready', 'ready']);
      expect(timelineEnd()).toBeNull();

      runOnOurServer(db.current, ORG, CONN);
      expect(await advanceJob(ORG, JOB, NOW + HOUR)).toBe('done');
      expect(theJob()).toMatchObject({ step: 'done', last_error: null });
      expect(drafts().map((row) => row.status)).toEqual(['sent', 'sent']);
    });
  });

  // Pinterest asks that a person chooses each Pin (its developer guidelines, ADR-156): the timeline sends the rest
  describe('with a Pinterest account among its destinations (BUG-49)', () => {
    const withPin = (text: string) => ({
      ...written(text),
      words: { ...written(text).words, pinterest: { title: `Pin ${text}`, text, tags: ['podcast'], alt: null } },
    });
    const toSchedule = async (): Promise<void> => {
      await advanceJob(ORG, JOB, NOW);
      db.current.tables.automation_jobs = [{ ...theJob(), step: 'schedule', next_at: new Date(NOW - MINUTE).toISOString() }];
    };

    beforeEach(() => {
      const settings = clipsSettings({ publish: timeline, destinations: [PAGE, INSTAGRAM, PIN], pinterestBoards: { [PIN]: '987654' } });
      db.current.tables.automations = [{ ...(db.current.tables.automations?.[0] ?? {}), settings }];
      state.words.mockResolvedValue({ byClip: new Map([[1, withPin('First')], [2, withPin('Second')]]), written: 2 });
    });

    it('sends every other account on the timeline and leaves the draft waiting for its owner, its Pin with it', async () => {
      await toSchedule();
      expect(await advanceJob(ORG, JOB, NOW)).toBe('done');

      const accounts = state.publish.mock.calls.map((call) => (call[1] as { id: string }).id);
      expect(accounts).toEqual([PAGE, INSTAGRAM, PAGE, INSTAGRAM]);
      expect(drafts().map((row) => row.status)).toEqual(['ready', 'ready']);
      expect((drafts()[0]?.request as { accountIds: string[] }).accountIds).toContain(PIN);
      expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.pinsWaitForYou' });
      // nothing is read for a Pin the timeline never sends
      expect(state.file).not.toHaveBeenCalled();
    });

    it('gives a clip only a Pin waits on no time of the timeline', async () => {
      const settings = clipsSettings({ publish: timeline, destinations: [PIN], pinterestBoards: { [PIN]: '987654' } });
      db.current.tables.automations = [{ ...(db.current.tables.automations?.[0] ?? {}), settings }];
      await toSchedule();
      expect(await advanceJob(ORG, JOB, NOW)).toBe('done');

      expect(state.publish).not.toHaveBeenCalled();
      expect(drafts().map((row) => row.status)).toEqual(['ready', 'ready']);
      expect(db.current.tables.automations?.[0]?.last_slot_at).toBeNull();
      expect(theJob()).toMatchObject({ last_error: 'auto.why.pinsWaitForYou' });
    });

    it('still says first what failed, then what the writer left to its owner', async () => {
      state.publish.mockResolvedValue({ accountId: 'x', status: 'failed', key: 'pub.err.network' });
      await toSchedule();
      await advanceJob(ORG, JOB, NOW);
      expect(theJob()).toMatchObject({ last_error: 'auto.why.somePublishFailed' });
    });
  });
});

describe('a clips run’s hook lines, burned before its words are written (ADR-152)', () => {
  const LATER = NOW + WAIT_BURN_MS;
  const withHooks = (overrides: Row = {}): Row => ({ v: 1, format: 'clips', clips: clipsSettings({ hooks: true, ...overrides }) });
  const burnRow = () => db.current.tables.workflow_runs?.find((row) => row.engine_run_id === '90');

  beforeEach(() => {
    db.current.tables.automation_jobs = [manualJob({ step: 'write', settings: withHooks() })];
  });

  it('writes each clip’s line and asks for the burn, kept beside the run, before any word or draft', async () => {
    expect(await advanceJob(ORG, JOB, NOW)).toBe('burn');
    expect(state.lines.mock.calls[0]?.slice(2)).toEqual(['31', view().value.clips, 'clips']);
    expect(state.burn).toHaveBeenCalledWith(DOOR, expect.stringMatching(/^start-/), '31', LINES);
    expect(burnRow()).toMatchObject({ org_id: ORG, connection_id: CONN, request: { v: 1, hooksOf: RUN, written: 1, plain: 1 } });
    expect(theJob()).toMatchObject({ step: 'burn', burn_run_id: burnRow()?.id, last_error: null });
    expect(state.words).not.toHaveBeenCalled();
    expect(drafts()).toHaveLength(0);
  });

  it('burns them for settings kept before the hooks reached clips too, and never when they are turned off', async () => {
    const { hooks: _hooks, ...before } = clipsSettings();
    db.current.tables.automation_jobs = [manualJob({ step: 'write', settings: { v: 1, format: 'clips', clips: before } })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('burn');
    db.current.tables.automation_jobs = [manualJob({ step: 'write' })];
    expect(await advanceJob(ORG, JOB, NOW)).toBe('done');
    expect(state.burn).toHaveBeenCalledTimes(1);
  });

  it('writes the words and keeps the drafts once the burn succeeded, burning nothing twice', async () => {
    await advanceJob(ORG, JOB, NOW);
    expect(await advanceJob(ORG, JOB, LATER)).toBe('write');
    expect(theJob()).toMatchObject({ step: 'write', last_error: null });
    expect(await advanceJob(ORG, JOB, LATER)).toBe('done');
    expect(drafts()).toHaveLength(2);
    expect(state.burn).toHaveBeenCalledTimes(1);
    expect(theJob()).toMatchObject({ step: 'done', last_error: null });
  });

  it('keeps the drafts without the lines when the burn failed, and says so to the end', async () => {
    state.view.mockImplementation(async (_door: unknown, id: string) => (id === '90' ? view({ status: 'failed', error: 'burn: not-stories' }) : view()));
    await advanceJob(ORG, JOB, NOW);
    expect(await advanceJob(ORG, JOB, LATER)).toBe('write');
    expect(await advanceJob(ORG, JOB, LATER)).toBe('done');
    expect(drafts()).toHaveLength(2);
    expect(theJob()).toMatchObject({ step: 'done', last_error: 'auto.why.burnFailed' });
  });

  it('sends what the burn made on the timeline, never the run’s first clips (BUG-48)', async () => {
    const timeline = { mode: 'timeline', firstAt: '2026-11-29T18:00:00.000Z', gapMinutes: 60 };
    db.current.tables.automation_jobs = [manualJob({ trigger: 'loop', automation_id: AUTOMATION, video_row_id: VIDEO_ROW, install_id: null, settings: null, step: 'write' })];
    db.current.tables.automations = [
      { id: AUTOMATION, org_id: ORG, install_id: INSTALL, source_id: 's', format: 'clips', settings: clipsSettings({ hooks: true, publish: timeline }), enabled: true, rights_by: OWNER, created_by: OWNER, last_slot_at: null, updated_at: '2026-11-29T10:00:00.000Z' },
    ];
    db.current.tables.channel_videos = [{ id: VIDEO_ROW, org_id: ORG, video_id: 'aaaaaaaaaa1', title: 'The whole episode', run_id: RUN, eligibility: 'eligible' }];
    state.files.mockResolvedValue('90');
    await advanceJob(ORG, JOB, NOW);
    await advanceJob(ORG, JOB, LATER);
    expect(await advanceJob(ORG, JOB, LATER)).toBe('schedule');
    expect(await advanceJob(ORG, JOB, LATER)).toBe('done');
    expect(state.files).toHaveBeenCalledWith(ORG, RUN, CONN, '31');
    const sent = state.publish.mock.calls.map((call) => (call[2] as { engineRunId: string }).engineRunId);
    expect(sent).toEqual(['90', '90']);
  });
});
