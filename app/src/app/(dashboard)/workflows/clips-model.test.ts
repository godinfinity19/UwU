import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { translatorFor } from '@/lib/i18n';
import { keepProgress, type RunProgress, type Stage } from '@/lib/progress/model';
import { progressReportSchema } from '@/lib/progress/schema';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import { isolate } from '@/lib/text';
import { ACTIVE_FIXTURE } from '@/lib/workspace/fixtures';
import type { WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';
import type { PublicationStatus } from '@/types/db';

import type { ClipsRunView } from './clips-actions';
import {
  askableConnections,
  askTwice,
  clipFiles,
  clipsInstallIds,
  clipsInstallOf,
  clipsLibrary,
  curedBySetUp,
  galleryOf,
  hear,
  isClipNumber,
  isLastingReadFailure,
  isSetUp,
  libraryCounts,
  libraryTabOf,
  mayNeedFile,
  newerProgress,
  plainWords,
  readinessOf,
  readProgress,
  readReport,
  readyConnections,
  runSteps,
  stageNamed,
  notHolding,
  shownStatus,
  statusKey,
  tickedAtOpen,
  UNREAD,
  videoPicture,
  waitsForFile,
} from './clips-model';

const en = translatorFor('en');
const ar = translatorFor('ar');

const CONNECTION = '22222222-2222-4222-8222-222222222222';
const OTHER_CONNECTION = '22222222-2222-4222-8222-222222222223';

function install(id: string, rest: Partial<WorkflowInstall> = {}): WorkflowInstall {
  return {
    id,
    orgId: '11111111-1111-4111-8111-111111111111',
    connectionId: CONNECTION,
    templateId: 'content-repost',
    templateVersion: 1,
    engineWorkflowId: '57',
    status: 'active',
    lastError: null,
    installedAt: '2026-11-13T09:00:00.000Z',
    updatedAt: '2026-11-13T09:00:00.000Z',
    ...rest,
  };
}

function run(
  n: number,
  installId: string | null,
  startedAt: string | null,
  syncedAt = '2026-11-13T12:00:00.000Z',
  progress: RunProgress | null = null,
  status: WorkflowRun['status'] = 'succeeded',
): WorkflowRun {
  return {
    id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
    orgId: '11111111-1111-4111-8111-111111111111',
    connectionId: CONNECTION,
    installId,
    engineRunId: String(n),
    engineWorkflowId: '57',
    workflowName: 'Content repost',
    status,
    startedAt,
    finishedAt: null,
    error: null,
    syncedAt,
    progress,
  };
}

/** A kept report whose stages are `ids`, in that order. */
const progressOf = (...ids: string[]): RunProgress => ({
  seq: 3,
  receivedAt: '2026-11-13T12:00:00.000Z',
  floor: 0,
  stages: ids.map((id): Stage => ({ id, expected: 1, state: 'pending' })),
});

describe('the clips install of a connection', () => {
  it('is the content-repost install on that connection, never one removed, another template or another connection', () => {
    const clips = install('a');
    const installs = [
      install('removed', { status: 'removed' }),
      install('other-template', { templateId: 'daily-report' }),
      install('other-connection', { connectionId: OTHER_CONNECTION }),
      clips,
    ];
    expect(clipsInstallOf(installs, CONNECTION)).toBe(clips);
    expect(clipsInstallOf(installs.slice(0, 3), CONNECTION)).toBeNull();
  });

  it('makes clips only while it is active, as starting a run asks', () => {
    expect(isSetUp(install('a'))).toBe(true);
    for (const status of ['installing', 'inactive', 'error'] as const) expect(isSetUp(install('a', { status }))).toBe(false);
    expect(isSetUp(null)).toBe(false);
  });
});

describe('the videos of the clips module', () => {
  it('are the runs of its installs, newest first, a run not yet started placed by when it was written', () => {
    const runs = [
      run(1, 'a', '2026-11-13T08:00:00.000Z'),
      run(2, 'b', '2026-11-13T11:00:00.000Z'),
      run(3, 'a', '2026-11-13T10:00:00.000Z'),
      run(4, null, '2026-11-13T11:30:00.000Z'),
      run(5, 'a', null, '2026-11-13T11:45:00.000Z'),
      run(6, 'a', '2026-11-13T09:00:00.000Z'),
      run(7, 'a', '2026-11-13T07:00:00.000Z'),
      run(8, 'a', '2026-11-13T06:00:00.000Z'),
      run(9, 'a', '2026-11-13T09:30:00.000Z'),
    ];
    expect(clipsLibrary(runs, new Set(['a'])).map((r) => r.engineRunId)).toEqual(['5', '3', '9', '6', '1', '7', '8']);
    // two engines, one list: each connection has an install of its own
    expect(clipsLibrary(runs, new Set(['a', 'b'])).map((r) => r.engineRunId)).toEqual(['5', '2', '3', '9', '6', '1', '7', '8']);
  });

  it('are fifty at most, the newest ones', () => {
    const runs = Array.from({ length: 60 }, (_, i) => run(i + 1, 'a', new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()));
    const listed = clipsLibrary(runs, new Set(['a']));
    expect(listed).toHaveLength(50);
    expect(listed[0]?.engineRunId).toBe('60');
    expect(listed.at(-1)?.engineRunId).toBe('11');
  });

  it('are clips runs only: a server check goes through the same engine workflow, so it is linked to the same install', () => {
    const runs = [
      run(1, 'a', '2026-11-13T08:00:00.000Z', undefined, progressOf('fetch-info', 'pick', 'store')),
      run(2, 'a', '2026-11-13T09:00:00.000Z', undefined, progressOf('tools', 'space', 'encode', 'decode', 'save')),
      // no report yet: a run just started has none, and what it is cannot be told
      run(3, 'a', '2026-11-13T10:00:00.000Z'),
    ];
    expect(clipsLibrary(runs, new Set(['a'])).map((r) => r.engineRunId)).toEqual(['3', '1']);
  });

  it('leave out the fixture’s server checks, which are linked to its clips install as they would be', () => {
    const clips = ACTIVE_FIXTURE.installs.find((i) => i.templateId === 'content-repost');
    const checks = ACTIVE_FIXTURE.runs.filter((r) => r.installId === clips?.id && r.progress?.stages[0]?.id === 'tools');
    expect(checks.length).toBeGreaterThan(0);
    const listed = clipsLibrary(ACTIVE_FIXTURE.runs, new Set([clips?.id ?? '']));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((r) => checks.includes(r))).toEqual([]);
  });

  it('are listed for every install of the template that was not removed', () => {
    const installs = [install('a'), install('removed', { status: 'removed' }), install('other-template', { templateId: 'daily-report' }), install('b', { connectionId: OTHER_CONNECTION, status: 'error' })];
    expect([...clipsInstallIds(installs)].sort()).toEqual(['a', 'b']);
  });
});

