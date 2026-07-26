import { z } from 'zod'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import type { N8nCredentials } from '@/lib/data/connections'

/**
 * READ-ONLY adapter over the n8n public API (Constitution §A2 — external systems
 * behind an interface). Every call is a plain GET with the `X-N8N-API-KEY` header;
 * NONE of it triggers or mutates a workflow, so polling it never touches a live
 * run. Server-only. Boundary data is validated with zod (§5), then navigated
 * defensively because n8n's per-node `runData` shape is deep and version-variant.
 */

const REQUEST_TIMEOUT_MS = 8000

export type N8nExecutionStatus =
  | 'new'
  | 'running'
  | 'waiting'
  | 'success'
  | 'error'
  | 'crashed'
  | 'canceled'
  | 'unknown'

export type N8nExecution = {
  id: string
  status: N8nExecutionStatus
  workflowId: string | null
  startedAt: string | null
  stoppedAt: string | null
  finished: boolean
  /** How the run started: 'webhook' = someone asked for it, 'trigger' = a timer. */
  mode: string | null
}

export type N8nWorkflow = { id: string; name: string; active: boolean }

/** Node-level detail derived from an `includeData=true` fetch of one execution. */
export type N8nExecutionDetail = {
  executedNodes: string[]
  lastNodeExecuted: string | null
  downloadJson: Record<string, unknown> | null
  /** The body the webhook that started this execution was called with. */
  triggerBody: Record<string, unknown> | null
  errorMessage: string | null
}

const KNOWN_STATUSES: readonly N8nExecutionStatus[] = [
  'new',
  'running',
  'waiting',
  'success',
  'error',
  'crashed',
  'canceled',
]

function normalizeStatus(raw: string): N8nExecutionStatus {
  const s = raw.toLowerCase()
  return (KNOWN_STATUSES as readonly string[]).includes(s) ? (s as N8nExecutionStatus) : 'unknown'
}

const asString = z.union([z.string(), z.number()]).transform(String)

const executionItem = z
  .object({
    id: asString,
    status: z.string().optional().default('unknown'),
    workflowId: z
      .union([z.string(), z.number()])
      .nullish()
      .transform((v) => (v == null ? null : String(v))),
    startedAt: z
      .string()
      .nullish()
      .transform((v) => v ?? null),
    stoppedAt: z
      .string()
      .nullish()
      .transform((v) => v ?? null),
    finished: z.boolean().optional().default(false),
    mode: z
      .string()
      .nullish()
      .transform((v) => v ?? null),
  })
  .passthrough()

const executionList = z.object({ data: z.array(executionItem).default([]) }).passthrough()

const workflowItem = z
  .object({ id: asString, name: z.string().default(''), active: z.boolean().optional().default(false) })
  .passthrough()

const workflowList = z.object({ data: z.array(workflowItem).default([]) }).passthrough()

function authHeaders(apiKey: string): HeadersInit {
  return { 'X-N8N-API-KEY': apiKey, accept: 'application/json' }
}

