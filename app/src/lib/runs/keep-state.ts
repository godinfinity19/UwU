import 'server-only';

import type { RunProgress } from '@/lib/progress/model';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { RunView } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';

/** How a run stands, as its engine said it. */
export type RunSaid = Pick<RunView, 'status' | 'finishedAt' | 'error'>;

/** A report to keep with it, over the stored one of this number (null: over none). */
export type KeptReport = { readonly value: RunProgress; readonly over: number | null };

const STORED_SEQ = 'progress->seq';

/**
 * Keep on a run's row what its engine said of it, for a page's read and for the Worker's minute alike. An answer
 * without an end never covers an end kept while the engine was asked, and a report is written only over the one
 * that was read. True when the row took it; false when it had moved on, or the write was refused (logged).
 */
export async function keepRunState(orgId: string, runId: string, said: RunSaid, report?: KeptReport): Promise<boolean> {
  const values = {
    status: said.status,
    finished_at: said.finishedAt,
    error: said.error === null ? null : oneLine(said.error),
    synced_at: new Date().toISOString(),
    ...(report ? { progress: report.value } : {}),
  };
  const db = createSupabaseAdminClient();
  let update = db.from('workflow_runs').update(values, { count: 'exact' }).eq('org_id', orgId).eq('id', runId);
  if (!said.finishedAt) update = update.is('finished_at', null);
  if (report) update = report.over === null ? update.is(STORED_SEQ, null) : update.filter(STORED_SEQ, 'eq', report.over);
  const { error, count } = await update;
  if (error) console.warn(`[runs] keeping what the engine said of a run failed: ${error.code ?? ''} ${error.message}`);
  return !error && Boolean(count);
}