describe('the stages of one run, as its details draw them', () => {
  const report = (states: Stage['state'][]): RunProgress => ({
    seq: 9,
    receivedAt: '2026-11-13T12:00:00.000Z',
    floor: 0,
    stages: ['fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'].map((id, i): Stage => ({ id, expected: 1, state: states[i] ?? 'pending' })),
  });
  const states = (steps: readonly { state: string | null }[]) => steps.map((step) => step.state);

  it('are read from its report when it kept one', () => {
    expect(states(runSteps('running', report(['done', 'done', 'running']), null))).toEqual(['done', 'done', 'running', 'pending', 'pending', 'pending', 'pending', 'pending']);
  });

  it('are all done for a run that succeeded without a report kept', () => {
    expect(states(runSteps('succeeded', null, null))).toEqual(Array(8).fill('done'));
  });

  it('stop where its error says, with every stage before it done, for a failed run without a report', () => {
    expect(states(runSteps('failed', null, 'fetch: download-failed'))).toEqual(['done', 'done', 'failed', 'pending', 'pending', 'pending', 'pending', 'pending']);
  });

  it('say nothing it does not know: a run that waits, works or failed without a stage named has none begun', () => {
    for (const status of ['queued', 'running', 'cancelled'] as const) expect(states(runSteps(status, null, null))).toEqual(Array(8).fill('pending'));
    expect(states(runSteps('failed', null, 'download-failed'))).toEqual(Array(8).fill('pending'));
    expect(states(runSteps('failed', null, 'nowhere: download-failed'))).toEqual(Array(8).fill('pending'));
  });

  it('are named in the media service’s order', () => {
    expect(runSteps('succeeded', null, null).map((step) => step.id)).toEqual(['fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store']);
  });
});

describe('the counts at the top of the clips module', () => {
  it('count the videos made into clips, the ones in progress, and how many of the finished ones worked', () => {
    const runs = [
      run(1, 'a', '2026-11-13T08:00:00.000Z', undefined, null, 'succeeded'),
      run(2, 'a', '2026-11-13T09:00:00.000Z', undefined, null, 'succeeded'),
      run(3, 'a', '2026-11-13T10:00:00.000Z', undefined, null, 'failed'),
      run(4, 'a', '2026-11-13T11:00:00.000Z', undefined, null, 'running'),
      run(5, 'a', null, undefined, null, 'queued'),
      run(6, 'a', '2026-11-13T12:00:00.000Z', undefined, null, 'cancelled'),
    ];
    expect(libraryCounts(runs)).toEqual({ made: 2, working: 2, successRate: 2 / 3 });
    expect(libraryCounts([])).toEqual({ made: 0, working: 0, successRate: null });
  });

  it('put a run that waits or works in the queue, and every other in the processed videos', () => {
    expect(['queued', 'running'].map((status) => libraryTabOf(status as WorkflowRun['status']))).toEqual(['queue', 'queue']);
    expect(['succeeded', 'failed', 'cancelled'].map((status) => libraryTabOf(status as WorkflowRun['status']))).toEqual(['processed', 'processed', 'processed']);
  });
});

