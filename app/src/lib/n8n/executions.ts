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

/** Recent executions, newest first. `limit` caps the page (n8n default 20). */
export async function fetchExecutions(creds: N8nCredentials, limit = 25): Promise<N8nExecution[]> {
  const raw = await getJson(creds, `/api/v1/executions?limit=${limit}&includeData=false`)
  const parsed = executionList.parse(raw)
  return parsed.data.map((e) => ({
    id: e.id,
    status: normalizeStatus(e.status),
    workflowId: e.workflowId,
    startedAt: e.startedAt,
    stoppedAt: e.stoppedAt,
    finished: e.finished,
  }))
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
    const errorMessage = asRecord(resultData?.error)?.message
    return {
      executedNodes: Object.keys(runData),
      lastNodeExecuted: typeof lastNode === 'string' ? lastNode : null,
      downloadJson: nodeJson(runData, 'Download'),
      triggerBody: webhookBody(runData),
      errorMessage: typeof errorMessage === 'string' ? errorMessage : null,
    }
  } catch {
    return null
  }
}
