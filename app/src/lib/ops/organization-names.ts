import 'server-only';

import { readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** The names of the organisations whose servers an operator is shown, by their ids; one that is gone has none. */
export async function organizationNames(ids: readonly string[]): Promise<ReadonlyMap<string, string> | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page; the organisations named, by their ids
  const { data, error } = await admin.from('organizations').select('id, name').in('id', [...new Set(ids)]);
  return error ? readFailed('ops', 'organizations', error) : new Map(data.map(({ id, name }) => [id, name]));
}
