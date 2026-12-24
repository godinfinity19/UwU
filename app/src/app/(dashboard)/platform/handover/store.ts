import 'server-only'

import { createSupabaseAdminClient } from '@/lib/supabase/admin'

/** The vault row that carries the sealed settings, and is the mark that they were handed over. */
const ROW_KEY = 'handover.sealed_settings'

/** Postgres' code for a row that its unique key refused. */
const UNIQUE_VIOLATION = '23505'

export type Kept = 'kept' | 'already' | 'failed'

export type KeepOptions = {
  readonly orgId: string
  readonly text: string
  /** the administrator who pressed */
  readonly by: string
}

/**
 * Write the sealed settings down once: an insert, never an upsert. A row under any organization refuses the next, so it
 * is looked for first; the unique key of organization and name refuses a second press that slips between the two.
 */
export async function keepOnce({ orgId, text, by }: KeepOptions): Promise<Kept> {
  const admin = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the mark is the installation's: a row under any organization refuses
  const { data, error } = await admin.from('org_secrets').select('org_id').eq('key', ROW_KEY).limit(1)
  if (error) return 'failed'
  if (data.length > 0) return 'already'

  const written = await admin.from('org_secrets').insert({ org_id: orgId, key: ROW_KEY, value_ciphertext: text, meta: { by } })
  if (!written.error) return 'kept'
  return written.error.code === UNIQUE_VIOLATION ? 'already' : 'failed'
}
