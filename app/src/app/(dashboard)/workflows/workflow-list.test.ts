import { describe, expect, it } from 'vitest';

import { TEMPLATE_ORDER, type TemplateId } from '@/lib/templates/catalog';
import { LONG_TO_SHORTS_PATH } from '@/lib/templates/pages';
import type { WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';

import { enabledCount, shownRows, workflowRows, workingCount, type WorkflowRow } from './workflow-list';

const ORG = '11111111-1111-4111-8111-111111111111';
const CONNECTION = '22222222-2222-4222-8222-222222222222';
const INSTALL = '33333333-3333-4333-8333-333333333333';

const NONE: ReadonlySet<TemplateId> = new Set();
const CLIPS: ReadonlySet<TemplateId> = new Set<TemplateId>(['content-repost']);

function install(rest: Partial<WorkflowInstall> = {}): WorkflowInstall {
  return {
    id: INSTALL,
    orgId: ORG,
    connectionId: CONNECTION,
    templateId: 'content-repost',
    templateVersion: 1,
    engineWorkflowId: 'uwuContentRepost',
    status: 'active',
    lastError: null,
    installedAt: '2026-11-13T09:00:00.000Z',
    updatedAt: '2026-11-13T09:00:00.000Z',
    ...rest,
  };
}

function run(n: number, status: WorkflowRun['status'], rest: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
    orgId: ORG,
    connectionId: CONNECTION,
    installId: INSTALL,
    engineRunId: String(n),
    engineWorkflowId: 'uwuContentRepost',
    workflowName: 'Content repost',
    status,
    startedAt: '2026-11-14T17:05:00.000Z',
    finishedAt: status === 'succeeded' || status === 'failed' ? '2026-11-14T17:19:00.000Z' : null,
    error: null,
    syncedAt: '2026-11-14T17:19:00.000Z',
    progress: null,
    ...rest,
  };
}

const idOf = (row: WorkflowRow): string => (row.kind === 'template' ? row.id : row.install.templateId);
const rowOf = (rows: readonly WorkflowRow[], id: string): WorkflowRow | undefined => rows.find((row) => idOf(row) === id);

describe('the rows of the Workflows list', () => {
  it('lists every catalogue workflow, each locked and with no way in, where none works for this organization', () => {
    const rows = workflowRows({ installs: [], runs: [], available: NONE });
    expect(rows.map(idOf)).toEqual([...TEMPLATE_ORDER]);
    expect(rows.every((row) => row.state === 'soon' && row.href === null)).toBe(true);
  });

  it('opens Long to Shorts where an engine holds it, first in the list, waiting to be set up', () => {
    const rows = workflowRows({ installs: [], runs: [], available: CLIPS });
    expect(rows[0]).toMatchObject({ kind: 'template', id: 'content-repost', state: 'setup', href: LONG_TO_SHORTS_PATH, working: 0, install: null });
    // the rest of the catalogue follows in its own order, still locked
    expect(rows.slice(1).map(idOf)).toEqual(TEMPLATE_ORDER.filter((id) => id !== 'content-repost'));
    expect(rows.slice(1).every((row) => row.state === 'soon')).toBe(true);
  });

  it('is enabled once it is set up, and running while one of its runs waits or works', () => {
    const enabled = workflowRows({ installs: [install()], runs: [run(1, 'succeeded')], available: CLIPS });
    expect(rowOf(enabled, 'content-repost')).toMatchObject({ state: 'enabled', working: 0 });
    expect(rowOf(enabled, 'content-repost')?.install?.id).toBe(INSTALL);

    const running = workflowRows({
      installs: [install()],
      runs: [run(1, 'succeeded'), run(2, 'running'), run(3, 'queued'), run(4, 'running', { installId: null })],
      available: CLIPS,
    });
    // the run of another workflow, one we did not install, is not this one's
    expect(rowOf(running, 'content-repost')).toMatchObject({ state: 'running', working: 2 });
  });

  it('is not running for a run whose file is not in, whether it waits in line, works or is being sent to', () => {
    const file = { v: 1, source: 'youtube', videoId: 'dQw4w9WgXcQ', title: null, channel: null, quality: 'max', count: 3, destinations: [], file: { name: 'talk.mp4', sizeBytes: 100 } } as const;
    const waiting = { seq: 1, stages: [{ id: 'receive', expected: 5, state: 'pending' as const }], receivedAt: '2026-11-14T17:05:00.000Z', floor: 0 };
    const queued = run(1, 'queued', { request: { ...file, destinations: [] } });
    const working = run(2, 'running', { request: { ...file, destinations: [] }, progress: waiting });
    const runs = [queued, working];
    const uploadOf = (uploads: Record<string, 'sending' | 'stopped' | 'done'>) => (id: string) => uploads[id];

    const alone = { installs: [install()], runs, available: CLIPS };
    expect(rowOf(workflowRows(alone), 'content-repost')).toMatchObject({ state: 'enabled', working: 0 });
    expect(workingCount(runs)).toBe(0);
    for (const upload of ['sending', 'stopped'] as const) expect(workingCount(runs, uploadOf({ [queued.id]: upload, [working.id]: upload })), upload).toBe(0);

    // in: from this tab, by the server's word, or because the server held it from the start
    const done = uploadOf({ [queued.id]: 'done' });
    expect(rowOf(workflowRows({ ...alone, uploadOf: done }), 'content-repost')).toMatchObject({ state: 'running', working: 1 });
    expect(workingCount(runs, done)).toBe(1);
    expect(workingCount([run(3, 'queued', { request: { ...file, destinations: [], fileWhole: true } }), run(4, 'running', { request: { ...file, destinations: [], ready: true }, progress: waiting })])).toBe(2);
    // a run of any other kind needs no file
    expect(workingCount([run(5, 'queued'), run(6, 'running'), run(7, 'succeeded')])).toBe(2);
  });

  it('takes a removed install for none, and an install that is not active for one to set up again', () => {
    const removed = workflowRows({ installs: [install({ status: 'removed' })], runs: [], available: CLIPS });
    expect(rowOf(removed, 'content-repost')).toMatchObject({ state: 'setup', install: null });

    const paused = workflowRows({ installs: [install({ status: 'inactive' })], runs: [], available: CLIPS });
    expect(rowOf(paused, 'content-repost')).toMatchObject({ state: 'setup' });
    expect(rowOf(paused, 'content-repost')?.install?.id).toBe(INSTALL);
  });

  it('runs through the active install where a connection holds two', () => {
    const older = install({ id: '33333333-3333-4333-8333-333333333335', status: 'error' });
    const rows = workflowRows({ installs: [older, install()], runs: [], available: CLIPS });
    expect(rowOf(rows, 'content-repost')?.install?.id).toBe(INSTALL);
  });

  it('keeps the way in while an install is kept, though no engine answers for it now: its videos are still there', () => {
    const rows = workflowRows({ installs: [install()], runs: [run(1, 'succeeded')], available: NONE });
    expect(rowOf(rows, 'content-repost')).toMatchObject({ state: 'enabled', href: LONG_TO_SHORTS_PATH });
  });

  it('says when the workflow last did something: the newest end or start among its runs', () => {
    const rows = workflowRows({
      installs: [install()],
      runs: [
        run(1, 'succeeded', { finishedAt: '2026-11-14T17:19:00.000Z' }),
        run(2, 'running', { startedAt: '2026-11-15T08:00:00.000Z' }),
        run(3, 'succeeded', { installId: null, finishedAt: '2026-11-16T08:00:00.000Z' }),
      ],
      available: CLIPS,
    });
    expect(rowOf(rows, 'content-repost')?.lastAt).toBe('2026-11-15T08:00:00.000Z');
    expect(rowOf(workflowRows({ installs: [install()], runs: [], available: CLIPS }), 'content-repost')?.lastAt).toBeNull();
  });

  it('lists an install of a workflow the catalogue does not know after the catalogue, with no page of its own', () => {
    const stranger = install({ id: '33333333-3333-4333-8333-333333333334', templateId: 'made-for-acme' });
    const rows = workflowRows({ installs: [stranger], runs: [run(7, 'running', { installId: stranger.id })], available: NONE });
    const last = rows[rows.length - 1];
    expect(last).toMatchObject({ kind: 'install', state: 'running', href: null, working: 1 });
    expect(last ? idOf(last) : null).toBe('made-for-acme');
    expect(rows).toHaveLength(TEMPLATE_ORDER.length + 1);
  });
});

