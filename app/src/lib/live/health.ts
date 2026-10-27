import 'server-only'

import { decryptSecret } from '@/lib/crypto/encryption'
import { engineFor, isEngineId, type EngineProbe, type EngineResult } from '@/lib/engines'
import { engineFail } from '@/lib/engines/port'
import { probeRecord } from '@/lib/engines/probe-record'
import { assertPublicHttpUrl } from '@/lib/net/safe-url'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { EngineConnectionRow } from '@/types/db'

import { isCheckRecordDue } from './freshness'
import { publishLive } from './publish'

/**
 * The minute's health check (ADR-091 rule 5). Never in a room: a Cron Trigger
 * plans the sweep, a Queue carries it in batches, and a consumer asks each
 * engine whether it answers, writing and publishing what changed. An unchanged
 * answer is recorded once a quarter of an hour, with no publish, so a card can
 * say when the connection was last checked (W-40) at a few writes an hour.
 */

/** How many connections one queued message carries: one message per fifty keeps the Queue's bill in cents. */
export const HEALTH_BATCH_SIZE = 50

/** `confirmed`: the answer was unchanged, and its check was recorded because the last record was due. */
export type HealthOutcome = { id: string; result: 'unchanged' | 'confirmed' | 'changed' | 'skipped' | 'failed' }

type HealthRow = Pick<
  EngineConnectionRow,
  | 'id'
  | 'org_id'
  | 'engine'
  | 'base_url'
  | 'api_key_ciphertext'
  | 'status'
  | 'last_error'
  | 'workflow_count'
  | 'last_tested_at'
>

const HEALTH_COLUMNS =
  'id, org_id, engine, base_url, api_key_ciphertext, status, last_error, workflow_count, last_tested_at'

function inBatches<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = []
  for (let start = 0; start < items.length; start += size) batches.push(items.slice(start, start + size))
  return batches
}

/** Every connection's id, in batches: what the minute's cron hands the queue. */
export async function planHealthChecks(): Promise<string[][]> {
  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the installation-wide sweep of ADR-091 rule 5 reads ids only; each write it leads to is scoped by the row's own org_id
  const { data, error } = await db.from('engine_connections').select('id').order('id')
  if (error) throw error
  return inBatches(
    (data ?? []).map((row) => row.id),
    HEALTH_BATCH_SIZE,
  )
}

/**
 * Ask the engine, or null for an engine without an adapter. A stored address
 * that no longer passes the network check is answered here, never asked: the
 * key is not sent there, and the card says why (an address whose server is gone
 * stops resolving, which is how such a connection kept reading "connected").
 */
async function probeRow(row: HealthRow): Promise<EngineResult<EngineProbe> | null> {
  if (!isEngineId(row.engine)) return null
  const adapter = engineFor(row.engine)
  if (!adapter) return null
  const target = await assertPublicHttpUrl(row.base_url)
  if (!target.ok) return engineFail({ kind: 'refused', reason: target.reason })
  return adapter.probe({ baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_ciphertext) })
}

/**
 * An unchanged answer: record its check only when the last record is a quarter
 * of an hour old. Nothing a page shows changed, so no page is told; an open
 * page re-reads on its own after a quiet quarter of an hour (`LiveUpdates`).
 */
async function confirmIfDue(row: HealthRow, now: Date): Promise<HealthOutcome> {
  if (!isCheckRecordDue(row.last_tested_at, now.getTime())) return { id: row.id, result: 'unchanged' }
  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('engine_connections')
    .update({ last_tested_at: now.toISOString() })
    .eq('org_id', row.org_id)
    .eq('id', row.id)
  if (error) throw error
  return { id: row.id, result: 'confirmed' }
}

async function checkOne(row: HealthRow, now: Date): Promise<HealthOutcome> {
  const probe = await probeRow(row)
  if (!probe) return { id: row.id, result: 'skipped' }

  const next = probeRecord(probe, row.workflow_count, now)
  const unchanged =
    next.status === row.status && next.last_error === row.last_error && next.workflow_count === row.workflow_count
  if (unchanged) return confirmIfDue(row, now)

  const db = createSupabaseAdminClient()
  const { error } = await db.from('engine_connections').update(next).eq('org_id', row.org_id).eq('id', row.id)
  if (error) throw error
  await publishLive(row.org_id, 'connections')
  return { id: row.id, result: 'changed' }
}

/**
 * Check one batch. Throws only when the batch cannot be read, so the queue
 * retries it; a failure on one connection is logged and the rest carry on.
 */
export async function checkConnections(ids: readonly string[]): Promise<HealthOutcome[]> {
  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — one batch of the installation-wide sweep, by id; each write below is scoped by the row's own org_id
  const { data, error } = await db.from('engine_connections').select(HEALTH_COLUMNS).in('id', [...ids])
  if (error) throw error
  const rows = (data ?? []) as HealthRow[]
  const now = new Date()
  return Promise.all(
    rows.map(async (row) => {
      try {
        return await checkOne(row, now)
      } catch (failure) {
        console.error('[live] the health check of one connection failed', row.id, failure)
        return { id: row.id, result: 'failed' as const }
      }
    }),
  )
}
