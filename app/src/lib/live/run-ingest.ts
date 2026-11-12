import 'server-only'

import { z } from 'zod'

import { decryptSecret } from '@/lib/crypto/encryption'
import { ENGINE_RUN_STATUSES } from '@/lib/engines/port'
import { keepProgress } from '@/lib/progress/model'
import { progressReportSchema, readRunProgress } from '@/lib/progress/schema'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { oneLine } from '@/lib/text'

import { publishLive } from './publish'
import { isFreshRunTimestamp, verifyRunSignature } from './run-signature'

/**
 * Runs reach us from the workflows we install (ADR-091 rule 6): each event is
 * signed with its connection's webhook secret (`run-signature.ts`), stored for
 * that connection's organisation — never one the body names — and told to the
 * organisation's open pages. The customer's own workflows keep the sync.
 *
 * An event may carry the run's progress (ADR-098): the whole state of its
 * stages, numbered. The newest is kept beside the run, stamped with our own
 * clock; an event without one leaves what is kept alone.
 */

/** A run event is a few hundred bytes, a few thousand with progress; anything past this is refused before it is read. */
export const RUN_EVENT_MAX_BYTES = 16 * 1024

const runEventSchema = z.object({
  runId: z.string().trim().min(1).max(200),
  workflowId: z.string().trim().min(1).max(200),
  workflowName: z.string().trim().max(200).nullish(),
  status: z.enum(ENGINE_RUN_STATUSES),
  startedAt: z.iso.datetime({ offset: true }),
  finishedAt: z.iso.datetime({ offset: true }).nullish(),
  error: z.string().max(2000).nullish(),
  progress: progressReportSchema.nullish(),
})

export type RunIngestResult = 'stored' | 'ignored' | 'not-found' | 'unsigned' | 'stale' | 'invalid'

export type RunEventDelivery = {
  connectionId: string
  timestamp: string | null
  signature: string | null
  body: string
  now?: number
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // not JSON: the schema refuses it
    return null
  }
}

/**
 * Store one run event, or say why not. Throws when the database cannot be read or refuses the write:
 * the route answers 503 and the sender sends the event again, where a 404 would tell it to stop (ME-89).
 */
export async function ingestRunEvent(delivery: RunEventDelivery): Promise<RunIngestResult> {
  const now = delivery.now ?? Date.now()
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  const id = z.guid().safeParse(delivery.connectionId)
  if (!id.success) return 'not-found'
  if (!delivery.timestamp || !delivery.signature) return 'unsigned'
  if (!isFreshRunTimestamp(delivery.timestamp, now)) return 'stale'

  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the signed event names its connection, and the connection names the organisation; nothing read here is returned to the caller
  const { data: connection, error: connectionError } = await db
    .from('engine_connections')
    .select('id, org_id, webhook_secret_ciphertext')
    .eq('id', id.data)
    .maybeSingle()
  if (connectionError) throw connectionError
  if (!connection?.webhook_secret_ciphertext) return 'not-found'

  const verdict = await verifyRunSignature(
    decryptSecret(connection.webhook_secret_ciphertext),
    delivery.timestamp,
    delivery.signature,
    delivery.body,
    now,
  )
  if (verdict === 'stale') return 'stale'
  if (verdict !== 'valid') return 'unsigned'

  const parsed = runEventSchema.safeParse(parseJson(delivery.body))
  if (!parsed.success) return 'invalid'
  const run = parsed.data

  // a finished run is never taken back to an unfinished state by an event that arrived late, and a run that
  // could not be read is never written over: the sender hears 503 and sends again. A database that has not
  // run 0019 answers this read with 42703 (ISSUES §3).
  const { data: stored, error: storedError } = await db
    .from('workflow_runs')
    .select('finished_at, progress')
    .eq('org_id', connection.org_id)
    .eq('connection_id', connection.id)
    .eq('engine_run_id', run.runId)
    .maybeSingle()
  if (storedError) throw storedError
  if (stored?.finished_at && !run.finishedAt) return 'ignored'

  // the newest report wins; a repeat or a late one hands back what is kept, and nothing is rewritten
  const kept = readRunProgress(stored?.progress)
  const progress = run.progress ? keepProgress(kept, run.progress, new Date(now).toISOString()) : kept

  // a run written without its install would lose the link it has
  const { data: install, error: installError } = await db
    .from('workflow_installs')
    .select('id')
    .eq('org_id', connection.org_id)
    .eq('connection_id', connection.id)
    .eq('engine_workflow_id', run.workflowId)
    .maybeSingle()
  if (installError) throw installError

  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; the row carries the connection's own org_id
  const { error } = await db.from('workflow_runs').upsert(
    {
      org_id: connection.org_id,
      connection_id: connection.id,
      install_id: install?.id ?? null,
      engine_run_id: run.runId,
      engine_workflow_id: run.workflowId,
      workflow_name: run.workflowName ?? null,
      status: run.status,
      started_at: run.startedAt,
      finished_at: run.finishedAt ?? null,
      error: run.error ? oneLine(run.error) : null,
      synced_at: new Date(now).toISOString(),
      // only a newer report is written: the column is left out otherwise, and an upsert keeps what it does not name
      ...(progress !== kept ? { progress } : {}),
    },
    { onConflict: 'connection_id,engine_run_id' },
  )
  if (error) throw error
  await publishLive(connection.org_id, 'runs')
  return 'stored'
}
