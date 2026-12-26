'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { burnableHook, destinationOf, HOOK_LANGUAGES } from '@/lib/editor/story-hook';
import { tookNothing } from '@/lib/engines/port';
import { publishLive } from '@/lib/live/publish';
import { startFenced } from '@/lib/ops/start-fence';
import { askAboutRun, askToBurn, type BurnLine, type ClipFacts, type Door } from '@/lib/templates/content-repost/engine';
import { buildHooksRequest, hookSourceOf, placeOf, type HookSource } from '@/lib/templates/content-repost/hooks';
import { CLIPS_PER_RUN_MAX } from '@/lib/templates/content-repost/limits';
import { formatOf, readRunRequest } from '@/lib/templates/content-repost/request';
import { startKey } from '@/lib/templates/content-repost/start-key';
import type { WorkflowRunRow } from '@/types/db';

import { session, type Session } from '@/lib/org/session';

import { doorFailure, findBurns, findClipsRun, openDoor } from './clips-access';
import { keepRun } from './keep-run';

/**
 * ── A run's hook lines, burned on the customer's server (ADR-141 #3, ADR-152) ──
 *
 * The page asks the writer for each clip's line (`editor-actions.ts` `writeHook`) and hands the lines here; this
 * action starts the burn, a run of its own on the engine's server (`askToBurn`), and keeps it beside the clips or
 * stories it burns (`hooks.ts`). Every clip the run made gets a line: the one the page handed, as the room would
 * burn it (`burnableHook`, checked again here where no client can skip it), or the plain line, and the room's own
 * words for where the viewer goes are made here from the clip's place, never taken from the page. The one exception
 * is a clip whose render already drew its line (ADR-166): it is given none, so it never carries two. No word of a
 * line is kept in the workspace (ADR-138): only how many the writer wrote.
 *
 * `workflows.manage`, as a start asks: a burn is a run on the customer's server.
 */

/** A line as a page hands it: a clip's number, the writer's words or none, and the language they are in. */
const linesGiven = z
  .array(z.object({ n: z.number().int().min(1).max(CLIPS_PER_RUN_MAX), hook: z.string().max(400).nullable(), language: z.enum(HOOK_LANGUAGES) }))
  .max(CLIPS_PER_RUN_MAX);

/** The statuses of a burn that still holds the media service's queue. */
const IN_QUEUE: readonly string[] = ['queued', 'running'];

/**
 * A second burn of a run while one waits or works is refused: the same clips would be burned twice. The kept row
 * is a claim and the engine is the truth, as a second start of a video is judged (`clips-actions.ts`).
 */
async function burnInQueue(door: Door, latest: WorkflowRunRow | null): Promise<Failure | null> {
  if (!latest || !IN_QUEUE.includes(latest.status)) return null;
  const asked = await askAboutRun(door, latest.engine_run_id);
  if (!asked.ok) {
    const failure = doorFailure(asked.error, 'view');
    return failure.key === 'clips.err.notFound' ? null : failure;
  }
  return IN_QUEUE.includes(asked.value.status) ? fail('hooks.err.alreadyBurning') : null;
}

/**
 * Each clip's line to burn, in the order the run made them, with its length for the burn's plan. A clip its render
 * drew gets none, whatever the page sent for it; places are still counted among all the clips the run made.
 */
function linesToBurn(given: z.infer<typeof linesGiven>, source: HookSource, made: readonly ClipFacts[]): BurnLine[] {
  const byClip = new Map(given.map((line) => [line.n, line]));
  const numbers = made.map((clip) => clip.n);
  return made.filter((clip) => clip.hooked !== true).map(({ n, seconds }) => {
    const line = byClip.get(n);
    const language = line?.language ?? 'ar';
    return { n, hook: line ? (burnableHook(line.hook) ?? '') : '', destination: destinationOf(placeOf(source, n, numbers), language), seconds };
  });
}

/**
 * Burn a run's hook lines into its clips or stories, on the engine's server. A run burns what it was asked to make
 * and what its server says it made, the same: a server older than stories made clips of a stories run, and those are
 * never burned as stories.
 */
export async function burnHooks(runId: unknown, lines: unknown): Promise<ActionResult<{ hooksRunId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  const given = linesGiven.safeParse(lines);
  if (!given.success) return fail('hooks.err.lines');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const asked = readRunRequest(run.request);
  if (!asked || !run.install_id) return fail('hooks.err.nothingToBurn');

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  // a server older than stories says nothing of what it made, and makes clips
  const made = view.value.format ?? 'clips';
  if (view.value.status !== 'succeeded' || made !== formatOf(asked) || view.value.clips.length === 0) return fail('hooks.err.nothingToBurn');

  const burns = await findBurns(s, run);
  if (isFailure(burns)) return burns;
  const queued = await burnInQueue(opened.door, burns.latest);
  if (queued) return queued;

  const burn = linesToBurn(given.data, hookSourceOf(asked), [...view.value.clips].sort((a, b) => a.n - b.n));
  if (burn.length === 0) return fail('hooks.err.nothingToBurn');
  const request = buildHooksRequest(run.id, burn.map((line) => ({ written: line.hook !== '' })));
  const install = { id: run.install_id, connection_id: run.connection_id };
  // the burn after the last one known of this run: a press whose answer was lost is the same burn when it is pressed
  // again, whatever its lines, which are written anew at each press (ADR-202)
  const key = startKey('page', s.orgId, run.connection_id, 'burn', run.id, burns.latest?.id ?? null);
  const kept = await startFenced({ orgId: s.orgId, connectionId: run.connection_id, kind: 'run' }, async () => {
    const started = await askToBurn(opened.door, key, run.engine_run_id, burn);
    if (!started.ok) return { answer: doorFailure(started.error, 'start'), known: tookNothing(started.error) };
    const row = await keepRun(s, install, started.value.runId, request);
    return { answer: row, known: !isFailure(row) };
  });
  if (isFailure(kept)) return kept;
  await publishLive(s.orgId, 'runs');
  revalidatePath('/runs');
  revalidatePath('/workflows');
  return ok({ hooksRunId: kept.id });
}