describe('the connections the card is shown for', () => {
  const connection = (id: string, engine: string) => ({ id, engine });
  const connections = [connection('a', 'n8n'), connection('b', 'n8n'), connection('c', 'n8n'), connection('d', 'make'), connection('e', 'n8n')];

  it('are the n8n ones whose engines said yes, in the page’s order: never one that said no, has not answered, or is not n8n', () => {
    const said = new Map([
      ['e', true],
      ['b', false],
      ['d', true],
      ['a', true],
    ]);
    expect(readyConnections(connections, said, []).map((c) => c.id)).toEqual(['a', 'e']);
    expect(readyConnections(connections, new Map(), [])).toEqual([]);
  });

  it('keep one clips were set up on while its engine has not said no: its runs do not leave the page over a question that went unanswered', () => {
    const installs = [install('i-c', { connectionId: 'c' }), install('i-b', { connectionId: 'b' }), install('i-d', { connectionId: 'd' })];
    // c was set up and has not answered; b was set up and its engine now says no; d is not an n8n engine
    expect(readyConnections(connections, new Map([['b', false]]), installs).map((c) => c.id)).toEqual(['c']);
    // an install that was removed, or another template's, keeps nothing
    const gone = [install('i-c', { connectionId: 'c', status: 'removed' }), install('i-a', { connectionId: 'a', templateId: 'lead-capture' })];
    expect(readyConnections(connections, new Map(), gone)).toEqual([]);
  });
});

describe('the connections whose engines are asked', () => {
  it('are the n8n ones the last test did not find broken: one in error would hold the page’s other requests for its whole time limit', () => {
    const connection = (id: string, engine: string, status: string) => ({ id, engine, status });
    const connections = [
      connection('a', 'n8n', 'connected'),
      connection('b', 'n8n', 'error'),
      connection('c', 'make', 'connected'),
      connection('d', 'n8n', 'untested'),
    ];
    expect(askableConnections(connections).map((c) => c.id)).toEqual(['a', 'd']);
  });
});

describe('a readiness answer', () => {
  it('is a yes or a no only in so many words', () => {
    expect(readinessOf(ok({ ready: true }))).toBe(true);
    expect(readinessOf(ok({ ready: false }))).toBe(false);
  });

  it('is neither for a failure or an answer of any other shape: what could not be asked is never a no', () => {
    const others: unknown[] = [
      fail('err.signIn'),
      fail('engine.err.unreachable', { detail: 'fetch failed' }),
      ok({ ready: 'yes' }),
      // another action's answer, as the UI gate's stand-in server gives every action
      { ok: true, readAt: '2026-10-23T08:15:00.000Z', workflows: [] },
      { ok: true },
      { ready: true },
      null,
      'ready',
      undefined,
    ];
    for (const answer of others) expect(readinessOf(answer), JSON.stringify(answer) ?? 'undefined').toBeNull();
  });
});

describe('asking whether clips can be made', () => {
  const asker = (...answers: Array<boolean | null>) => {
    let asked = 0;
    return { ask: async () => answers[asked++] ?? null, times: () => asked };
  };

  it('asks once when the engine answers, yes or no, and never pauses', async () => {
    for (const answer of [true, false]) {
      const { ask, times } = asker(answer);
      let paused = 0;
      const said = await askTwice(ask, async () => {
        paused += 1;
        return true;
      });
      expect([said, times(), paused]).toEqual([answer, 1, 0]);
    }
  });

  it('asks once more after a pause when it could not be asked, and takes the second answer whatever it is', async () => {
    for (const second of [true, false, null]) {
      const { ask, times } = asker(null, second);
      expect(await askTwice(ask, async () => true)).toBe(second);
      expect(times()).toBe(2);
    }
  });

  it('does not ask again once the answer is no longer wanted: the page was left during the pause', async () => {
    const { ask, times } = asker(null, true);
    expect(await askTwice(ask, async () => false)).toBeNull();
    expect(times()).toBe(1);
  });
});

describe('a refusal that setting clips up again cures', () => {
  it('is the engine no longer taking the run key, and no other: a workflow turned off, missing, or a connection too old is not cured by a key', () => {
    expect(curedBySetUp(fail('clips.err.notSetUp'))).toBe(true);
    for (const key of ['clips.err.switchedOff', 'clips.err.notInstalled', 'clips.err.reconnect', 'clips.err.engine', 'clips.err.notFound'] as const) {
      expect(curedBySetUp(fail(key)), key).toBe(false);
    }
    expect(curedBySetUp(null)).toBe(false);
  });
});

/* ── a run's progress, read without zod ─────────────────────────────────── */

const STAGE: Stage = { id: 'render', expected: 990, state: 'running', fraction: 0.4, elapsed: 412 };
const STAGES: Stage[] = [{ id: 'fetch-info', expected: 20, state: 'done', elapsed: 18 }, STAGE, { id: 'store', expected: 3, state: 'pending' }];
const REPORT = { seq: 7, stages: STAGES };
const withStage = (stage: Record<string, unknown>) => ({ seq: 7, stages: [stage] });

