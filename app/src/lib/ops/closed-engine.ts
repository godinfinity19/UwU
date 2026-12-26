import 'server-only';

import { fail, readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * ── Whether the inside of an engine is closed to its customer (ADR-080) ──
 *
 * On a server the company manages, a customer sees settings, status and insights, never the inside of a workflow. On
 * an engine of their own they see its steps (ADR-075), and on a server the company handed them everything is theirs.
 * Asked with the service role, for one organisation, before a workflow is read off its engine. An answer that cannot
 * be had keeps it closed.
 */

/** The connection of an organisation, as a page names it. */
export type EngineOf = { readonly orgId: string; readonly connectionId: string };

/** The stages in which the server is its customer's: in every other one the company holds it, or is still handing it over. */
const CUSTOMERS_OWN: ReadonlySet<string> = new Set(['self_managed', 'restore_approved']);

/**
 * Why the inside of this engine may not be shown, or null when it is the customer's to see: closed while any server
 * behind the connection is the company's. A server the journal does not hold yet is one, since every one starts managed.
 */
export async function closedInside({ orgId, connectionId }: EngineOf): Promise<Failure | null> {
  const admin = createSupabaseAdminClient();
  const { data: servers, error } = await admin
    .from('managed_servers')
    .select('id')
    .eq('org_id', orgId)
    .eq('connection_id', connectionId)
    .neq('status', 'retired');
  if (error) return readFailed('ops', 'managed_servers', error);
  if (servers.length === 0) return null;

  const ids = servers.map((server) => server.id);
  const { data: held, error: unread } = await admin.from('ops_allocations').select('server_id, stage').eq('org_id', orgId).in('server_id', ids);
  if (unread) return readFailed('ops', 'ops_allocations', unread);
  const customers = new Set(held.filter((row) => CUSTOMERS_OWN.has(row.stage)).map((row) => row.server_id));
  return ids.every((id) => customers.has(id)) ? null : fail('wf.view.closed');
}
