'use server';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import { progressViewOf } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { askAboutRun, CLIPS_STATUSES, type ClipsStatus, type Door } from '@/lib/templates/content-repost/engine';
import { formatOf, readRunRequest } from '@/lib/templates/content-repost/request';
import { foldedProgress, isInQueue, keepRunView } from '@/lib/templates/content-repost/run-view';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import { oneLine } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

import { doorFailure, findBurns, findClipsRun, openDoor, readerSession, type Reader } from './clips-access';
import type { ClipsRunView, HooksView } from './clips-actions';

/**
 * ── Reading one run of clips ───────────────────────────────────────────────
 *
 * Where the run is and what it made, asked of the engine and kept (`lib/templates/content-repost/run-view.ts`), with
 * its burn of hook lines. Setting up and starting are `clips-actions.ts`.
 */

/**
 * Where a run of this template is now, and once it has ended, its clips: asked of the engine, and kept on the
 * run when its status, error or end changed. Any member may look; only a role that may sync runs keeps what
 * the engine said (`runs.sync`, as a sync asks), and a viewer reads it without a write. A page reads it through
 * the run's route (`app/api/clips/[run]/route.ts`), never as a server action (ADR-169).
 */
export async function readClips(runId: string): Promise<ActionResult<ClipsRunView>> {
  const s = await readerSession();
  if (isFailure(s)) return s;

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;

  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  // a server check whose first report was not kept yet: the engine's own word says what it is
  if (!isClipsProgress(view.value.progress)) return fail('clips.err.notFound');

  // a viewer gets the same answer, kept nowhere
  const progress = s.mayKeep
    ? await keepRunView(s.orgId, run, view.value)
    : foldedProgress(run, view.value, new Date().toISOString()).progress;
  const asked = readRunRequest(run.request);
  const format = asked ? formatOf(asked) : 'clips';
  return ok({
    status: view.value.status,
    progress: progressViewOf(view.value.status) ? progress : null,
    error: view.value.error === null ? null : oneLine(view.value.error),
    ...(view.value.stopping ? { stopping: true as const } : {}),
    clips: view.value.clips.map(({ n, seconds, bytes, checks, preview, hooked }) => ({
      n,
      seconds,
      bytes,
      checks: [...checks],
      preview: preview === true,
      ...(hooked === true ? { hooked: true as const } : {}),
    })),
    dropped: view.value.dropped.map(({ n, stage, why }) => ({ n, stage, why })),
    format,
    // a server older than stories says nothing of what it made, and makes clips
    madeAsAsked: (view.value.format ?? 'clips') === format,
    // a clips run's clips take hook lines as a stories run's stories do (ADR-152)
    hooks: await hooksView(s, run, opened.door),
  });
}

/** A status a burn's row keeps, as the page reads a run's: one it has no word for ended. */
function burnStatus(status: string): ClipsStatus {
  return (CLIPS_STATUSES as readonly string[]).includes(status) ? (status as ClipsStatus) : 'failed';
}

/**
 * A run's newest burn of its hook lines (ADR-141 #3, ADR-152), or null for a run never burned and for burns that
 * cannot be read (the clips are then shown as they were made). A burn still in the queue is asked of the engine
 * and kept like any run; an ended one is read from its row. `shown` is the burn whose clips the page shows.
 */
async function hooksView(s: Reader, run: WorkflowRunRow, door: Door): Promise<HooksView | null> {
  const burns = await findBurns(s, run);
  if (isFailure(burns) || !burns.latest) return null;
  const { latest, done } = burns;
  if (!isInQueue(latest.status)) {
    return { status: burnStatus(latest.status), progress: null, error: latest.error ? oneLine(latest.error) : null, shown: done?.id ?? null };
  }
  const asked = await askAboutRun(door, latest.engine_run_id);
  if (!asked.ok) return { status: burnStatus(latest.status), progress: readRunProgress(latest.progress), error: null, shown: done?.id ?? null };
  const progress = s.mayKeep ? await keepRunView(s.orgId, latest, asked.value) : foldedProgress(latest, asked.value, new Date().toISOString()).progress;
  return {
    status: asked.value.status,
    progress: progressViewOf(asked.value.status) ? progress : null,
    error: asked.value.error === null ? null : oneLine(asked.value.error),
    shown: asked.value.status === 'succeeded' ? latest.id : (done?.id ?? null),
  };
}