/** What the media service might send, from the contract's own shape to everything it must not. */
const SAMPLES: Record<string, unknown> = {
  'a report': REPORT,
  'a stage working through items': withStage({ ...STAGE, n: 2, of: 3 }),
  'a stage and a report carrying more than the contract': { ...REPORT, secret: 'x', stages: [{ ...STAGE, path: '/srv/run/1' }] },
  'a kept report (`RunProgress`)': { ...REPORT, receivedAt: '2026-11-13T12:00:00.000Z', floor: 0.2 },
  'a number that is not whole': { ...REPORT, seq: 1.5 },
  'a number under nothing': { ...REPORT, seq: -1 },
  'a number past the largest': { ...REPORT, seq: 1_000_000_001 },
  'no stages': { seq: 7, stages: [] },
  'forty-one stages': { seq: 7, stages: Array.from({ length: 41 }, (_, i) => ({ id: `s${i}`, expected: 1, state: 'pending' })) },
  'stages that are not a list': { seq: 7, stages: { 0: STAGE } },
  'a name in capitals': withStage({ ...STAGE, id: 'Render' }),
  'a name opening with a digit': withStage({ ...STAGE, id: '1render' }),
  'a name too long': withStage({ ...STAGE, id: `r${'e'.repeat(32)}` }),
  'a time that is text': withStage({ ...STAGE, expected: '990' }),
  'a time past a day': withStage({ ...STAGE, expected: 86_401 }),
  'a time that is not a number': withStage({ ...STAGE, expected: Number.NaN }),
  'a state the contract has not': withStage({ ...STAGE, state: 'paused' }),
  'a share past the whole': withStage({ ...STAGE, fraction: 1.5 }),
  'time spent under nothing': withStage({ ...STAGE, elapsed: -1 }),
  'an item numbered nothing': withStage({ ...STAGE, n: 0, of: 3 }),
  'an item not whole': withStage({ ...STAGE, n: 1.5, of: 3 }),
  'items past ninety-nine': withStage({ ...STAGE, n: 2, of: 100 }),
  'two stages running': { seq: 7, stages: [STAGE, { ...STAGE, id: 'inspect' }] },
  'two stages of one name': { seq: 7, stages: [{ ...STAGE, state: 'done' }, { ...STAGE, state: 'pending' }] },
  'nothing': null,
  'a word': 'running',
  'a list': [REPORT],
};

describe('a report read on the page', () => {
  it('is taken and refused exactly as `progressReportSchema` takes and refuses it, and carries what it carries', () => {
    for (const [name, sample] of Object.entries(SAMPLES)) {
      const parsed = progressReportSchema.safeParse(sample);
      expect(readReport(sample), name).toEqual(parsed.success ? parsed.data : null);
    }
  });

  it('keeps a kept report’s time of receipt and floor, and stamps a bare one with the time it was heard', () => {
    const heardAt = '2026-11-13T12:00:05.000Z';
    const kept = readProgress({ ...REPORT, receivedAt: '2026-11-13T12:00:00.000Z', floor: 0.5 }, heardAt);
    expect(kept).toMatchObject({ seq: 7, receivedAt: '2026-11-13T12:00:00.000Z', floor: 0.5 });
    const bare = readProgress(REPORT, heardAt);
    expect(bare).toEqual(keepProgress(null, readReport(REPORT) ?? { seq: 0, stages: [] }, heardAt));
    // a floor below what the report itself shows is lifted to it; an unreadable time is the time it was heard
    expect(readProgress({ ...REPORT, receivedAt: 'yesterday', floor: 0 }, heardAt)).toEqual(bare);
    expect(readProgress({ ...REPORT, floor: 7 }, heardAt)).toEqual(bare);
    expect(readProgress(SAMPLES['two stages running'], heardAt)).toBeNull();
  });
});

describe('two pictures of one run', () => {
  const at = (seq: number, floor: number): RunProgress => ({ seq, floor, receivedAt: '2026-11-13T12:00:00.000Z', stages: STAGES });

  it('give the newer, never below the higher floor of the two', () => {
    const older = at(3, 0.6);
    const newer = at(5, 0.4);
    expect(newerProgress(older, newer)).toEqual({ ...newer, floor: 0.6 });
    expect(newerProgress(newer, older)).toEqual({ ...newer, floor: 0.6 });
    expect(newerProgress(at(5, 0.7), at(3, 0.1))).toEqual(at(5, 0.7));
  });

  it('give the one there is, or none', () => {
    const only = at(3, 0.1);
    expect(newerProgress(only, null)).toBe(only);
    expect(newerProgress(null, only)).toBe(only);
    expect(newerProgress(null, null)).toBeNull();
  });
});

/* ── what the page knows of an open run ─────────────────────────────────── */

