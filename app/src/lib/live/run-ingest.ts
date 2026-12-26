import 'server-only'

import { z } from 'zod'

import { decryptSecret } from '@/lib/crypto/encryption'
import { ENGINE_RUN_STATUSES } from '@/lib/engines/port'
import { keepProgress, type RunProgress } from '@/lib/progress/model'
import { progressReportSchema, readRunProgress } from '@/lib/progress/schema'
import { tellRunFailed } from '@/lib/runs/run-failed'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate'
import { oneLine } from '@/lib/text'
import type { WorkflowRunRow } from '@/types/db'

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
 * clock; an older or repeated one changes nothing, save that an event which
 * ends a run that has not ended still ends it, and an event without one
 * leaves what is kept alone.
 *
 * Each write carries the guard that decided it (ISSUES `W-47`): a run is
 * written only while it is as it was read, so a sync or another event that
 * lands in between is read again instead of written over.
 */

/** A run event is a few hundred bytes, a few thousand with progress; anything past this is refused before it is read. */
export const RUN_EVENT_MAX_BYTES = 16 * 1024

/** How many times one event is decided again when its run changes between the read and the write. */
const WRITE_ATTEMPTS = 3

/** The stored report's number, as a PostgREST filter reads it: `->` keeps it JSON, so it compares as a number. */
const STORED_SEQ = 'progress->seq'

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
type RunEvent = z.infer<typeof runEventSchema>

/** The connection an event is stored for: its organisation is the run's, never one the body names. */
type Connection = { readonly id: string; readonly org_id: string }

/** A run's columns as an event writes them; `progress` only when the event brings a newer report. */
type RunValues = Omit<WorkflowRunRow, 'id' | 'progress'> & { progress?: RunProgress }

/** How a run stands: what an event that ends a run writes when its report is not newer than the one kept. */
type RunState = Pick<RunValues, 'status' | 'finished_at' | 'error' | 'synced_at'>

/** How one try at storing an event ended: `changed` is a run that moved between the read and the write. */
type Attempt = 'stored' | 'ignored' | 'changed'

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
 * Store one run event, or say why not. Throws when the database cannot be read or refuses the write, and when
 * the run changes under each of its writes: the route answers 503 and the sender sends the event again, where a
 * 404 would tell it to stop (ME-89).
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

  const receivedAt = new Date(now).toISOString()
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    const outcome = await storeRunEvent(connection, run, receivedAt)
    if (outcome === 'changed') continue
    if (outcome === 'stored') {
      if (run.status === 'failed') tellRunFailed(run.runId, run.error ?? null)
      await publishLive(connection.org_id, 'runs')
    }
    return outcome
  }
  throw new Error(`run ${run.runId} changed under each of ${WRITE_ATTEMPTS} writes`)
}

/**
 * One try at storing an event: read the run, decide, and write only while the run is as it was read.
 *
 * A finished run is never taken back to an unfinished state by an event that arrived late, and a report that is
 * not newer than the one kept (a repeat, or a late one) changes nothing: not the progress, nor the status and the
 * times beside it (docs/api.md). The one exception is an event that ends a run that has not ended: its status,
 * end and error are written and the report kept stays. A producer can number that last event at or under the
 * report kept here (after a restart the media service numbers it from its own log, which can miss reports it
 * delivered), and dropping it would leave the run running for good. A run that could not be read is never
 * written over: the sender hears 503 and sends again. A database that has not run 0019 answers this read with
 * 42703 (ISSUES §3).
 */
