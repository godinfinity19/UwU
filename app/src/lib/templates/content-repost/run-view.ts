import 'server-only';

import { revalidatePath } from 'next/cache';

import { publishLive } from '@/lib/live/publish';
import { keepProgress, type RunProgress } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { keepRunState } from '@/lib/runs/keep-state';
import { tellRunFailed } from '@/lib/runs/run-failed';
import type { RunView } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

/** ── What the engine says of a run, folded into what the run holds, and kept ─────────────────────────────────── */

/** The statuses of a run that still holds the media service's queue: waiting for its turn, or being worked on. */
const IN_QUEUE = ['queued', 'running'] as const;

/** Whether a status, kept or told by the engine, is one of a run still in the queue. */
export function isInQueue(status: string): boolean {
  return (IN_QUEUE as readonly string[]).includes(status);
}

/** Two moments as the same instant: Postgres writes `+00:00` where the engine writes `Z`. */
function sameMoment(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
}

/** The number of the report a run holds, as stored, or null (`run-ingest.ts` writes it the same way). */
function storedSeq(progress: unknown): number | null {
  const seq = typeof progress === 'object' && progress !== null && 'seq' in progress ? progress.seq : null;
  return typeof seq === 'number' ? seq : null;
}

/**
 * The progress a run holds, and that with the engine's newest report folded in as the run events fold it
 * (`keepProgress`): the newest report by its number, never below the highest share the run has reached.
 */
export function foldedProgress(run: WorkflowRunRow, view: RunView, now: string): { readonly kept: RunProgress | null; readonly progress: RunProgress | null } {
  const kept = 'progress' in run ? readRunProgress(run.progress) : null;
  return { kept, progress: view.progress ? keepProgress(kept, view.progress, now) : kept };
}

/**
 * Keep what the engine said of a run, when its status, error or end changed, and answer the run's progress
 * as kept (`foldedProgress`). A finished run is never taken back to unfinished. The report is written only
 * where the database has the column (`0019`, read with the row), and only while the stored report is the one
 * read; a write that lost to a run event changes nothing, and the page still gets the engine's word. A write
 * the database refuses is logged and the page still gets the engine's word: the run itself is unaffected.
 */
export async function keepRunView(orgId: string, run: WorkflowRunRow, view: RunView): Promise<RunProgress | null> {
  const now = new Date().toISOString();
  const hasProgress = 'progress' in run;
  const { kept, progress } = foldedProgress(run, view, now);

  const error = view.error === null ? null : oneLine(view.error);
  const changed = run.status !== view.status || run.error !== error || !sameMoment(run.finished_at, view.finishedAt);
  if (!changed || (run.finished_at && !view.finishedAt)) return progress;
  const newlyFailed = view.status === 'failed' && run.status !== 'failed';

  const report = hasProgress && progress !== null && progress !== kept ? { value: progress, over: storedSeq(run.progress) } : undefined;
  if (await keepRunState(orgId, run.id, view, report)) {
    if (newlyFailed) tellRunFailed(run.id, view.error);
    await publishLive(orgId, 'runs');
    revalidatePath('/runs');
    revalidatePath('/overview');
  }
  return progress;
}