const view = (status: ClipsRunView['status'], progress: unknown, rest: Partial<ClipsRunView> = {}): ClipsRunView => ({
  status,
  progress,
  error: null,
  clips: [],
  dropped: [],
  format: 'clips',
  madeAsAsked: true,
  hooks: null,
  ...rest,
});
const HEARD = '2026-11-13T12:00:05.000Z';

describe('an answer heard', () => {
  it('replaces the view and keeps a newer report', () => {
    const first = hear(UNREAD, ok(view('running', REPORT)), HEARD);
    expect(first.view?.status).toBe('running');
    expect(first.progress).toMatchObject({ seq: 7, receivedAt: HEARD });
    const later = hear(first, ok(view('running', { ...REPORT, seq: 8 })), '2026-11-13T12:00:09.000Z');
    expect(later.progress).toMatchObject({ seq: 8, receivedAt: '2026-11-13T12:00:09.000Z' });
  });

  it('keeps the report it has when the next is not newer, or cannot be read', () => {
    const first = hear(UNREAD, ok(view('running', REPORT)), HEARD);
    expect(hear(first, ok(view('running', REPORT)), '2026-11-13T12:00:09.000Z').progress).toBe(first.progress);
    expect(hear(first, ok(view('running', { seq: 'eight' })), HEARD).progress).toBe(first.progress);
    // a run that has succeeded is handed with no report: the bar it had stays known
    expect(hear(first, ok(view('succeeded', null)), HEARD).progress).toBe(first.progress);
  });

  it('keeps the last view on screen when a read fails, says why, and forgets why once one succeeds', () => {
    const first = hear(UNREAD, ok(view('running', REPORT)), HEARD);
    const refused = hear(first, fail('clips.err.engine'), HEARD);
    expect(refused.view).toBe(first.view);
    expect(refused.progress).toBe(first.progress);
    expect(refused.failure).toEqual({ ok: false, key: 'clips.err.engine' });
    expect(hear(refused, ok(view('running', REPORT)), HEARD).failure).toBeNull();
  });
});

/* ── the media service's plain words ─────────────────────────────────────── */

const MEDIA = fileURLToPath(new URL('../../../../../addons/media/uwu_media/', import.meta.url));
const read = (path: string): string => readFileSync(join(MEDIA, path), 'utf8');

