import 'server-only';

import { isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import type { EngineRunSummary } from '@/lib/engines';
import { engineLine } from '@/lib/engines/log-line';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

import { engineFailure, type Reached } from '@/lib/engines/access';
import { type Session } from '@/lib/org/session';

/** The most runs one sync reads from an engine. */
const RUN_SYNC_LIMIT = 50;
/** The most runs one sync asks an engine about by their ids: the list answers for the rest. */
const ASKED_BY_ID_MAX = 10;

/** What a sync did: how many runs it read, whether the database took any write, and what stopped it, or null. */
export type RunSync = { readonly landed: boolean; readonly runs: number; readonly failed: Failure | null };

const nothingWritten = (failed: Failure): RunSync => ({ landed: false, runs: 0, failed });

/**
 * One engine's latest runs, kept in `workflow_runs`, and the end of the runs kept open that its list no longer holds.
 * A sync read twice writes each run once: (connection, engine_run_id) is unique. Reads go through the person's own
 * client, writes through the service role.
 */
export async function syncRuns(s: Session, reached: Reached): Promise<RunSync> {
  const { row, adapter, creds } = reached;
  const listed = await adapter.listRuns(creds, { limit: RUN_SYNC_LIMIT });
  if (!listed.ok) return nothingWritten(engineFailure(listed.error));

  const installs = await installsByWorkflow(s, row.id);
  if (isFailure(installs)) return nothingWritten(installs);
  const left = await leftOpen(s, reached, new Set(listed.value.map((r) => r.id)));
  if (isFailure(left)) return nothingWritten(left);

  const syncedAt = new Date().toISOString();
  const rows: SyncedRun[] = [...listed.value, ...left.found].map((r) => ({
    org_id: s.orgId,
    connection_id: row.id,
    install_id: installs.get(r.workflowId) ?? null,
    engine_run_id: r.id,
    engine_workflow_id: r.workflowId,
    workflow_name: r.workflowName,
    status: r.status,
    started_at: r.startedAt,
    finished_at: r.finishedAt,
    ...reasonOf(r),
    synced_at: syncedAt,
  }));
  const stored = await storedRuns(s, row.id, rows);
  if (isFailure(stored)) return nothingWritten(stored);

  const written = await writeSync(s.orgId, row.id, { ...planSync(rows, stored), gone: left.gone });
  return { landed: written.landed, runs: rows.length, failed: written.failed ? saveFailed(written.failed) : null };
}

/**
 * The reason a run's row is written with. Where the engine gives none, as n8n's list never does, the column is left
 * out and keeps what it holds; a run that succeeded has no reason to keep.
 */
function reasonOf(run: EngineRunSummary): { readonly error?: string | null } {
  if (run.error) return { error: oneLine(run.error) };
  return run.status === 'succeeded' ? { error: null } : {};
}

/** The installs of a connection by their workflow at the engine. A run synced without its install would lose the link it has. */
async function installsByWorkflow(s: Session, connectionId: string): Promise<ReadonlyMap<string, string> | Failure> {
  const { data, error } = await s.supabase.from('workflow_installs').select('id, engine_workflow_id').eq('org_id', s.orgId).eq('connection_id', connectionId).neq('status', 'removed');
  if (error) return readFailed('runs sync', 'workflow_installs', error);
  return new Map((data ?? []).flatMap((i) => (i.engine_workflow_id ? [[i.engine_workflow_id, i.id] as const] : [])));
}

/** The runs left open that the engine's list does not hold: those it still knows, and the ids it keeps nothing of. */
type LeftOpen = { readonly found: EngineRunSummary[]; readonly gone: string[] };

/**
 * What became of the runs kept open here that the engine's list no longer holds, asked for by their ids. The list
 * holds the latest runs alone, and an engine told to keep none of its successes deletes a run as it succeeds, so
 * without the question a run seen at work would stay "running" here for good.
 *
 * The one heard of longest ago goes first, so a sync that leaves some reaches them next time. A run the engine keeps
 * nothing of leaves our page as it left the engine's; one started from here stays, since its own report ends it. No
 * answer changes nothing.
 */
async function leftOpen(s: Session, { row, adapter, creds }: Reached, listed: ReadonlySet<string>): Promise<LeftOpen | Failure> {
  const { data, error } = await s.supabase
    .from('workflow_runs')
    .select('engine_run_id, workflow_name, request')
    .eq('org_id', s.orgId)
    .eq('connection_id', row.id)
    .in('status', ['queued', 'running'])
    .is('finished_at', null)
    .is('progress', null)
    .order('synced_at', { ascending: true })
    .limit(RUN_SYNC_LIMIT);
  if (error) return readFailed('runs sync', 'workflow_runs', error);

  const left: LeftOpen = { found: [], gone: [] };
  const missing = (data ?? []).filter((run) => !listed.has(run.engine_run_id)).slice(0, ASKED_BY_ID_MAX);
  await inLanes(missing, LANE_WIDTH, async (run) => {
    const answer = await adapter.findRun(creds, run.engine_run_id);
    if (!answer.ok) console.warn(`[engines] a run left open was not read: ${engineLine(answer.error)}`);
    else if (answer.value) left.found.push({ ...answer.value, workflowName: run.workflow_name });
    else if (!run.request) left.gone.push(run.engine_run_id);
  });
  return left;
}

/**
 * The runs of a sync that are kept already: they decide what the engine's word may replace (`planSync`). Without them
 * that guard has nothing to stand on, so a read that fails writes nothing; a database that has not run 0019 answers it
 * with 42703 (ISSUES §3).
 */
async function storedRuns(s: Session, connectionId: string, rows: readonly SyncedRun[]): Promise<StoredRun[] | Failure> {
  if (rows.length === 0) return [];
  const { data, error } = await s.supabase
    .from('workflow_runs')
    .select('engine_run_id, status, finished_at, progress')
    .eq('org_id', s.orgId)
    .eq('connection_id', connectionId)
    .in('engine_run_id', rows.map((r) => r.engine_run_id));
  if (error) return readFailed('runs sync', 'workflow_runs', error);
  return data ?? [];
}

/** A run as a sync writes it: the engine's view of it, for this organization and connection. */
type SyncedRun = Omit<WorkflowRunRow, 'id' | 'progress' | 'error'> & { readonly error?: string | null };

/** What a sync read of a run it already keeps. */
type StoredRun = Pick<WorkflowRunRow, 'engine_run_id' | 'status' | 'finished_at' | 'progress'>;

/** The runs a sync writes, by how each is written, and the ids of those it removes. */
type SyncPlan = { readonly ended: SyncedRun[]; readonly added: SyncedRun[]; readonly refreshed: SyncedRun[]; readonly gone: string[] };

/**
 * What the engine says of a run that has not ended never replaces a run that has ended, or one whose workflow
 * reports for itself (ADR-098). The engine holds such a run as "waiting" while the media service works it, and a
 * sync in that time would take a running or a failed run back to queued. The engine's word that a run has ended
 * is taken, except over a run that was cancelled here: its workflow stops as an error, which the engine lists as a
 * failure. A run it says has not ended is added when it is new, and refreshed only while nothing settled it.
 */
function planSync(rows: SyncedRun[], stored: readonly StoredRun[]): Omit<SyncPlan, 'gone'> {
  const kept = new Map(stored.map((run) => [run.engine_run_id, run]));
  const open = rows.filter((r) => !r.finished_at);
  return {
    ended: rows.filter((r) => r.finished_at && kept.get(r.engine_run_id)?.status !== 'cancelled'),
    added: open.filter((r) => !kept.has(r.engine_run_id)),
    refreshed: open.filter((r) => {
      const run = kept.get(r.engine_run_id);
      return run !== undefined && !run.finished_at && !run.progress;
    }),
  };
}

/** What a database answered one of a sync's writes. */
type WriteAnswer = { readonly error: { readonly message: string } | null };

/**
 * What a sync's writes did. `landed` is whether the database accepted any of them; one it accepted may have
 * changed no row (a guard that matched none, a duplicate left alone), which costs the open pages one refresh.
 * `failed` is the first that was refused, or null.
 */
type SyncWrite = { readonly landed: boolean; readonly failed: WriteAnswer['error'] };

/**
 * Write a sync's plan with each guard in the write itself, so a run event that lands between the sync's read and
 * this write wins: a new run is added only if no event stored it first, and a kept one is refreshed only while no
 * event has ended it or reported for it. PostgREST upserts carry no condition, hence one guarded update for each
 * run the engine still holds open. The ended runs go first and the added ones only if those were taken; the
 * refreshes go together after both, so one refused refresh does not stop the others, and the removals go last, each
 * only while its run is as the sync read it. What was written stays, and `failed` is the first refusal in that order,
 * not in time.
 */
async function writeSync(orgId: string, connectionId: string, plan: SyncPlan): Promise<SyncWrite> {
  const db = createSupabaseAdminClient();
  const onConflict = 'connection_id,engine_run_id';
  const answers: WriteAnswer[] = [];
  const failed = (): WriteAnswer['error'] => answers.find((answer) => answer.error)?.error ?? null;
  // PostgREST writes null into a column some rows of a batch name and others do not, so the two go apart (`reasonOf`)
  for (const batch of [plan.ended.filter((run) => 'error' in run), plan.ended.filter((run) => !('error' in run))]) {
    // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
    if (batch.length && !failed()) answers.push(await db.from('workflow_runs').upsert(batch, { onConflict }));
  }
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
  if (plan.added.length && !failed()) answers.push(await db.from('workflow_runs').upsert(plan.added, { onConflict, ignoreDuplicates: true }));
  if (!failed()) {
    const refreshed = await Promise.all(
      plan.refreshed.map((run) =>
        db
          .from('workflow_runs')
          .update(run)
          .eq('org_id', orgId)
          .eq('connection_id', connectionId)
          .eq('engine_run_id', run.engine_run_id)
          .is('finished_at', null)
          .is('progress', null),
      ),
    );
    answers.push(...refreshed);
  }
  if (plan.gone.length && !failed()) {
    answers.push(
      await db
        .from('workflow_runs')
        .delete()
        .eq('org_id', orgId)
        .eq('connection_id', connectionId)
        .in('engine_run_id', plan.gone)
        .is('finished_at', null)
        .is('progress', null)
        .is('request', null),
    );
  }
  return { landed: answers.some((answer) => !answer.error), failed: failed() };
}
