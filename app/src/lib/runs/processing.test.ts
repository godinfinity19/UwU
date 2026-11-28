import { describe, expect, it } from 'vitest';

import type { WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';

import { elapsedSeconds, lastUpdateOf, processingCounts, processingRows, runKind } from './processing';

const ORG = '11111111-1111-4111-8111-111111111111';
const SHOP = '22222222-2222-4222-8222-222222222222';
const CLOUD = '22222222-2222-4222-8222-222222222223';
const CLIPS = '33333333-3333-4333-8333-333333333334';
const ORDERS = '33333333-3333-4333-8333-333333333333';

function install(id: string, templateId: string, status: WorkflowInstall['status']): WorkflowInstall {
  return {
    id,
    orgId: ORG,
    connectionId: SHOP,
    templateId,
    templateVersion: 1,
    engineWorkflowId: '57',
    status,
    lastError: null,
    installedAt: '2026-11-10T09:00:00.000Z',
    updatedAt: '2026-11-10T09:00:00.000Z',
  };
}

function run(n: number, rest: Partial<WorkflowRun>): WorkflowRun {
  return {
    id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
    orgId: ORG,
    connectionId: SHOP,
    installId: null,
    engineRunId: String(1000 + n),
    engineWorkflowId: '12',
    workflowName: `Workflow ${n}`,
    status: 'succeeded',
    startedAt: '2026-11-15T08:00:00.000Z',
    finishedAt: '2026-11-15T08:01:00.000Z',
    error: null,
    syncedAt: '2026-11-15T08:01:05.000Z',
    progress: null,
    ...rest,
  };
}

const clipsStage = (id: string, state: 'done' | 'running' | 'pending') => ({ id, expected: 10, state });

/* Cairo is UTC+2 in November: 2026-11-15 there runs from 2026-11-14T22:00Z to 2026-11-15T22:00Z. */
const NOW = new Date('2026-11-15T21:30:00.000Z');

describe('the five counts at the top of Processing', () => {
  const installs = [install(CLIPS, 'content-repost', 'active'), install(ORDERS, 'order-confirmation', 'active'), install('33333333-3333-4333-8333-333333333335', 'lead-capture', 'inactive')];
  const runs = [
    run(1, { status: 'running', finishedAt: null }),
    run(2, { status: 'running', finishedAt: null }),
    run(3, { status: 'queued', startedAt: null, finishedAt: null }),
    // finished on Cairo's 15 November, though it is the 14th in UTC
    run(4, { status: 'succeeded', finishedAt: '2026-11-14T22:30:00.000Z' }),
    run(5, { status: 'succeeded', finishedAt: '2026-11-15T21:00:00.000Z' }),
    // Cairo's 14 November: yesterday
    run(6, { status: 'succeeded', finishedAt: '2026-11-14T21:30:00.000Z' }),
    run(7, { status: 'failed', finishedAt: '2026-11-15T10:00:00.000Z' }),
    run(8, { status: 'failed', finishedAt: '2026-11-13T10:00:00.000Z' }),
    // a failed run with no end: its start says which day it failed on
    run(9, { status: 'failed', startedAt: '2026-11-15T11:00:00.000Z', finishedAt: null }),
    run(10, { status: 'cancelled', finishedAt: '2026-11-15T12:00:00.000Z' }),
  ];

  it('counts what runs and waits now, what ended today in Cairo, and the installed workflows that are on', () => {
    expect(processingCounts(runs, installs, NOW)).toEqual({ running: 2, queued: 1, doneToday: 2, failedToday: 2, active: 2 });
  });

  it('counts nothing in an empty workspace', () => {
    expect(processingCounts([], [], NOW)).toEqual({ running: 0, queued: 0, doneToday: 0, failedToday: 0, active: 0 });
  });
});

describe('the rows, filtered and sorted', () => {
  const runs = [
    run(1, { workflowName: 'Order confirmation', status: 'succeeded', startedAt: '2026-11-15T08:00:00.000Z', finishedAt: '2026-11-15T08:00:04.000Z', syncedAt: '2026-11-15T08:00:10.000Z' }),
    run(2, { workflowName: 'Content repost', status: 'running', startedAt: '2026-11-15T07:00:00.000Z', finishedAt: null, syncedAt: '2026-11-15T09:30:00.000Z' }),
    run(3, { workflowName: 'Daily stock report', status: 'failed', connectionId: CLOUD, startedAt: '2026-11-15T06:00:00.000Z', finishedAt: '2026-11-15T06:00:41.000Z', syncedAt: '2026-11-15T06:01:00.000Z' }),
    run(4, { workflowName: null, status: 'queued', startedAt: null, finishedAt: null, syncedAt: '2026-11-15T09:00:00.000Z' }),
  ];
  const ids = (rows: readonly WorkflowRun[]) => rows.map((row) => row.workflowName);
  const query = { filter: 'all', connectionId: null, text: '', sort: 'updated' } as const;

  it('puts the most recently changed run first by default', () => {
    expect(ids(processingRows(runs, query))).toEqual(['Content repost', null, 'Order confirmation', 'Daily stock report']);
  });

  it('can put the most recently started first, with a run not started yet first of all', () => {
    expect(ids(processingRows(runs, { ...query, sort: 'started' }))).toEqual([null, 'Order confirmation', 'Content repost', 'Daily stock report']);
  });

  it('keeps only the status asked for', () => {
    expect(ids(processingRows(runs, { ...query, filter: 'failed' }))).toEqual(['Daily stock report']);
    expect(ids(processingRows(runs, { ...query, filter: 'queued' }))).toEqual([null]);
  });

  it('keeps only one engine connection when one is chosen', () => {
    expect(ids(processingRows(runs, { ...query, connectionId: CLOUD }))).toEqual(['Daily stock report']);
  });

  it('finds a run by any part of its name, whatever its case and spacing', () => {
    expect(ids(processingRows(runs, { ...query, text: '  STOCK ' }))).toEqual(['Daily stock report']);
    expect(ids(processingRows(runs, { ...query, text: 'repost' }))).toEqual(['Content repost']);
  });

  it('finds a run with no name under the words the page shows for it', () => {
    expect(ids(processingRows(runs, { ...query, text: 'untitled' }, 'Untitled workflow'))).toEqual([null]);
  });

  it('never changes the list it was given', () => {
    const before = ids(runs);
    processingRows(runs, { ...query, sort: 'started' });
    expect(ids(runs)).toEqual(before);
  });
});

describe('a run, as one row', () => {
  it('was last changed by its newest report, end or sync', () => {
    const reported = run(1, {
      status: 'running',
      finishedAt: null,
      syncedAt: '2026-11-15T09:00:00.000Z',
      progress: { seq: 3, stages: [clipsStage('fetch-info', 'running')], receivedAt: '2026-11-15T09:05:00.000Z', floor: 0 },
    });
    expect(lastUpdateOf(reported)).toBe(Date.parse('2026-11-15T09:05:00.000Z'));
    expect(lastUpdateOf(run(2, { syncedAt: '2026-11-15T07:00:00.000Z', finishedAt: '2026-11-15T08:00:00.000Z' }))).toBe(Date.parse('2026-11-15T08:00:00.000Z'));
  });

  it('has taken as long as from its start to its end, or to now while it works', () => {
    expect(elapsedSeconds(run(1, { startedAt: '2026-11-15T08:00:00.000Z', finishedAt: '2026-11-15T08:01:30.400Z' }), NOW.getTime())).toBe(90);
    expect(elapsedSeconds(run(2, { status: 'running', startedAt: '2026-11-15T21:28:00.000Z', finishedAt: null }), NOW.getTime())).toBe(120);
  });

  it('has no length when it has not started, or when its times cannot be read or run backwards', () => {
    expect(elapsedSeconds(run(1, { status: 'queued', startedAt: null, finishedAt: null }), NOW.getTime())).toBeNull();
    expect(elapsedSeconds(run(2, { startedAt: 'yesterday' }), NOW.getTime())).toBeNull();
    expect(elapsedSeconds(run(3, { startedAt: '2026-11-15T09:00:00.000Z', finishedAt: '2026-11-15T08:00:00.000Z' }), NOW.getTime())).toBeNull();
    // a run that ended without saying so is not still running: no clock is guessed
    expect(elapsedSeconds(run(4, { status: 'failed', finishedAt: null }), NOW.getTime())).toBeNull();
  });

  it('is a clips run when it belongs to a clips install and is not a server check', () => {
    const clipsInstalls = new Set([CLIPS]);
    expect(runKind(run(1, { installId: CLIPS }), clipsInstalls)).toBe('clips');
    expect(runKind(run(2, { installId: CLIPS, progress: { seq: 1, stages: [clipsStage('fetch-info', 'running')], receivedAt: NOW.toISOString(), floor: 0 } }), clipsInstalls)).toBe('clips');
    expect(runKind(run(3, { installId: CLIPS, progress: { seq: 1, stages: [clipsStage('tools', 'running')], receivedAt: NOW.toISOString(), floor: 0 } }), clipsInstalls)).toBe('check');
    expect(runKind(run(4, { installId: ORDERS }), clipsInstalls)).toBe('other');
    expect(runKind(run(5, { installId: null }), clipsInstalls)).toBe('other');
  });

  it('is a burn of hook lines when its request names the stories run it burns, before its first report too', () => {
    const clipsInstalls = new Set([CLIPS]);
    expect(runKind(run(6, { installId: CLIPS, hooksOf: '7d3c3a3e-41a9-4a3b-9c1e-2f7c9b0a1d55' }), clipsInstalls)).toBe('hooks');
  });
});
