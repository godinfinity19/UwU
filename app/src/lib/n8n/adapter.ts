import { z } from 'zod';

import {
  engineFail,
  engineOk,
  type AutomationEnginePort,
  type EngineCredentials,
  type EngineError,
  type EngineResult,
  type EngineRunStatus,
  type EngineRunSummary,
  type EngineWorkflowSummary,
  type ListOptions,
  type ListRunsOptions,
  type WorkflowDefinition,
} from '@/lib/engines/port';
import { resilientFetch } from '@/lib/net/resilient-fetch';

/**
 * ── n8n, through its public REST API (`/api/v1`) ────────────────────────────
 *
 * Implements `AutomationEnginePort` for a customer's own n8n — self-hosted or
 * cloud — authenticated with the per-instance API key (`X-N8N-API-KEY`).
 *
 * What it deliberately does NOT do:
 *   · ask for execution data. `/executions` is called without `includeData`;
 *     the response then carries status and timing only, so a customer's
 *     credentials that flow through their workflows never reach our process
 *     (ISSUES `SEC-25`).
 *   · trust the shape of the reply. Every body is `unknown` until a zod schema
 *     says otherwise; a 200 with an unexpected body is `malformed`, not a crash.
 *   · decide whether the URL is safe. The action layer runs `assertPublicHttpUrl`
 *     before a URL is ever stored; this module only refuses non-HTTP schemes.
 *
 * Endpoint shapes checked against n8n's public API reference (v1): workflows
 * and executions return `{ data: [...], nextCursor }`; activation is
 * `POST /workflows/{id}/activate|deactivate`; removal is `DELETE /workflows/{id}`.
 */

const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 250;
const ERROR_LINE_LIMIT = 200;

const listEnvelope = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ data: z.array(item), nextCursor: z.string().nullish() });

const idLike = z.union([z.string(), z.number()]).transform((v) => String(v));

const workflowItem = z.object({
  id: idLike,
  name: z.string().default(''),
  active: z.boolean().default(false),
  updatedAt: z.string().nullish(),
});

/** n8n's own execution vocabulary — mapped to the port's five states below. */
const executionItem = z.object({
  id: idLike,
  workflowId: idLike,
  status: z.string().nullish(),
  finished: z.boolean().nullish(),
  startedAt: z.string().nullish(),
  stoppedAt: z.string().nullish(),
});

const createdWorkflow = z.object({ id: idLike });

const N8N_STATUS: Record<string, EngineRunStatus> = {
  success: 'succeeded',
  error: 'failed',
  crashed: 'failed',
  running: 'running',
  waiting: 'queued',
  new: 'queued',
  canceled: 'cancelled',
  cancelled: 'cancelled',
};

function mapRunStatus(status: string | null | undefined, finished: boolean | null | undefined): EngineRunStatus {
  if (status && status in N8N_STATUS) return N8N_STATUS[status] ?? 'queued';
  if (finished === true) return 'succeeded';
  if (finished === false) return 'running';
  return 'queued';
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(limit)));
}

function firstLine(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  return line.length > ERROR_LINE_LIMIT ? `${line.slice(0, ERROR_LINE_LIMIT)}…` : line;
}

function apiUrl(baseUrl: string, path: string): string | null {
  let origin: URL;
  try {
    origin = new URL(baseUrl);
  } catch {
    return null;
  }
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') return null;
  const base = origin.href.replace(/\/+$/, '');
  return `${base}/api/v1${path}`;
}

type Call = { method?: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown };

/**
 * One HTTP round-trip, with every remote condition turned into an `EngineError`.
 * The caller only ever sees a parsed body or a reason — never a thrown fetch.
 */