describe('the figure and the filter over the list', () => {
  const rows = workflowRows({ installs: [install()], runs: [run(1, 'running')], available: CLIPS });
  const names: Record<string, string> = { 'content-repost': 'Long to Shorts', 'lead-capture': 'Lead capture' };
  const nameOf = (row: WorkflowRow): string => names[idOf(row)] ?? idOf(row);

  it('counts the workflows that are set up, working or not', () => {
    expect(enabledCount(rows)).toBe(1);
    expect(enabledCount(workflowRows({ installs: [install()], runs: [], available: CLIPS }))).toBe(1);
    expect(enabledCount(workflowRows({ installs: [], runs: [], available: CLIPS }))).toBe(0);
  });

  it('shows every row, the ones set up, or the ones working now', () => {
    expect(shownRows(rows, { filter: 'all', text: '' }, nameOf)).toHaveLength(TEMPLATE_ORDER.length);
    expect(shownRows(rows, { filter: 'enabled', text: '' }, nameOf).map(nameOf)).toEqual(['Long to Shorts']);
    expect(shownRows(rows, { filter: 'running', text: '' }, nameOf).map(nameOf)).toEqual(['Long to Shorts']);

    const idle = workflowRows({ installs: [install()], runs: [], available: CLIPS });
    expect(shownRows(idle, { filter: 'running', text: '' }, nameOf)).toEqual([]);
    expect(shownRows(idle, { filter: 'enabled', text: '' }, nameOf)).toHaveLength(1);
  });

  it('finds a workflow by a part of its name as it is read, whatever its capitals or the spaces around it', () => {
    expect(shownRows(rows, { filter: 'all', text: '  SHORTS ' }, nameOf).map(nameOf)).toEqual(['Long to Shorts']);
    expect(shownRows(rows, { filter: 'all', text: 'lead' }, nameOf).map(nameOf)).toEqual(['Lead capture']);
    expect(shownRows(rows, { filter: 'all', text: 'nothing like it' }, nameOf)).toEqual([]);
    // a search narrows what the filter left, never widens it
    expect(shownRows(rows, { filter: 'running', text: 'lead' }, nameOf)).toEqual([]);
  });
});
