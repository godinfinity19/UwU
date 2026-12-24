import 'server-only';

import { fail, isFailure, saveFailed, type Failure } from '@/lib/action-result';
import { letLeavingCoversGo } from '@/lib/publishing/kept-covers';
import { unendedOfConnection } from '@/lib/publishing/publications';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * One engine connection of the organisation removed, and through the cascade its installs, its synced runs and their
 * publications. A cover kept for a publication that had not ended is not a row that could follow: which of them wait
 * is read first, and their covers are let go once the connection is gone (ADR-151). The caller has checked who may.
 */
export async function removeConnection(orgId: string, connectionId: string): Promise<true | Failure> {
  const waiting = await unendedOfConnection(orgId, connectionId);
  const db = createSupabaseAdminClient();
  const { error, count } = await db
    .from('engine_connections')
    .delete({ count: 'exact' })
    .eq('org_id', orgId)
    .eq('id', connectionId);
  if (error) return saveFailed(error);
  if (!count) return fail('err.notFound');
  await letLeavingCoversGo(orgId, isFailure(waiting) ? null : waiting, `engine connection ${connectionId}`);
  return true;
}
