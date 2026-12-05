import { dayKeyIn } from '@/lib/format';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import type { RunStatus, WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';

/**
 * ── Processing: every run of the organisation as one list ───────────────────
 *
 * The rules of the Processing page (ADR-113, the owner's Miro board, frame 02):
 * the five counts at its top, the rows a filter keeps and the order it keeps
 * them in, and a row's own figures. Pure and clock-free: the page passes its
 * instant, so the server's markup and the browser's first paint agree.
 */

export const PROCESSING_FILTERS = ['all', 'running', 'queued', 'succeeded', 'failed'] as const satisfies readonly ('all' | RunStatus)[];
export type ProcessingFilter = (typeof PROCESSING_FILTERS)[number];

export const PROCESSING_SORTS = ['updated', 'started'] as const;
export type ProcessingSort = (typeof PROCESSING_SORTS)[number];

export type ProcessingQuery = {
  readonly filter: ProcessingFilter;
  /** one engine connection, or null for all of them */
  readonly connectionId: string | null;
  /** typed into the search field */
  readonly text: string;
  readonly sort: ProcessingSort;
};

export type ProcessingCounts = {
  readonly running: number;
  readonly queued: number;
  /** succeeded on today's date in the owner's timezone */
  readonly doneToday: number;
  readonly failedToday: number;
  /** installed workflows that are on */
  readonly active: number;
};

/**
 * What a run is, as the page draws it: the clips template's run, the burn of a stories run's hook lines, the media
 * service's server check, or anything else.
 */
export type RunKind = 'clips' | 'hooks' | 'check' | 'other';

/** A moment as a number, or NaN when there is none or it cannot be read. */
const timeOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** The day a run ended on, by its end, or by its start when it ended without saying so. */
export function endedOn(run: WorkflowRun): string | null {
  const at = Number.isFinite(timeOf(run.finishedAt)) ? run.finishedAt : run.startedAt;
  return at && Number.isFinite(timeOf(at)) ? dayKeyIn(at) : null;
}

export function processingCounts(runs: readonly WorkflowRun[], installs: readonly WorkflowInstall[], now: Date): ProcessingCounts {
  const today = dayKeyIn(now);
  const endedToday = (status: RunStatus) => runs.filter((run) => run.status === status && endedOn(run) === today).length;
  return {
    running: runs.filter((run) => run.status === 'running').length,
    queued: runs.filter((run) => run.status === 'queued').length,
    doneToday: endedToday('succeeded'),
    failedToday: endedToday('failed'),
    active: installs.filter((install) => install.status === 'active').length,
  };
}

/** When anything was last heard of a run: its newest report, its end, its last sync or its start, whichever is latest. */
export function lastUpdateOf(run: WorkflowRun): number {
  const moments = [run.progress?.receivedAt, run.finishedAt, run.syncedAt, run.startedAt].map(timeOf).filter(Number.isFinite);
  return moments.length > 0 ? Math.max(...moments) : 0;
}

/** A run's start as a number to sort by; one not started yet is newer than every one that has. */
const startedAt = (run: WorkflowRun): number => {
  const at = timeOf(run.startedAt);
  return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
};

const SORT_KEY: Record<ProcessingSort, (run: WorkflowRun) => number> = { updated: lastUpdateOf, started: startedAt };

/** Lowercase, with runs of white space as one: what a search compares. */
const folded = (text: string): string => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/**
 * The rows a query keeps, newest first by its sort. A run with no name is found under the words the page shows
 * for it (`unnamed`). A new list: the one given is never reordered.
 */
export function processingRows(runs: readonly WorkflowRun[], query: ProcessingQuery, unnamed = ''): WorkflowRun[] {
  const text = folded(query.text);
  const key = SORT_KEY[query.sort];
  return runs
    .filter((run) => query.filter === 'all' || run.status === query.filter)
    .filter((run) => query.connectionId === null || run.connectionId === query.connectionId)
    .filter((run) => text === '' || folded(run.workflowName ?? unnamed).includes(text))
    .sort((a, b) => key(b) - key(a));
}

/**
 * How long a run has taken: from its start to its end, or to `nowMs` while it waits or works. Null before it
 * starts, when a time cannot be read or runs backwards, and for a run that ended without saying when.
 */
export function elapsedSeconds(run: WorkflowRun, nowMs: number): number | null {
  const start = timeOf(run.startedAt);
  const working = run.status === 'running' || run.status === 'queued';
  const end = working ? nowMs : timeOf(run.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / 1000);
}

/** What a run is: one of the clips template's own (`clipsInstalls`), the server check that shares its workflow, or another. */
export function runKind(run: WorkflowRun, clipsInstalls: ReadonlySet<string>): RunKind {
  if (!run.installId || !clipsInstalls.has(run.installId)) return 'other';
  if (run.hooksOf) return 'hooks';
  return isClipsProgress(run.progress) ? 'clips' : 'check';
}
