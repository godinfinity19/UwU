import { z } from 'zod';

import { requestEngine } from '@/lib/engines/http';
import { MAX_LIST_ITEMS, MAX_OUTPUT_TARGETS, MAX_STEP_OUTPUTS, MAX_WORKFLOW_STEPS } from '@/lib/engines/limits';
import {
  engineFail,
  engineOk,
  type AutomationEnginePort,
  type BaseUrlVerdict,
  type EngineCredentials,
  type EngineError,
  type EngineResult,
  type EngineRunStatus,
  type EngineRunSummary,
  type EngineWorkflowGraph,
  type EngineWorkflowSummary,
  type IdleOptions,
  type ListOptions,
  type ListRunsOptions,
  type WorkflowDefinition,
} from '@/lib/engines/port';

import { n8nGraph } from './graph';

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
 *   · keep a workflow's settings. `getWorkflow` reads a definition for its
 *     shape — node names, types, connections — and its schema drops every
 *     node's `parameters` and `credentials` as the body is parsed; pinned
 *     sample data is not even requested (`excludePinnedData=true`).
 *   · trust the shape of the reply. Every body is `unknown` until a zod schema
 *     says otherwise; a 200 with an unexpected body is `malformed`, not a crash.
 *   · decide whether the host is safe. n8n lives wherever its owner put it, so
 *     `resolveBaseUrl` only insists on http(s); the action layer runs
 *     `assertPublicHttpUrl` before a URL is ever stored or called.
 *
 * Endpoint shapes checked against n8n's public API reference (v1): workflows
 * and executions return `{ data: [...], nextCursor }`; activation is
 * `POST /workflows/{id}/activate|deactivate`; removal is `DELETE /workflows/{id}`.
 * Re-checked on 2026-10-24 against the OpenAPI files on n8n's `master`: one
 * workflow is `GET /workflows/{id}` (`nodes`, `connections`, and on 2.x an
 * `activeVersion` holding the published ones); `activate`/`deactivate` still
 * work on 2.x but are deprecated there for `publish`/`unpublish`, which 1.x
 * does not have (ISSUES `W-27`).
 * Read on 2026-12-22 in the code n8n publishes (1.120.0, 2.0.0, 2.47.3): `/executions` leaves out what is running
 * unless `status=running` asks for it, so `listRuns` asks both questions; and an execution whose workflow keeps none
 * of its successes is deleted as it succeeds, so `/executions/{id}` answers 404 for it.
 */

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 250;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;

/** Every array an engine answers carries a ceiling (`lib/engines/limits.ts`, `SEC-45`). */
const listEnvelope = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.array(item).max(MAX_LIST_ITEMS), nextCursor: z.string().nullish() });

const idLike = z.union([z.string(), z.number()]).transform((v) => String(v));

const workflowItem = z.object({
  id: idLike,
  name: z.string().default(''),
  active: z.boolean().default(false),
  updatedAt: z.string().nullish(),
});

/**
 * The states of an execution that has not ended, in the order `isIdle` asks for them. A run goes back and forth
 * between waiting and running (a wait at each stage of a clips run), and could be in the other one each time it is
 * asked for: `waiting` is asked on both sides of `running`, so only a wait shorter than one question is missed.
 * n8n 2.20.0 takes `new` and 2.0.0 refuses the word, so an engine that old is never known to be idle, and is still
 * asked for the others: a run it holds is known all the same.
 */
const UNDER_WAY = ['new', 'waiting', 'running', 'waiting'] as const;
/** Those a restart of n8n cuts: a wait of over a minute is kept in its database, and gone on with in the next container. */
const CUT_BY_A_RESTART = ['new', 'running'] as const;

/** n8n's own execution vocabulary — mapped to the port's five states below. */
const executionItem = z.object({
  id: idLike,
  workflowId: idLike,
  status: z.string().nullish(),
  finished: z.boolean().nullish(),
  startedAt: z.string().nullish(),
  stoppedAt: z.string().nullish(),
});

type ExecutionItem = z.infer<typeof executionItem>;

const createdWorkflow = z.object({ id: idLike });

/**
 * A node as the workflow viewer reads it. Its `parameters` and `credentials`
 * — where settings, expressions and sometimes keys live — are not named here,
 * so zod drops them as the body is parsed. One malformed node is skipped, not
 * the whole workflow.
 */
