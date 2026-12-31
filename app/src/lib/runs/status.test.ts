import { describe, expect, it } from 'vitest';

import { translatorFor } from '@/lib/i18n';
import type { RunProgress } from '@/lib/progress/model';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { WorkflowRun } from '@/lib/workspace/types';

import { lacksItsFile, mayNeedFile, statusKey, waitsForFile } from './status';

const en = translatorFor('en');
const ar = translatorFor('ar');
const HEARD = '2026-11-13T12:00:05.000Z';

function run(progress: RunProgress | null, status: WorkflowRun['status']): WorkflowRun {
  return {
    id: '44444444-4444-4444-8444-000000000001',
    orgId: '11111111-1111-4111-8111-111111111111',
    connectionId: '22222222-2222-4222-8222-222222222222',
    installId: 'a',
    engineRunId: '1',
    engineWorkflowId: '57',
    workflowName: 'Content repost',
    status,
    startedAt: HEARD,
    finishedAt: null,
    error: null,
    syncedAt: HEARD,
    progress,
  };
}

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
  return { ...run(progress, status), request };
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

describe('a run its server was asked to stop', () => {
  const stopping = (status: WorkflowRun['status']) => ({ ...fileRun(status, askedOf(), 'pending'), isStopping: true });

  it('is said to be stopping while it waits or works, whatever its file does, in both languages', () => {
    for (const status of ['queued', 'running'] as const) {
      for (const upload of [undefined, 'sending', 'stopped', 'done'] as const) {
        expect(statusKey(stopping(status), upload), `${status}, ${upload}`).toBe('runs.status.stopping');
      }
    }
    expect(en('runs.status.stopping')).toBe('Stopping');
    expect(ar('runs.status.stopping')).toBe('جارٍ الإيقاف');
  });

  it('waits for no file and needs none any more', () => {
    for (const status of ['queued', 'running'] as const) {
      expect(waitsForFile(stopping(status), 'sending')).toBe(false);
      expect(lacksItsFile(stopping(status), 'sending')).toBe(false);
      expect(mayNeedFile(stopping(status))).toBe(false);
    }
  });

  it('keeps the word of its end once it ended', () => {
    for (const status of ['succeeded', 'failed', 'cancelled'] as const) expect(statusKey(stopping(status))).toBe(`runs.status.${status}`);
  });
});
