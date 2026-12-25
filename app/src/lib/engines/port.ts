import type { EngineId } from '@/lib/engines/registry';
import type { UrlRefusal } from '@/lib/net/url-refusal';

/**
 * ── The engine port ──────────────────────────────────────────────────────────
 *
 * The one interface the product speaks to an automation engine through
 * (CLAUDE.md §2 ports & adapters, ADR-054). Pages, actions and the workspace
 * loader import THIS; `lib/n8n/adapter.ts` and `lib/make/adapter.ts` implement
 * it, and a Zapier or Albato adapter will implement it without the callers
 * changing. The HTTP mechanics they share live in `lib/engines/http.ts`.
 *
 * Four rules every adapter keeps:
 *   · It never throws for a remote condition. Unreachable, unauthorised,
 *     rejected and malformed are *values* (`EngineResult`), so a page can show
 *     the real reason instead of a generic failure (constitution §6).
 *   · It never returns run *payloads*. Execution data can carry the customer's
 *     own tokens (ISSUES `SEC-25` was exactly that); the port exposes status,
 *     timing and names only.
 *   · It takes credentials per call. Adapters are stateless — the ciphertext
 *     lives in `engine_connections`, is decrypted by the action that needs it,
 *     and is gone when the call returns.
 *   · It decides where its key may go. `resolveBaseUrl` runs before anything
 *     is stored or sent: n8n lives wherever its owner put it, Make lives on
 *     six hosts Make publishes, and a key never leaves for any other. The
 *     action layer still runs `assertPublicHttpUrl` — the adapter knows the
 *     engine, the action knows the network, neither replaces the other.
 */

export type EngineCredentials = {
  /** what `resolveBaseUrl` returned — origin + optional path, no trailing slash — and `assertPublicHttpUrl` vetted */
  readonly baseUrl: string;
  readonly apiKey: string;
};

/** Why a typed address is not one this adapter will send a key to. Codes, so the form can say it in either language. */
export type BaseUrlRefusal = 'notHttp' | 'notEngineHost';

export type BaseUrlVerdict = { ok: true; baseUrl: string } | { ok: false; reason: BaseUrlRefusal };

export type EngineError =
  | { kind: 'unreachable'; detail: string }
  /** The stored address stopped passing the network check (`lib/net/safe-url.ts`), so nothing was sent to it. */
  | { kind: 'refused'; reason: UrlRefusal }
  /** 401: the engine does not accept the key — mistyped, expired or revoked. */
  | { kind: 'unauthorized' }
  /**
   * 403: the engine knows the key and refuses this request — the key lacks a
   * permission it needs (a Make token without `scenarios:write` switching a
   * scenario), or the account's plan does not allow the API. `detail` is the
   * engine's own line, which usually names the reason.
   */
  | { kind: 'forbidden'; detail: string }
  | { kind: 'rejected'; status: number; detail: string }
  | { kind: 'malformed'; detail: string }
  | { kind: 'unsupported'; feature: string }
  /**
   * The key works, but the account keeps nothing at this address: its
   * workspaces live at other addresses of the same engine (a Make account's
   * organizations sit in zones). `zones` names them — empty when the account
   * has none at all.
   */
  | { kind: 'elsewhere'; zones: readonly string[] };

export type EngineResult<T> = { ok: true; value: T } | { ok: false; error: EngineError };

export function engineOk<T>(value: T): EngineResult<T> {
  return { ok: true, value };
}

export function engineFail<T = never>(error: EngineError): EngineResult<T> {
  return { ok: false, error };
}

/** The refusals that leave nothing begun: an error this list does not name is one whose start is not known. */
const NOTHING_BEGUN: ReadonlySet<EngineError['kind']> = new Set(['refused', 'unauthorized', 'forbidden', 'unsupported', 'elsewhere']);

/**
 * Whether the engine certainly took nothing of a start it answered with this error. An engine that did not answer in
 * time, broke on it (5xx) or said something nobody could read may have begun it all the same (W-63).
 */
export function tookNothing(error: EngineError): boolean {
  if (error.kind === 'rejected') return error.status < 500;
  return NOTHING_BEGUN.has(error.kind);
}

/** What a successful connection test learned. `null` = the engine does not say. */
export type EngineProbe = {
  readonly version: string | null;
  readonly workflowCount: number | null;
};

/**
 * An engine's own workflow id, as it may appear in a request path: n8n's are
 * alphanumeric strings, Make's are numbers. The adapters encode it as well; the
 * check is so a value from a browser never reaches them in any other shape.
 */
const WORKFLOW_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isEngineWorkflowId(value: unknown): value is string {
  return typeof value === 'string' && WORKFLOW_ID.test(value);
}

export type EngineWorkflowSummary = {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly updatedAt: string | null;
};

export const ENGINE_RUN_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type EngineRunStatus = (typeof ENGINE_RUN_STATUSES)[number];

