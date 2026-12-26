import 'server-only';

import { isFailure } from '@/lib/action-result';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { openConnectionDoor } from '@/lib/publishing/run-door';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { askAboutRun } from '@/lib/templates/content-repost/engine';
import { isInQueue, keepRunView } from '@/lib/templates/content-repost/run-view';
import type { WorkflowRunRow } from '@/types/db';

import { keepRunState } from './keep-state';

/**
 * ── The runs nobody watches ──
 *
 * A run's row learns where the run stands from a page that follows it, or from the automation whose job it is. One
 * started from a page that was then closed has neither, and its row went on saying `running` after its clips were made
 * (BUG-123). So the Worker's minute asks each engine about such runs of ours, beside its health check, and keeps the
 * answer as a page's read keeps it.
 */

/** A run heard of this lately is not asked about: a minute and a half, so each is asked every other minute. */
export const HEARD_LATELY_MS = 90_000;
/** A run nobody has heard of for this long is asked about no more: its engine no longer knows it. */
export const LEFT_ALONE_MS = 7 * 24 * 60 * 60_000;
/** The most runs one batch of engines is asked about in one minute; the others have their turn in the next ones. */
export const ASKED_A_MINUTE = 9;
/** The most open runs of one batch that take turns. */
const OPEN_RUNS_READ = 200;

/** `unheard`: the engine did not answer, or its door does not open; the row stays as it was. */
type Settled = 'ended' | 'open' | 'unheard';

/** The connections among these that answered their last health check: a stopped engine is not asked about its runs. */
async function answering(connectionIds: readonly string[]): Promise<string[]> {
  const db = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — one batch of the installation-wide sweep of ADR-091 rule 5, by id; it reads ids only
  const { data, error } = await db.from('engine_connections').select('id').in('id', [...connectionIds]).eq('status', 'connected');
  if (error) throw error;
  return (data ?? []).map(({ id }) => id);
}

/** The open runs this product started on these engines that nobody has heard of lately, in an order that holds still. */
async function unwatchedRuns(connectionIds: readonly string[], nowMs: number): Promise<WorkflowRunRow[]> {
  const db = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — one batch of the installation-wide sweep, by connection; each door and each write below is scoped by the row's own org_id
  const { data, error } = await db
    .from('workflow_runs')
    .select('*')
    .in('connection_id', [...connectionIds])
    .in('status', ['queued', 'running'])
    .is('finished_at', null)
    .not('request', 'is', null)
    .lt('synced_at', new Date(nowMs - HEARD_LATELY_MS).toISOString())
    .gt('synced_at', new Date(nowMs - LEFT_ALONE_MS).toISOString())
    .order('id')
    .limit(OPEN_RUNS_READ);
  if (error) throw error;
  return (data ?? []) as WorkflowRunRow[];
}

/** This minute's turn: the next few of the runs, round and round, so one that never answers holds up no other. */
function turnOf<T>(runs: readonly T[], nowMs: number): T[] {
  if (runs.length <= ASKED_A_MINUTE) return [...runs];
  const first = (Math.floor(nowMs / 60_000) * ASKED_A_MINUTE) % runs.length;
  return [...runs.slice(first), ...runs.slice(0, first)].slice(0, ASKED_A_MINUTE);
}

async function settleOne(run: WorkflowRunRow): Promise<Settled> {
  if (!run.connection_id) return 'unheard';
  const door = await openConnectionDoor(run.org_id, run.connection_id);
  if (isFailure(door)) return 'unheard';
  const view = await askAboutRun(door, run.engine_run_id);
  if (!view.ok) return 'unheard';

  // where it stands is where the row says: only that it was heard of is new, and no page needs to be told
  if (isInQueue(view.value.status) && view.value.status === run.status) await keepRunState(run.org_id, run.id, view.value);
  else await keepRunView(run.org_id, run, view.value);
  return isInQueue(view.value.status) ? 'open' : 'ended';
}

/**
 * Ask these engines about the runs of ours nobody watches, and keep what they say. Throws only when the runs cannot be
 * read; one that cannot be settled is told of, and the rest carry on.
 */
export async function settleOpenRuns(connectionIds: readonly string[], nowMs: number): Promise<Record<Settled, number>> {
  const counts: Record<Settled, number> = { ended: 0, open: 0, unheard: 0 };
  const engines = await answering(connectionIds);
  if (engines.length === 0) return counts;

  const settled = await inLanes(turnOf(await unwatchedRuns(engines, nowMs), nowMs), LANE_WIDTH, async (run): Promise<Settled> => {
    try {
      return await settleOne(run);
    } catch (failure) {
      reportServerTrouble('minute.failed', `[runs] settling run ${run.id} failed`, 'error', { lane: 'runs', op: 'settle' }, { cause: failure });
      return 'unheard';
    }
  });
  for (const outcome of settled) counts[outcome] += 1;
  return counts;
}