/** Every plain word a clips run can end with or carry: each `Failed('…')` of its sources, the checks, and the words `runs.py` adds. */
function mediaWords(): string[] {
  // runs.py: a stepped run let go at its gate (ADR-163)
  const sources = [...readdirSync(join(MEDIA, 'clips')).filter((name) => name.endsWith('.py')).map((name) => `clips/${name}`), 'kinds/clips.py', 'kinds/owner_file.py', 'kinds/hooks.py', 'ffmpeg.py', 'runs.py', 'handover.py', 'far_archive.py'];
  const failed = sources.flatMap((path) => [...read(path).matchAll(/Failed\('([a-z0-9-]+)'\)/g)].map((match) => match[1] ?? ''));
  const verdict = read('clips/inspect.py').split('def verdict')[1]?.split('return [word')[0] ?? '';
  const checks = [...verdict.matchAll(/\('([a-z][a-z-]*)', /g)].map((match) => match[1] ?? '');
  const runs = read('runs.py');
  const ended = ['unexpected', 'interrupted'].filter((word) => runs.includes(`: ${word}`));
  const kind = read('kinds/clips.py');
  const noneLeft = kind.includes("'no-clips'") ? ['no-clips'] : [];
  // the check a kept clip carries when its voice came back from no cleaner
  const asRecorded = /^VOICE_AS_RECORDED = '([a-z-]+)'$/m.exec(kind)?.[1] ?? '';
  return [...new Set([...failed, ...checks, ...ended, ...noneLeft, asRecorded])];
}

describe('the media service’s plain words', () => {
  it('finds the words it checks: failures, checks and the ends a run can have', () => {
    const words = mediaWords();
    const known = ['bad-link', 'video-unavailable', 'proxy-unreadable', 'ffmpeg-stopped', 'loudness-off', 'frozen-picture', 'interrupted', 'no-clips',
      'no-clock', 'voice-not-cleaned', 'abandoned'];
    expect(words).not.toContain('');
    for (const word of known) {
      expect(words).toContain(word);
    }
  });

  it('has words of its own for every one, in both languages', () => {
    for (const word of mediaWords()) {
      for (const t of [en, ar]) expect(plainWords(t, word), word).not.toBe(t('clips.why.other', { word: isolate(word) }));
    }
  });

  it('still says why a service before 0.16.0 dropped a clip with no presenter, a word this one never sends (ADR-212)', () => {
    expect(mediaWords()).not.toContain('no-presenter');
    expect(plainWords(en, 'no-presenter')).toBe('No speaker was found to frame.');
    expect(plainWords(ar, 'no-presenter')).toBe('لم يُعثر على متحدث يُضبط الكادر عليه.');
  });

  it('says a file that did not arrive in time in a sentence of its own, in both languages', () => {
    expect(failureOf('receive: file-late')).toEqual({ stage: 'receive', word: 'file-late' });
    expect(plainWords(en, 'file-late')).toBe(
      'The video’s file did not arrive in time, so your server let the run go. Start again and keep the page open until the whole file is sent.',
    );
    expect(plainWords(ar, 'file-late')).toBe(
      'لم يصل ملف الفيديو في الوقت المحدد، فأنهى خادمك التشغيلة. ابدأ من جديد واترك الصفحة مفتوحة حتى يُرسَل الملف كله.',
    );
  });

  it('shows a word this build does not know as it came, set apart, never as a message', () => {
    expect(plainWords(en, 'disk-full')).toBe('It stopped: ⁨disk-full⁩');
    expect(plainWords(ar, 'disk-full')).toBe('توقّف: ⁨disk-full⁩');
    for (const word of ['toString', 'constructor', '__proto__', 'app.name']) expect(plainWords(en, word)).toContain(word);
  });

  it('names a stage by its id, and nothing for one it cannot name', () => {
    expect(stageNamed(en, 'frame')).toBe('Framing the picture');
    expect(stageNamed(ar, 'fetch-info')).toBe('قراءة الفيديو');
    expect(stageNamed(en, 'run')).toBeNull();
  });
});

describe('a clips run, told from a server check', () => {
  it('by its first stage, as the media service plans each kind, or by having no report yet', () => {
    const clipsFirst = /^STAGES = \('([a-z-]+)'/m.exec(read('kinds/clips.py'))?.[1] ?? '';
    const checkFirst = /^EXPECTED = \{'([a-z-]+)'/m.exec(read('kinds/check.py'))?.[1] ?? '';
    expect([clipsFirst, checkFirst]).toEqual(['fetch-info', 'tools']);
    expect(isClipsProgress(progressOf(clipsFirst, 'pick'))).toBe(true);
    expect(isClipsProgress(progressOf(checkFirst, 'space'))).toBe(false);
    expect(isClipsProgress(null)).toBe(true);
  });
});

describe('a failed run’s error', () => {
  it('is read as "<stage>: <word>", either part missing', () => {
    expect(failureOf('fetch-info: video-unavailable')).toEqual({ stage: 'fetch-info', word: 'video-unavailable' });
    expect(failureOf('run: unexpected')).toEqual({ stage: 'run', word: 'unexpected' });
    expect(failureOf('interrupted')).toEqual({ stage: null, word: 'interrupted' });
    expect(failureOf(': ')).toEqual({ stage: null, word: null });
    expect(failureOf('  ')).toEqual({ stage: null, word: null });
    expect(failureOf(null)).toEqual({ stage: null, word: null });
  });
});

describe('what a run’s gallery calls what it made', () => {
  it('names a stories run’s stories stories, and publishes them as stories', () => {
    expect(galleryOf('stories', true)).toEqual({ stories: true, publishable: true, cameAsClips: false });
  });

  it('names what a server older than stories made clips, as they are, and offers none of them to publish', () => {
    // asked for eight stories in a passage, a server on media 0.3.1 made two clips of 60 and 77 seconds (BUG-43)
    expect(galleryOf('stories', false)).toEqual({ stories: false, publishable: false, cameAsClips: true });
  });

  it('names a clips run’s clips clips', () => {
    expect(galleryOf('clips', true)).toEqual({ stories: false, publishable: true, cameAsClips: false });
  });
});

describe('a finished clip’s files', () => {
  it('are the clips route’s, by the run and the clip’s number', () => {
    expect(clipFiles('44444444-4444-4444-8444-000000000013', 2)).toEqual({
      poster: '/api/clips/44444444-4444-4444-8444-000000000013/clip-2.jpg?v=44444444-4444-4444-8444-000000000013',
      watch: '/api/clips/44444444-4444-4444-8444-000000000013/clip-2.mp4?v=44444444-4444-4444-8444-000000000013',
      download: '/api/clips/44444444-4444-4444-8444-000000000013/clip-2.mp4?v=44444444-4444-4444-8444-000000000013&download=1',
      preview: '/api/clips/44444444-4444-4444-8444-000000000013/clip-2-preview.mp4?v=44444444-4444-4444-8444-000000000013',
    });
    expect(clipFiles('a/../b', 1).poster).toBe('/api/clips/a%2F..%2Fb/clip-1.jpg?v=a%2F..%2Fb');
  });

  it('change every address once a burn of hook lines is shown, so a browser never plays a copy kept from before', () => {
    const burned = clipFiles('r', 2, 'b1');
    expect(burned).toEqual({
      poster: '/api/clips/r/clip-2.jpg?v=b1',
      watch: '/api/clips/r/clip-2.mp4?v=b1',
      download: '/api/clips/r/clip-2.mp4?v=b1&download=1',
      preview: '/api/clips/r/clip-2-preview.mp4?v=b1',
    });
    // the route reads a download from its own parameter, whatever stands beside it
    expect(new URL(burned.download, 'https://dashboard.example.com').searchParams.get('download')).toBe('1');
  });

  it('name the small copy as the media service keeps it and the route serves it', () => {
    const name = clipFiles('r', 7).preview.split('/').pop()?.split('?')[0] ?? '';
    expect(name).toBe('clip-7-preview.mp4');
    expect(new RegExp(`^${/OUT_FILE = re\.compile\(r'([^']+)'\)/.exec(read('runs.py'))?.[1] ?? 'never'}$`).test(name)).toBe(true);
  });

  it('exist for the numbers the route serves, one to nine', () => {
    expect([1, 9].every(isClipNumber)).toBe(true);
    expect([0, 10, 1.5, Number.NaN, -1].some(isClipNumber)).toBe(false);
  });
});

describe('the picture of a run’s video', () => {
  it('is asked of the control plane by the run, never by a video’s own address', () => {
    expect(videoPicture('44444444-4444-4444-8444-000000000013')).toBe('/api/clips/44444444-4444-4444-8444-000000000013/picture');
    expect(videoPicture('a/../b')).toBe('/api/clips/a%2F..%2Fb/picture');
  });
});

describe('the accounts ticked when a clip’s publish window opens', () => {
  const PAGE = 'a0000000-0000-4000-8000-000000000001';
  const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';

  it('are the ones the run’s clips were meant for', () => {
    expect(tickedAtOpen([PAGE, INSTAGRAM], [INSTAGRAM])).toEqual([INSTAGRAM]);
  });

  it('are every account that can take the clip, for a run that named none', () => {
    expect(tickedAtOpen([PAGE, INSTAGRAM], [])).toEqual([PAGE, INSTAGRAM]);
  });

  it('leave out an account that already holds the clip, so a draft the timeline sent in part opens on what waits', () => {
    const held = (accountId: string, status: PublicationStatus) => ({ accountId, status });
    expect(notHolding([PAGE, INSTAGRAM], [held(PAGE, 'scheduled')])).toEqual([INSTAGRAM]);
    // a publication that failed, or a schedule called off, may be claimed again
    expect(notHolding([PAGE, INSTAGRAM], [held(PAGE, 'failed'), held(INSTAGRAM, 'cancelled')])).toEqual([PAGE, INSTAGRAM]);
    // every account holding it leaves nothing ticked, never every account
    expect(tickedAtOpen(notHolding([PAGE], [held(PAGE, 'published')]), [])).toEqual([]);
  });

  it('never include an account that cannot take this clip, or one that is no longer connected', () => {
    // the clip is too long for a Page Reel, so the Page is not among the usable ones
    expect(tickedAtOpen([INSTAGRAM], [PAGE, INSTAGRAM])).toEqual([INSTAGRAM]);
    expect(tickedAtOpen([INSTAGRAM], [PAGE])).toEqual([]);
  });
});

describe('a refusal of a run read', () => {
  it('lasts when only the person can cure it: clips set up again, the engine connected again, another engine', () => {
    for (const key of ['clips.err.notSetUp', 'clips.err.reconnect', 'clips.err.notN8n', 'clips.err.notInstalled', 'err.notFound', 'err.invalid']) {
      expect(isLastingReadFailure(key)).toBe(true);
    }
  });

  it('passes otherwise, even when it reads as final: a sign-in that could not be checked, a run door answering 404 while an engine restarts', () => {
    for (const key of ['err.signIn', 'clips.err.notFound', 'clips.err.engine', 'clips.err.switchedOff', 'eng.err.tooMany', 'clips.run.unreachable', 'err.unexpected']) {
      expect(isLastingReadFailure(key)).toBe(false);
    }
  });
});

/* ── a run that waits for its video's file ──────────────────────────────── */

const askedOf = (rest: Partial<RunRequest> = {}): RunRequest => ({
  v: 1,
  source: 'youtube',
  videoId: 'dQw4w9WgXcQ',
  title: 'A talk',
  channel: null,
  quality: 'max',
  count: 3,
  destinations: [],
  file: { name: 'talk.mp4', sizeBytes: 100 },
  ...rest,
});

/** A run of the owner-file kind: what it was asked, how it stands, and the state of its first stage. */
function fileRun(status: WorkflowRun['status'], request: RunRequest | null, receive: 'pending' | 'running' | 'done' | null = null): WorkflowRun {
  const progress: RunProgress | null =
    receive === null ? null : { seq: 1, stages: [{ id: 'receive', expected: 5, state: receive }, { id: 'hear', expected: 5, state: 'pending' }], receivedAt: HEARD, floor: 0 };
  return { ...run(1, 'a', HEARD, HEARD, progress, status), request };
}

describe('a run that may still need its file', () => {
  it('is one that works with its file not begun, or waits its turn', () => {
    expect(mayNeedFile(fileRun('running', askedOf(), 'pending'))).toBe(true);
    expect(mayNeedFile(fileRun('queued', askedOf()))).toBe(true);
    // runs started by the older window kept no file, only the owner's record
    expect(mayNeedFile(fileRun('queued', askedOf({ file: undefined, owner: {} as RunRequest['owner'] })))).toBe(true);
  });

  it('never is one the server holds already, or whose upload arrived whole', () => {
    expect(mayNeedFile(fileRun('running', askedOf({ ready: true }), 'pending'))).toBe(false);
    expect(mayNeedFile(fileRun('queued', askedOf({ fileWhole: true })))).toBe(false);
    for (const status of ['queued', 'running'] as const) expect(mayNeedFile(fileRun(status, askedOf({ fromGoogle: true }), 'pending')), status).toBe(false);
  });

  it('is not told by its stages alone: no request, no file and no owner, or no report, needs nothing', () => {
    expect(mayNeedFile(fileRun('running', null, 'pending'))).toBe(false);
    expect(mayNeedFile(fileRun('running', askedOf({ file: undefined }), 'pending'))).toBe(false);
    expect(mayNeedFile(fileRun('running', askedOf()))).toBe(false);
    for (const stage of ['running', 'done'] as const) expect(mayNeedFile(fileRun('running', askedOf(), stage))).toBe(false);
  });

  it('never is one that ended', () => {
    for (const status of ['succeeded', 'failed', 'cancelled'] as const) expect(mayNeedFile(fileRun(status, askedOf(), 'pending'))).toBe(false);
  });
});

describe('the word for how a run stands', () => {
  const waiting = fileRun('running', askedOf(), 'pending');

  it('says a run whose file has not arrived waits for it, never that it is running', () => {
    expect(statusKey(waiting)).toBe('runs.status.waitingFile');
    expect(statusKey(waiting, 'stopped')).toBe('runs.status.waitingFile');
    for (const t of [en, ar]) expect(t(statusKey(waiting))).not.toBe(t('runs.status.running'));
  });

  it('says this tab’s upload is on its way, and once the file is in that the run is no longer waiting', () => {
    expect(statusKey(waiting, 'sending')).toBe('runs.status.uploading');
    expect(statusKey(fileRun('queued', askedOf()), 'sending')).toBe('runs.status.uploading');
    expect(statusKey(waiting, 'done')).toBe('runs.status.running');
  });

  it('keeps the run’s own word otherwise, and for a run that ended whatever this tab did', () => {
    expect(statusKey(fileRun('queued', askedOf()))).toBe('runs.status.queued');
    expect(statusKey(fileRun('running', askedOf({ ready: true }), 'pending'))).toBe('runs.status.running');
    // one whose file Google hands over says so until it is in, and asks nobody for it
    expect(statusKey(fileRun('running', askedOf({ fromGoogle: true }), 'pending'))).toBe('runs.status.fromGoogle');
    expect(statusKey(fileRun('running', askedOf({ fromGoogle: true }), 'running'))).toBe('runs.status.running');
    expect(statusKey(fileRun('queued', askedOf({ fromGoogle: true })))).toBe('runs.status.queued');
    expect(statusKey(fileRun('failed', askedOf()), 'sending')).toBe('runs.status.failed');
  });
});

describe('a run that works on nothing yet, its file not in', () => {
  const waiting = fileRun('running', askedOf(), 'pending');

  it('is one whose file is on its way, or still to come', () => {
    expect(waitsForFile(waiting)).toBe(true);
    expect(waitsForFile(waiting, 'stopped')).toBe(true);
    expect(waitsForFile(waiting, 'sending')).toBe(true);
    expect(waitsForFile(fileRun('queued', askedOf()), 'sending')).toBe(true);
  });

  it('is not one whose file is in or that needs none, one waiting its turn, or one that ended', () => {
    expect(waitsForFile(waiting, 'done')).toBe(false);
    expect(waitsForFile(fileRun('running', askedOf({ ready: true }), 'pending'))).toBe(false);
    expect(waitsForFile(fileRun('queued', askedOf()))).toBe(false);
    expect(waitsForFile(fileRun('failed', askedOf()), 'sending')).toBe(false);
  });
});

describe('the status a followed run shows', () => {
  it("is its server's, which is fresher than the workspace's copy, while neither has seen it end", () => {
    expect(shownStatus('running', 'queued')).toBe('running');
    expect(shownStatus(undefined, 'queued')).toBe('queued');
    expect(shownStatus(null, null)).toBeNull();
  });

  it("is the end the workspace already knows, when the page's own reads have not heard it (BUG-58)", () => {
    expect(shownStatus('running', 'succeeded')).toBe('succeeded');
    expect(shownStatus('running', 'failed')).toBe('failed');
    expect(shownStatus('queued', 'cancelled')).toBe('cancelled');
  });

  it("is the server's end over the workspace's, and never a run that ended starting again", () => {
    expect(shownStatus('failed', 'running')).toBe('failed');
    expect(shownStatus('succeeded', 'failed')).toBe('succeeded');
  });
});