export type EngineRunSummary = {
  readonly id: string;
  readonly workflowId: string;
  readonly workflowName: string | null;
  readonly status: EngineRunStatus;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  /** one line, already truncated by the adapter — never the raw payload */
  readonly error: string | null;
};

/**
 * Which way out of a step a link takes, when the step has more than one: the
 * two answers of a condition, the success and failure outputs of a step that
 * routes its errors, the two outputs of a loop, or a numbered route.
 */
export type EngineWay =
  | { readonly kind: 'yes' }
  | { readonly kind: 'no' }
  | { readonly kind: 'ok' }
  | { readonly kind: 'error' }
  | { readonly kind: 'each' }
  | { readonly kind: 'done' }
  | { readonly kind: 'route'; readonly number: number };

/** One step of a workflow, as a person reads it — never its settings. */
export type EngineWorkflowStep = {
  /** unique within the workflow; the links name steps by it */
  readonly id: string;
  /** what the builder called the step, or the engine's default name for it */
  readonly name: string;
  /** what the step is, in words — "Google Sheets", "HTTP Request", "Router" */
  readonly type: string;
  /** the workflow starts here: a trigger, a schedule, an incoming request */
  readonly starts: boolean;
  /** switched off in the engine: a run passes over it */
  readonly disabled: boolean;
};

export type EngineWorkflowLink = {
  readonly from: string;
  readonly to: string;
  /** `next`: a run goes on from `from` to `to`. `part`: `from` is something `to` uses — an AI model, a memory, a tool. */
  readonly kind: 'next' | 'part';
  /** which of `from`'s ways out this is — `null` when the step has only the one */
  readonly way: EngineWay | null;
  /** the name of the condition a run must meet to take this link (a Make filter); `''` when it has no name, `null` when there is none */
  readonly condition: string | null;
};

/**
 * A workflow's shape: its steps and how they connect. An adapter fills it from
 * the engine's definition and keeps nothing else of it — no parameters, no
 * credentials, no mapped values, no pinned sample data — so the shape can be
 * shown to anyone who may see the workflow without showing what it handles.
 */
export type EngineWorkflowGraph = {
  readonly steps: readonly EngineWorkflowStep[];
  readonly links: readonly EngineWorkflowLink[];
  /** the workflow has more steps than `MAX_GRAPH_STEPS`; only the first ones are here */
  readonly truncated: boolean;
};

/** The most steps a graph carries to a browser — a workflow's shape, not an unbounded payload. */
export const MAX_GRAPH_STEPS = 200;

/** An engine-native workflow document, produced by a template builder. */
export type WorkflowDefinition = {
  readonly name: string;
  readonly document: unknown;
};

export type ListOptions = { readonly limit?: number };
export type ListRunsOptions = ListOptions & { readonly workflowId?: string };
/**
 * `waitsAside` leaves out the runs that only wait, which the engine keeps by itself and goes on with after a restart: of
 * use to who would stop it for a minute, and never to who would take it away.
 */
export type IdleOptions = { readonly waitsAside?: boolean };

export interface AutomationEnginePort {
  readonly engine: EngineId;
  /** The base URL this adapter will store and call for `input`, or why it refuses — pure, no network. */
  resolveBaseUrl(input: string): BaseUrlVerdict;
  probe(creds: EngineCredentials): Promise<EngineResult<EngineProbe>>;
  listWorkflows(creds: EngineCredentials, opts?: ListOptions): Promise<EngineResult<EngineWorkflowSummary[]>>;
  /** One workflow's shape — the version the engine runs when it is on, its latest saved one when it is off. */
  getWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<EngineWorkflowGraph>>;
  /** The engine's latest runs, the ones at work among them. */
  listRuns(creds: EngineCredentials, opts?: ListRunsOptions): Promise<EngineResult<EngineRunSummary[]>>;
  /** How one run stands, its workflow unnamed, or null when the engine keeps nothing of it. */
  findRun(creds: EngineCredentials, runId: string): Promise<EngineResult<EngineRunSummary | null>>;
  /**
   * Whether nothing the engine was asked to run is still under way: queued, waiting or running, in any workflow. A
   * server is handed to its owner on this answer, so an engine that cannot tell says so and never guesses.
   */
  isIdle(creds: EngineCredentials, opts?: IdleOptions): Promise<EngineResult<boolean>>;
  installWorkflow(creds: EngineCredentials, def: WorkflowDefinition): Promise<EngineResult<{ workflowId: string }>>;
  setWorkflowActive(creds: EngineCredentials, workflowId: string, active: boolean): Promise<EngineResult<void>>;
  removeWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<void>>;
}

/** The form's message key for a refused address. */
export function baseUrlRefusalKey(reason: BaseUrlRefusal): 'engine.form.notHttp' | 'engine.form.notEngineHost' {
  return reason === 'notHttp' ? 'engine.form.notHttp' : 'engine.form.notEngineHost';
}
