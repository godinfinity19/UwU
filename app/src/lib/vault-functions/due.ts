import 'server-only'

import { z } from 'zod'

import { createSupabaseAdminClient } from '@/lib/supabase/admin'

import { VaultUnread } from './door-store'
import { KEPT_ANSWER_MS, type Address } from './ledger'
import type { DueCalls, Waiting } from './reconcile'

/**
 * The calls a minute has something to do with, read across every organization through the partial indexes of 0055
 * (`vault_invocations_open`, `vault_invocations_kept`), oldest first and a bounded number of each.
 */

const CALLS_A_MINUTE = 20
const ANSWERS_A_MINUTE = 50

const rows = z.array(z.object({ org_id: z.string(), consumer_id: z.string(), request_id: z.string() }))
const waitingRows = z.array(rows.element.extend({ function_id: z.string() }))

const addressOf = (row: z.infer<typeof rows.element>): Address => ({ org: row.org_id, consumer: row.consumer_id, requestId: row.request_id })

function read(table: string, { data, error }: { data: unknown; error: { code?: string } | null }): Address[] {
  if (error) throw new VaultUnread(`${table}: ${error.code ?? ''}`)
  return rows.parse(data).map(addressOf)
}

const COLUMNS = 'org_id, consumer_id, request_id'

export function vaultDue(nowMs: number): DueCalls {
  const now = new Date(nowMs).toISOString()
  const keptSince = new Date(nowMs - KEPT_ANSWER_MS).toISOString()
  return {
    async releasable(functions) {
      const admin = createSupabaseAdminClient()
      // nosemgrep: no-admin-client-query-without-org-filter — the minute's step works for every organization; each call is then moved under its own address
      const found = await admin.from('vault_invocations').select(COLUMNS).in('state', ['running', 'unresolved']).in('function_id', [...functions]).lte('expires_at', now).order('expires_at').limit(CALLS_A_MINUTE)
      return read('vault_invocations', found)
    },
    async running() {
      const admin = createSupabaseAdminClient()
      // nosemgrep: no-admin-client-query-without-org-filter — the minute's step works for every organization; each call is then moved under its own address
      const found = await admin.from('vault_invocations').select(COLUMNS).eq('state', 'running').lte('expires_at', now).order('expires_at').limit(CALLS_A_MINUTE)
      return read('vault_invocations', found)
    },
    async tellWaiting(functions): Promise<Waiting[]> {
      const admin = createSupabaseAdminClient()
      const { data, error } = await admin.rpc('vault_tell_waiting', { p_releasable: functions, p_limit: CALLS_A_MINUTE })
      if (error) throw new VaultUnread(`vault_tell_waiting: ${error.code ?? ''}`)
      return waitingRows.parse(data).map((row) => ({ ...addressOf(row), fn: row.function_id }))
    },
    async forgettable() {
      const admin = createSupabaseAdminClient()
      // nosemgrep: no-admin-client-query-without-org-filter — the minute's step works for every organization; each answer is then emptied under its own address
      const found = await admin.from('vault_invocations').select(COLUMNS).eq('state', 'settled').lte('ended_at', keptSince).order('ended_at').limit(ANSWERS_A_MINUTE)
      return read('vault_invocations', found)
    },
  }
}