async function getJson(creds: N8nCredentials, path: string): Promise<unknown> {
  const res = await resilientFetch(`${creds.baseUrl}${path}`, {
    headers: authHeaders(creds.apiKey),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`n8n API ${path} → ${res.status}`)
  return res.json()
}

function toExecution(e: z.infer<typeof executionItem>): N8nExecution {
  return {
    id: e.id,
    status: normalizeStatus(e.status),
    workflowId: e.workflowId,
    startedAt: e.startedAt,
    stoppedAt: e.stoppedAt,
    finished: e.finished,
    mode: e.mode,
  }
}

/**
 * Background heartbeats — runs nobody asked for. The unified workflow's Schedule
 * trigger fires every 5 minutes, so ~290 of these appear per day and used to
 * flood the activity feed: the owner pasted a link, saw a "task" start and finish
 * a minute later, and concluded the pipeline had run. Only webhook-started runs
 * represent work a human requested.
 */
function isScheduledTick(e: N8nExecution): boolean {
  return e.mode === 'trigger' || e.mode === 'internal'
}

async function listExecutions(creds: N8nCredentials, query: string): Promise<N8nExecution[]> {
  const raw = await getJson(creds, `/api/v1/executions?${query}&includeData=false`)
  return executionList.parse(raw).data.map(toExecution)
}

/**
 * Recent executions, newest first, INCLUDING any still in flight.
 *
 * WHY two calls: n8n's default execution list silently omits running executions —
 * verified live, a publish stayed invisible for its whole 57-second run and only
 * appeared once it had already failed. `status=running` is the only way to see one.
 * Polling the default list alone is why the dashboard could never show live
 * progress: by the time work was visible, it was over. Running ones are listed
 * first so the newest-first order survives the merge.
 *
 * Scheduler ticks are excluded — see {@link isScheduledTick}. The raw list is
 * fetched wider than `limit` because those ticks would otherwise consume the
 * whole page and hide the real runs underneath them.
 */
export async function fetchExecutions(creds: N8nCredentials, limit = 25): Promise<N8nExecution[]> {
  const [running, recent] = await Promise.all([
    listExecutions(creds, `limit=${limit}&status=running`).catch(() => [] as N8nExecution[]),
    listExecutions(creds, `limit=${Math.max(limit * 4, 100)}`),
  ])
  const seen = new Set(running.map((e) => e.id))
  return [...running, ...recent.filter((e) => !seen.has(e.id))]
    .filter((e) => !isScheduledTick(e))
    .slice(0, limit)
}

/** Map of workflowId → workflow (to label executions with a human name). */
export async function fetchWorkflows(creds: N8nCredentials): Promise<Map<string, N8nWorkflow>> {
  const raw = await getJson(creds, `/api/v1/workflows?limit=250`)
  const parsed = workflowList.parse(raw)
  const map = new Map<string, N8nWorkflow>()
  for (const w of parsed.data) map.set(w.id, { id: w.id, name: w.name, active: w.active })
  return map
}

// ── defensive navigation of n8n's deep runData ──────────────────────────────
function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}
function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null
}

/** Extract the `json` output of one node from a runData map (first item, first output). */
function nodeJson(runData: Record<string, unknown>, node: string): Record<string, unknown> | null {
  const first = asArray(runData[node])?.[0]
  const main = asArray(asRecord(asRecord(first)?.data)?.main)?.[0]
  const item = asArray(main)?.[0]
  return asRecord(asRecord(item)?.json)
}

/**
 * The `body` a webhook node was called with. WHY it scans for the webhook *shape*
 * instead of naming the trigger nodes: this adapter must stay free of pipeline
 * knowledge (§A2) — mapping a trigger to meaning is the caller's job. The full
 * `{ headers, params, query, body }` envelope is required so an ordinary node that
 * happens to output a `body` field can't impersonate a trigger.
 */
function webhookBody(runData: Record<string, unknown>): Record<string, unknown> | null {
  for (const node of Object.keys(runData)) {
    const json = nodeJson(runData, node)
    const body = asRecord(json?.body)
    if (body && asRecord(json?.headers)) return body
  }
  return null
}

/**
 * The most truthful error line an execution has to offer.
 *
 * WHY not just `error.message`: when an upstream service answers an n8n HTTP node
 * with a 5xx, n8n's `message` is the generic "Bad gateway - the service failed to
 * handle your request" while the REAL reason (e.g. the media-worker's
 * "TikTok init failed: access_token_invalid — …") sits in `error.description`.
 * The owner saw the generic line and had nothing to act on. Prefer the
 * description unless it's the useless "NNN - null" shape.
 */
function pickErrorText(error: Record<string, unknown> | null): string | null {
  const message = typeof error?.message === 'string' ? error.message : null
  const description = typeof error?.description === 'string' ? error.description : null
  if (description && description.trim() && !/^\d+\s*-\s*"?null"?$/i.test(description.trim())) {
    return description
  }
  return message
}

/**
 * Fetch one execution with data and reduce it to the fields the dashboard needs:
 * which nodes have finished, the last one executed, the Download node's metadata
 * (video title/id), the body its webhook was triggered with, and any error
 * message. Returns null if the call fails.
 */
export async function fetchExecutionDetail(
  creds: N8nCredentials,
  id: string,
): Promise<N8nExecutionDetail | null> {
  try {
    const raw = await getJson(creds, `/api/v1/executions/${id}?includeData=true`)
    const resultData = asRecord(asRecord(asRecord(raw)?.data)?.resultData)
    const runData = asRecord(resultData?.runData) ?? {}
    const lastNode = resultData?.lastNodeExecuted
    return {
      executedNodes: Object.keys(runData),
      lastNodeExecuted: typeof lastNode === 'string' ? lastNode : null,
      downloadJson: nodeJson(runData, 'Download'),
      triggerBody: webhookBody(runData),
      errorMessage: pickErrorText(asRecord(resultData?.error)),
    }
  } catch {
    return null
  }
}
