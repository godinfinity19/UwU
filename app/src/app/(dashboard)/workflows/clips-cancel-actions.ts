'use server';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import { session } from '@/lib/org/session';
import { askAboutRun, askToCancel } from '@/lib/templates/content-repost/engine';
import { keepRunView } from '@/lib/templates/content-repost/run-view';

import { doorFailure, findClipsRun, openDoor } from './clips-access';

/** What became of the ask: the run is stopping, it is cancelled, or it had already ended by itself. */
export type CancelAnswer = { word: 'stopping' | 'cancelled' | 'ended' };

/**
 * Ask a run that waits or works to stop (ADR-248).
 *
 * The media service stops it at its nearest step and removes its files. A run that is only
 * stopping keeps its status here until its server says it has ended, so a page never shows a
 * run as cancelled while it still works; one that has ended is read again at once, and what
 * the server says of it is what the row keeps.
 */
export async function cancelRun(runId: string): Promise<ActionResult<CancelAnswer>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;

  const asked = await askToCancel(opened.door, run.engine_run_id);
  if (!asked.ok) return doorFailure(asked.error, 'view');
  if (asked.value === 'unknown') return fail('clips.err.notFound');
  if (asked.value === 'no-door') return fail('clips.err.cancelNeedsUpdate');
  if (asked.value !== 'stopping') {
    const view = await askAboutRun(opened.door, run.engine_run_id);
    if (view.ok) await keepRunView(s.orgId, run, view.value);
  }
  return ok({ word: asked.value });
}
