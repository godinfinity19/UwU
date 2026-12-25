import 'server-only'

import { probeRecord } from '@/lib/engines/probe-record'
import { askEngine } from '@/lib/engines/unattended'
import { reportServerTrouble } from '@/lib/observability/server'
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
 * Write a check's answer over the key that was asked with: false when that key was replaced while the engine was
 * asked, since the new one's answer is the newer truth.
 */
async function record(row: HealthRow, values: Partial<EngineConnectionRow>): Promise<boolean> {
  const db = createSupabaseAdminClient()
  const { error, count } = await db
    .from('engine_connections')
    .update(values, { count: 'exact' })
    .eq('org_id', row.org_id)
    .eq('id', row.id)
    .eq('api_key_ciphertext', row.api_key_ciphertext)
  if (error) throw error
  return Boolean(count)
}

/**
 * An unchanged answer: record its check only when the last record is a quarter
 * of an hour old. Nothing a page shows changed, so no page is told; an open
 * page re-reads on its own after a quiet quarter of an hour (`LiveUpdates`).
 */
async function confirmIfDue(row: HealthRow, now: Date): Promise<HealthOutcome> {
  if (!isCheckRecordDue(row.last_tested_at, now.getTime())) return { id: row.id, result: 'unchanged' }
  const taken = await record(row, { last_tested_at: now.toISOString() })
  return { id: row.id, result: taken ? 'confirmed' : 'skipped' }
}

async function checkOne(row: HealthRow, now: Date): Promise<HealthOutcome> {
  const probe = await askEngine(row, (engine, creds) => engine.probe(creds))
  if (!probe) return { id: row.id, result: 'skipped' }

  const next = probeRecord(probe, row.workflow_count, now)
  const unchanged =
    next.status === row.status && next.last_error === row.last_error && next.workflow_count === row.workflow_count
  if (unchanged) return confirmIfDue(row, now)

  // told when it stops and not each minute it is down: every run on it waits, whosever server it is
  const stopped = !probe.ok && row.status === 'connected' ? probe.error.kind : null
  if (!(await record(row, next))) return { id: row.id, result: 'skipped' }
  await publishLive(row.org_id, 'connections')
  if (stopped !== null) {
    reportServerTrouble('engine.stopped', `[live] connection ${row.id} stopped answering: ${stopped}`, 'warning', { engine: row.engine, kind: stopped })
  }
  return { id: row.id, result: 'changed' }
}

/**
 * Check one batch. Throws only when the batch cannot be read, so the queue
 * retries it; a failure on one connection is told and the rest carry on.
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
        reportServerTrouble('minute.failed', `[live] the health check of connection ${row.id} failed`, 'error', { lane: 'health', op: 'one' }, { cause: failure })
        return { id: row.id, result: 'failed' as const }
      }
    }),
  )
}
