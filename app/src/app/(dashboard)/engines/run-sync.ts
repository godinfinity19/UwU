import 'server-only';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

import { engineFailure, type Reached, type Session } from './access';

/** The most runs one sync reads from an engine. */
const RUN_SYNC_LIMIT = 50;

/** What a sync did: how many runs it read, whether the database took any write, and what stopped it, or null. */
export type RunSync = { readonly landed: boolean; readonly runs: number; readonly failed: Failure | null };

const nothingWritten = (failed: Failure): RunSync => ({ landed: false, runs: 0, failed });

/**
 * One engine's latest runs, kept in `workflow_runs`. A sync read twice writes each run once: (connection,
 * engine_run_id) is unique. Reads go through the person's own client, writes through the service role.
 */
export async function syncRuns(s: Session, { row, adapter, creds }: Reached): Promise<RunSync> {
  const runs = await adapter.listRuns(creds, { limit: RUN_SYNC_LIMIT });
  if (!runs.ok) return nothingWritten(engineFailure(runs.error));

  const { data: installs, error: installsError } = await s.supabase
    .from('workflow_installs')
    .select('id, engine_workflow_id')
    .eq('org_id', s.orgId)
    .eq('connection_id', row.id);
  // a run synced without its install would lose the link it has
  if (installsError) return nothingWritten(readFailed('runs sync', 'workflow_installs', installsError));
  const installByWorkflow = new Map(
    (installs ?? []).flatMap((i) => (i.engine_workflow_id ? [[i.engine_workflow_id, i.id] as const] : [])),
  );

  const syncedAt = new Date().toISOString();
  const rows: SyncedRun[] = runs.value.map((r) => ({
    org_id: s.orgId,
    connection_id: row.id,
    install_id: installByWorkflow.get(r.workflowId) ?? null,
    engine_run_id: r.id,
    engine_workflow_id: r.workflowId,
    workflow_name: r.workflowName,
    status: r.status,
    started_at: r.startedAt,
    finished_at: r.finishedAt,
    error: r.error ? oneLine(r.error) : null,
    synced_at: syncedAt,
  }));

  // The runs already kept decide what the engine's word may replace (`planSync`). Without them that guard has
  // nothing to stand on, so a read that fails writes nothing; a database that has not run 0019 answers it
  // with 42703 (ISSUES §3).
  const { data: stored, error: storedError } = rows.length
    ? await s.supabase
        .from('workflow_runs')
        .select('engine_run_id, finished_at, progress')
        .eq('org_id', s.orgId)
        .eq('connection_id', row.id)
        .in('engine_run_id', rows.map((r) => r.engine_run_id))
    : { data: [], error: null };
  if (storedError) return nothingWritten(readFailed('runs sync', 'workflow_runs', storedError));

  const written = await writeSync(s.orgId, row.id, planSync(rows, stored ?? []));
  return { landed: written.landed, runs: rows.length, failed: written.failed ? saveFailed(written.failed) : null };
}

/** A run as a sync writes it: the engine's view of it, for this organization and connection. */
type SyncedRun = Omit<WorkflowRunRow, 'id' | 'progress'>;

/** What a sync read of a run it already keeps. */
type StoredRun = Pick<WorkflowRunRow, 'engine_run_id' | 'finished_at' | 'progress'>;

/** The runs a sync writes, by how each is written. */
type SyncPlan = { readonly ended: SyncedRun[]; readonly added: SyncedRun[]; readonly refreshed: SyncedRun[] };

/**
 * What the engine says of a run that has not ended never replaces a run that has ended, or one whose workflow
 * reports for itself (ADR-098). The engine holds such a run as "waiting" while the media service works it, and a
 * sync in that time would take a running or a failed run back to queued. The engine's word that a run has ended
 * is always taken; a run it says has not ended is added when it is new, and refreshed only while nothing settled it.
 */
function planSync(rows: SyncedRun[], stored: readonly StoredRun[]): SyncPlan {
  const kept = new Map(stored.map((run) => [run.engine_run_id, run]));
  const open = rows.filter((r) => !r.finished_at);
  return {
    ended: rows.filter((r) => r.finished_at),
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
 * refreshes go together after both, so one refused refresh does not stop the others. What was written stays, and
 * `failed` is the first refusal in that order, not in time.
 */
async function writeSync(orgId: string, connectionId: string, plan: SyncPlan): Promise<SyncWrite> {
  const db = createSupabaseAdminClient();
  const onConflict = 'connection_id,engine_run_id';
  const answers: WriteAnswer[] = [];
  const failed = (): WriteAnswer['error'] => answers.find((answer) => answer.error)?.error ?? null;
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
  if (plan.ended.length) answers.push(await db.from('workflow_runs').upsert(plan.ended, { onConflict }));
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
  return { landed: answers.some((answer) => !answer.error), failed: failed() };
}
