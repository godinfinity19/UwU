'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { burnableHook, destinationOf, HOOK_LANGUAGES } from '@/lib/editor/story-hook';
import { publishLive } from '@/lib/live/publish';
import { askAboutRun, askToBurn, type BurnLine, type Door } from '@/lib/templates/content-repost/engine';
import { buildHooksRequest, placeOf } from '@/lib/templates/content-repost/hooks';
import { formatOf, readRunRequest } from '@/lib/templates/content-repost/request';
import { DEFAULT_STORY_STYLE } from '@/lib/templates/content-repost/stories';
import type { WorkflowRunRow } from '@/types/db';

import { session, type Session } from '../engines/access';

import { doorFailure, findBurns, findClipsRun, openDoor } from './clips-access';
import { keepRun } from './keep-run';

/**
 * ── A stories run's hook lines, burned on the customer's server (ADR-141 #3) ──
 *
 * The page asks the writer for each story's line (`editor-actions.ts` `writeHook`) and hands the lines here; this
 * action starts the burn, a run of its own on the engine's server (`askToBurn`), and keeps it beside the stories it
 * burns (`hooks.ts`). Every story the run made gets a line: the one the page handed, as the room would burn it
 * (`burnableHook`, checked again here where no client can skip it), or the plain line, and the room's own words for
 * where the viewer goes are made here from the story's place, never taken from the page. No word of a line is kept
 * in the workspace (ADR-138): only how many the writer wrote.
 *
 * `workflows.manage`, as a start asks: a burn is a run on the customer's server.
 */

/** A line as a page hands it: a story's number, the writer's words or none, and the language they are in. */
const linesGiven = z
  .array(z.object({ n: z.number().int().min(1).max(9), hook: z.string().max(400).nullable(), language: z.enum(HOOK_LANGUAGES) }))
  .max(9);

/** The statuses of a burn that still holds the media service's queue. */
const IN_QUEUE: readonly string[] = ['queued', 'running'];

/**
 * A second burn of a run while one waits or works is refused: the same stories would be burned twice. The kept row
 * is a claim and the engine is the truth, as a second start of a video is judged (`clips-actions.ts`).
 */
async function burnInQueue(s: Session, door: Door, run: WorkflowRunRow): Promise<Failure | null> {
  const burns = await findBurns(s, run);
  if (isFailure(burns)) return burns;
  const latest = burns.latest;
  if (!latest || !IN_QUEUE.includes(latest.status)) return null;
  const asked = await askAboutRun(door, latest.engine_run_id);
  if (!asked.ok) {
    const failure = doorFailure(asked.error, 'view');
    return failure.key === 'clips.err.notFound' ? null : failure;
  }
  return IN_QUEUE.includes(asked.value.status) ? fail('hooks.err.alreadyBurning') : null;
}

/** Each story's line to burn, in the order the run made them. */
function linesToBurn(given: z.infer<typeof linesGiven>, style: 'highlights' | 'passage', made: readonly number[]): BurnLine[] {
  const byStory = new Map(given.map((line) => [line.n, line]));
  return made.map((n) => {
    const line = byStory.get(n);
    const language = line?.language ?? 'ar';
    return { n, hook: line ? (burnableHook(line.hook) ?? '') : '', destination: destinationOf(placeOf(style, n, made), language) };
  });
}

/** Burn a stories run's hook lines into its stories, on the engine's server. */
export async function burnHooks(runId: unknown, lines: unknown): Promise<ActionResult<{ hooksRunId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  const given = linesGiven.safeParse(lines);
  if (!given.success) return fail('hooks.err.lines');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const asked = readRunRequest(run.request);
  if (!asked || formatOf(asked) !== 'stories' || !run.install_id) return fail('hooks.err.notStories');

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  // a server older than stories made clips: there are no stories to burn a line into
  if (view.value.status !== 'succeeded' || view.value.format !== 'stories' || view.value.clips.length === 0) return fail('hooks.err.notStories');

  const queued = await burnInQueue(s, opened.door, run);
  if (queued) return queued;

  const burn = linesToBurn(given.data, asked.style ?? DEFAULT_STORY_STYLE, view.value.clips.map((clip) => clip.n));
  const started = await askToBurn(opened.door, run.engine_run_id, burn);
  if (!started.ok) return doorFailure(started.error, 'start');

  const request = buildHooksRequest(run.id, burn.map((line) => ({ written: line.hook !== '' })));
  const kept = await keepRun(s, { id: run.install_id, connection_id: run.connection_id }, started.value.runId, request);
  if (isFailure(kept)) return kept;
  await publishLive(s.orgId, 'runs');
  revalidatePath('/runs');
  revalidatePath('/workflows');
  return ok({ hooksRunId: kept.id });
}