async function storeRunEvent(connection: Connection, run: RunEvent, receivedAt: string): Promise<Attempt> {
  const db = createSupabaseAdminClient()
  const { data: stored, error: storedError } = await db
    .from('workflow_runs')
    .select('finished_at, progress')
    .eq('org_id', connection.org_id)
    .eq('connection_id', connection.id)
    .eq('engine_run_id', run.runId)
    .maybeSingle()
  if (storedError) throw storedError
  if (stored?.finished_at && !run.finishedAt) return 'ignored'

  const kept = readRunProgress(stored?.progress)
  // keepProgress hands back the kept report itself when this one is not newer: a repeat, or a late one
  const progress = run.progress ? keepProgress(kept, run.progress, receivedAt) : null
  if (progress !== null && progress === kept) {
    // not newer: only an event that ends a run that has not ended writes, and only how the run stands
    if (!run.finishedAt || stored?.finished_at) return 'ignored'
    return updateRun(connection, run.runId, stateOf(run, receivedAt), { whileUnfinished: true, writesProgress: false, seqRead: null })
  }

  // a newer report is written; without one the column is left out, and a write keeps what it does not name
  const values: RunValues = { ...(await runValues(connection, run, receivedAt)), ...(progress ? { progress } : {}) }
  if (!stored) return insertRun(values)
  const guard = { whileUnfinished: !run.finishedAt, writesProgress: progress !== null, seqRead: storedSeq(stored.progress) }
  return updateRun(connection, run.runId, values, guard)
}

/** How the event says the run stands, stamped with our own clock. */
function stateOf(run: RunEvent, receivedAt: string): RunState {
  return { status: run.status, finished_at: run.finishedAt ?? null, error: run.error ? oneLine(run.error) : null, synced_at: receivedAt }
}

/** The run as the event tells it, for the connection's organisation and linked to its install. */
async function runValues(connection: Connection, run: RunEvent, receivedAt: string): Promise<RunValues> {
  const db = createSupabaseAdminClient()
  // a run written without its install would lose the link it has
  const { data: install, error } = await db
    .from('workflow_installs')
    .select('id')
    .eq('org_id', connection.org_id)
    .eq('connection_id', connection.id)
    .eq('engine_workflow_id', run.workflowId)
    // a twin marked removed stays in the table (0059): two rows would refuse every report of the workflow
    .neq('status', 'removed')
    .maybeSingle()
  if (error) throw error
  return {
    org_id: connection.org_id,
    connection_id: connection.id,
    install_id: install?.id ?? null,
    engine_run_id: run.runId,
    engine_workflow_id: run.workflowId,
    workflow_name: run.workflowName ?? null,
    started_at: run.startedAt,
    ...stateOf(run, receivedAt),
  }
}

/** A run that was not stored when it was read. One stored since collides with the unique key: the run changed. */
async function insertRun(values: RunValues): Promise<Attempt> {
  const db = createSupabaseAdminClient()
  // the row carries the connection's own org_id
  const { error } = await db.from('workflow_runs').insert(values)
  if (error?.code === UNIQUE_VIOLATION) return 'changed'
  if (error) throw error
  return 'stored'
}

/** What the decision read, held true by the write. */
type WriteGuard = {
  /**
   * the decision stands only on a run that has not ended: an event that says it has not, or one that ends it with
   * a report that is not newer. Written only while the run still has not ended.
   */
  readonly whileUnfinished: boolean
  /** the event brings a newer report: written only while the stored one is still the one read */
  readonly writesProgress: boolean
  /** the number of the report that was read, null when there was none */
  readonly seqRead: number | null
}

/**
 * A stored run, updated only while it is as the decision read it; one that matched no row changed in between.
 * `values` is the whole run as the event tells it, or only how it stands when that is all the event may write.
 */
async function updateRun(connection: Connection, runId: string, values: RunValues | RunState, guard: WriteGuard): Promise<Attempt> {
  const db = createSupabaseAdminClient()
  // the count is how the write knows it matched the run: without asking for one, postgrest-js answers null
  let update = db
    .from('workflow_runs')
    .update(values, { count: 'exact' })
    .eq('org_id', connection.org_id)
    .eq('connection_id', connection.id)
    .eq('engine_run_id', runId)
  if (guard.whileUnfinished) update = update.is('finished_at', null)
  if (guard.writesProgress) update = guard.seqRead === null ? update.is(STORED_SEQ, null) : update.filter(STORED_SEQ, 'eq', guard.seqRead)
  const { error, count } = await update
  if (error) throw error
  return count ? 'stored' : 'changed'
}

/**
 * The number of the report a run holds, read as stored: the write checks it whether or not this build can read
 * the rest of the report (0019 holds every stored report to an object with a numeric `seq`).
 */
function storedSeq(progress: unknown): number | null {
  const seq = typeof progress === 'object' && progress !== null && 'seq' in progress ? progress.seq : null
  return typeof seq === 'number' ? seq : null
}