const graphNode = z.object({
  name: z.string(),
  type: z.string(),
  typeVersion: z.number().optional().catch(undefined),
  disabled: z.boolean().optional().catch(undefined),
  onError: z.string().optional().catch(undefined),
});
const graphNodes = z.array(z.unknown()).max(MAX_WORKFLOW_STEPS).transform((items) =>
  items.flatMap((item) => {
    const node = graphNode.safeParse(item);
    return node.success ? [node.data] : [];
  }),
);
const graphTargets = z.array(z.object({ node: z.string() })).max(MAX_OUTPUT_TARGETS);
const graphOutputs = z.array(graphTargets.nullable().catch(null)).max(MAX_STEP_OUTPUTS).catch([]);
const graphShape = z.object({
  nodes: graphNodes,
  connections: z.record(z.string(), z.record(z.string(), graphOutputs).catch({})).catch({}),
});
/** n8n 2.x keeps the published version beside the latest saved one; 1.x has only the latter. */
const workflowDocument = graphShape.extend({ activeVersion: graphShape.nullish().catch(null) });

/** A Map, not an object: `'constructor' in {}` is true, and an engine's status string is remote input. */
const N8N_STATUS = new Map<string, EngineRunStatus>([
  ['success', 'succeeded'],
  ['error', 'failed'],
  ['crashed', 'failed'],
  ['running', 'running'],
  ['waiting', 'queued'],
  ['new', 'queued'],
  ['canceled', 'cancelled'],
  ['cancelled', 'cancelled'],
]);

function mapRunStatus(status: string | null | undefined, finished: boolean | null | undefined): EngineRunStatus {
  const known = status ? N8N_STATUS.get(status) : undefined;
  if (known) return known;
  if (finished === true) return 'succeeded';
  if (finished === false) return 'running';
  return 'queued';
}

function toRunSummary(e: ExecutionItem, workflowName: string | null): EngineRunSummary {
  return {
    id: e.id,
    workflowId: e.workflowId,
    workflowName,
    status: mapRunStatus(e.status, e.finished),
    startedAt: e.startedAt ?? null,
    finishedAt: e.stoppedAt ?? null,
    error: null,
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(limit)));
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

/**
 * Any http(s) address, kept with its path (n8n can be served under one, e.g.
 * `N8N_PATH=/n8n/`) and stripped of query, fragment and credentials — none of
 * which belongs in a base URL the API path is appended to.
 */
function resolveBaseUrl(input: string): BaseUrlVerdict {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, reason: 'notHttp' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: 'notHttp' };
  return { ok: true, baseUrl: `${url.origin}${url.pathname}`.replace(/\/+$/, '') };
}

/** `idempotent` as `EngineRequest` reads it: a request other than a GET that may be sent again after a network failure. */
type Call = { method?: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown; idempotent?: boolean };

/** One round-trip with the instance's API key; every remote condition comes back as an `EngineError`. */
async function call<T>(creds: EngineCredentials, req: Call, schema: z.ZodType<T>): Promise<EngineResult<T>> {
  const url = apiUrl(creds.baseUrl, req.path);
  if (!url) return engineFail({ kind: 'malformed', detail: 'The n8n URL is not an http(s) origin.' });
  return requestEngine({ url, method: req.method, headers: { 'X-N8N-API-KEY': creds.apiKey }, body: req.body, idempotent: req.idempotent }, schema);
}

/** The executions at work, which n8n lists only when asked for by name; none from one too old to know the word. */
async function runningNow(creds: EngineCredentials, params: URLSearchParams): Promise<EngineResult<ExecutionItem[]>> {
  const asked = new URLSearchParams(params);
  asked.set('status', 'running');
  const res = await call(creds, { path: `/executions?${asked.toString()}` }, listEnvelope(executionItem));
  if (res.ok) return engineOk(res.value.data);
  return res.error.kind === 'rejected' && res.error.status === BAD_REQUEST ? engineOk([]) : res;
}

export class N8nEngine implements AutomationEnginePort {
  readonly engine = 'n8n' as const;

  resolveBaseUrl(input: string): BaseUrlVerdict {
    return resolveBaseUrl(input);
  }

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

