import 'server-only'

import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { IDEMPOTENT } from '@/lib/supabase/fetch'

import { VaultUnread, type VaultDoors } from './door-store'

/**
 * The two doors of 0055 on the project's database, as the server. Only the read is marked to be asked again: a write
 * that is lost is decided again from what stands.
 */
export const supabaseDoors: VaultDoors = {
  async view({ org, consumer, requestId }) {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .rpc('vault_view', { p_org: org, p_consumer: consumer, p_request: requestId })
      .setHeader(IDEMPOTENT.header, IDEMPOTENT.value)
    if (error) throw new VaultUnread(`vault_view: ${error.code ?? ''}`)
    return data
  },
  async write({ org, consumer }, revision, call) {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.rpc('vault_write', { p_org: org, p_consumer: consumer, p_seen: revision, p_record: call })
    if (error) throw new VaultUnread(`vault_write: ${error.code ?? ''}`)
    return data
  },
}
