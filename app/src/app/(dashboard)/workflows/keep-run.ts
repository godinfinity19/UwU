import 'server-only';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import { RUN_WORKFLOW_ID, RUN_WORKFLOW_NAME } from '@/lib/templates/content-repost/engine';
import type { HooksRequest } from '@/lib/templates/content-repost/hooks';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { WorkflowInstallRow, WorkflowRunRow } from '@/types/db';

import type { Session } from '../engines/access';

/** The install a run was started on: the row of it a start reads. */
export type InstallRef = Pick<WorkflowInstallRow, 'id' | 'connection_id'>;

/**
 * The run the engine started, kept for this organization with what it was asked to do: a clips or stories run's
 * request (`request.ts`), or a burn's of a stories run's hook lines (`hooks.ts`). Its own first report can reach us
 * before the engine's answer does (the media service reports the moment it accepts a run): then that report's row
 * is this run, its id is the answer, and it is given its request. A request that cannot be written there is logged
 * and costs the run nothing but its name.
 */
export async function keepRun(s: Session, install: InstallRef, engineRunId: string, request: RunRequest | HooksRequest): Promise<Pick<WorkflowRunRow, 'id'> | Failure> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const db = createSupabaseAdminClient();
  const { error } = await db.from('workflow_runs').insert({
    id,
    org_id: s.orgId,
    connection_id: install.connection_id,
    install_id: install.id,
    engine_run_id: engineRunId,
    engine_workflow_id: RUN_WORKFLOW_ID,
    workflow_name: RUN_WORKFLOW_NAME,
    status: 'running',
    started_at: now,
    synced_at: now,
    request,
  });
  if (!error) return { id };
  if (error.code !== UNIQUE_VIOLATION) return saveFailed(error);

  const { data: stored, error: storedError } = await s.supabase
    .from('workflow_runs')
    .select('id')
    .eq('org_id', s.orgId)
    .eq('connection_id', install.connection_id)
    .eq('engine_run_id', engineRunId)
    .maybeSingle();
  if (storedError) return readFailed('clips start', 'workflow_runs', storedError);
  if (!stored) return saveFailed(error);

  const { error: requestError } = await db.from('workflow_runs').update({ request }).eq('org_id', s.orgId).eq('id', stored.id);
  if (requestError) console.error('[clips] keeping what a run was asked to do failed:', requestError.code ?? '', requestError.message);
  return stored;
}