  /**
   * The version that runs: on n8n 2.x a switched-on workflow runs its published
   * version, which can differ from the latest save; otherwise the latest save
   * is the one. `excludePinnedData`: sample data pinned to nodes is the
   * customer's data, and stays on their engine.
   *
   * An n8n older than that parameter validates its query against its own spec
   * and refuses one it does not know with a 400; it is asked once more without
   * it. The pinned data then reaches this Worker, and the schema drops it at
   * the parse like every field it does not name — it is never kept or sent on.
   */
  async getWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<EngineWorkflowGraph>> {
    const path = `/workflows/${encodeURIComponent(workflowId)}`;
    let res = await call(creds, { path: `${path}?excludePinnedData=true` }, workflowDocument);
    if (!res.ok && res.error.kind === 'rejected' && res.error.status === BAD_REQUEST) {
      res = await call(creds, { path }, workflowDocument);
    }
    if (!res.ok) return res;
    const runs = res.value.activeVersion ?? res.value;
    return engineOk(n8nGraph(runs.nodes, runs.connections));
  }

  async listRuns(creds: EngineCredentials, opts: ListRunsOptions = {}): Promise<EngineResult<EngineRunSummary[]>> {
    const limit = clampLimit(opts.limit);
    const params = new URLSearchParams({ limit: String(limit) });
    if (opts.workflowId) params.set('workflowId', opts.workflowId);
    // `includeData` is never sent: payloads stay on the customer's engine.
    const [runs, running, workflows] = await Promise.all([
      call(creds, { path: `/executions?${params.toString()}` }, listEnvelope(executionItem)),
      runningNow(creds, params),
      call(creds, { path: `/workflows?limit=${MAX_LIST_LIMIT}` }, listEnvelope(workflowItem)),
    ]);
    if (!runs.ok) return runs;
    if (!running.ok) return running;
    const names = new Map(workflows.ok ? workflows.value.data.map((w) => [w.id, w.name] as const) : []);
    // one that ended between the two questions is in both: the list knows its end
    const listed = new Set(runs.value.data.map((e) => e.id));
    const all = [...running.value.filter((e) => !listed.has(e.id)), ...runs.value.data];
    return engineOk(all.slice(0, limit).map((e) => toRunSummary(e, names.get(e.workflowId) ?? null)));
  }

  async findRun(creds: EngineCredentials, runId: string): Promise<EngineResult<EngineRunSummary | null>> {
    const res = await call(creds, { path: `/executions/${encodeURIComponent(runId)}` }, executionItem);
    if (res.ok) return engineOk(toRunSummary(res.value, null));
    return res.error.kind === 'rejected' && res.error.status === NOT_FOUND ? engineOk(null) : res;
  }

  /**
   * n8n lists an execution that is running only when it is asked for by that status, so each state is asked by its
   * name, one after the other (`UNDER_WAY`), and the first one found ends it.
   */
  async isIdle(creds: EngineCredentials, { waitsAside = false }: IdleOptions = {}): Promise<EngineResult<boolean>> {
    let refused: EngineResult<boolean> | null = null;
    for (const status of waitsAside ? CUT_BY_A_RESTART : UNDER_WAY) {
      const found = await call(creds, { path: `/executions?status=${status}&limit=1` }, listEnvelope(executionItem));
      if (found.ok && found.value.data.length > 0) return engineOk(false);
      if (!found.ok && found.error.kind !== 'rejected') return found;
      if (!found.ok) refused = found;
    }
    return refused ?? engineOk(true);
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
    const res = await call(creds, { method: 'POST', path: `/workflows/${encodeURIComponent(workflowId)}/${verb}`, idempotent: true }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }

  async removeWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<void>> {
    const res = await call(creds, { method: 'DELETE', path: `/workflows/${encodeURIComponent(workflowId)}`, idempotent: true }, z.unknown());
    return res.ok ? engineOk(undefined) : res;
  }
}

export const n8nEngine: AutomationEnginePort = new N8nEngine();

/** Exposed for tests: the status mapping is the one piece of judgement in this file. */
export const _internal = { mapRunStatus, apiUrl, clampLimit, resolveBaseUrl } satisfies Record<string, unknown>;

export type { EngineError };