async function call<T>(creds: EngineCredentials, req: Call, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<EngineResult<T>> {
  const url = apiUrl(creds.baseUrl, req.path);
  if (!url) return engineFail({ kind: 'malformed', detail: 'The n8n URL is not an http(s) origin.' });

  let res: Response;
  try {
    res = await resilientFetch(url, {
      method: req.method ?? 'GET',
      headers: {
        'X-N8N-API-KEY': creds.apiKey,
        accept: 'application/json',
        ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch (error) {
    const detail = error instanceof Error ? firstLine(error.message) : 'fetch failed';
    return engineFail({ kind: 'unreachable', detail });
  }

  if (res.status === 401 || res.status === 403) return engineFail({ kind: 'unauthorized' });
  if (!res.ok) {
    const detail = firstLine(await res.text().catch(() => ''));
    return engineFail({ kind: 'rejected', status: res.status, detail });
  }

  // 204 and empty bodies are legitimate for activate/deactivate/delete.
  const text = await res.text().catch(() => '');
  let json: unknown = null;
  if (text.trim() !== '') {
    try {
      json = JSON.parse(text);
    } catch {
      return engineFail({ kind: 'malformed', detail: 'n8n answered with a body that is not JSON.' });
    }
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return engineFail({ kind: 'malformed', detail: firstLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  }
  return engineOk(parsed.data);
}

export class N8nEngine implements AutomationEnginePort {
  readonly engine = 'n8n' as const;

  async probe(creds: EngineCredentials): Promise<EngineResult<{ version: string | null; workflowCount: number | null }>> {
    const res = await call(creds, { path: `/workflows?limit=${MAX_LIST_LIMIT}` }, listEnvelope(workflowItem));
    if (!res.ok) return res;
    // The public API does not expose the instance version; the count is exact
    // up to one page and `null` beyond it rather than a guess.
    const count = res.value.nextCursor ? null : res.value.data.length;
    return engineOk({ version: null, workflowCount: count });
  }

  async listWorkflows(creds: EngineCredentials, opts: ListOptions = {}): Promise<EngineResult<EngineWorkflowSummary[]>> {
    const res = await call(creds, { path: `/workflows?limit=${clampLimit(opts.limit)}` }, listEnvelope(workflowItem));
    if (!res.ok) return res;
    return engineOk(
      res.value.data.map((w) => ({ id: w.id, name: w.name, active: w.active, updatedAt: w.updatedAt ?? null })),
    );
  }

  async listRuns(creds: EngineCredentials, opts: ListRunsOptions = {}): Promise<EngineResult<EngineRunSummary[]>> {
    const params = new URLSearchParams({ limit: String(clampLimit(opts.limit)) });
    if (opts.workflowId) params.set('workflowId', opts.workflowId);
    // `includeData` is never sent: payloads stay on the customer's engine.
    const [runs, workflows] = await Promise.all([
      call(creds, { path: `/executions?${params.toString()}` }, listEnvelope(executionItem)),
      call(creds, { path: `/workflows?limit=${MAX_LIST_LIMIT}` }, listEnvelope(workflowItem)),
    ]);
    if (!runs.ok) return runs;
    const names = new Map(workflows.ok ? workflows.value.data.map((w) => [w.id, w.name] as const) : []);
    return engineOk(
      runs.value.data.map((e) => ({
        id: e.id,
        workflowId: e.workflowId,
        workflowName: names.get(e.workflowId) ?? null,
        status: mapRunStatus(e.status, e.finished),
        startedAt: e.startedAt ?? null,
        finishedAt: e.stoppedAt ?? null,
        error: null,
      })),
    );
  }

  async installWorkflow(creds: EngineCredentials, def: WorkflowDefinition): Promise<EngineResult<{ workflowId: string }>> {
    const document = def.document;
    if (typeof document !== 'object' || document === null) {
      return engineFail({ kind: 'malformed', detail: 'A workflow definition must be an object.' });
    }
    const res = await call(creds, { method: 'POST', path: '/workflows', body: { ...document, name: def.name } }, createdWorkflow);
    if (!res.ok) return res;
    return engineOk({ workflowId: res.value.id });
  }

  async setWorkflowActive(creds: EngineCredentials, workflowId: string, active: boolean): Promise<EngineResult<void>> {
    const verb = active ? 'activate' : 'deactivate';
    const res = await call(creds, { method: 'POST', path: `/workflows/${encodeURIComponent(workflowId)}/${verb}` }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }

  async removeWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<void>> {
    const res = await call(creds, { method: 'DELETE', path: `/workflows/${encodeURIComponent(workflowId)}` }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }
}

export const n8nEngine: AutomationEnginePort = new N8nEngine();

/** Exposed for tests: the status mapping is the one piece of judgement in this file. */
export const _internal = { mapRunStatus, apiUrl, firstLine, clampLimit } satisfies Record<string, unknown>;

export type { EngineError };
