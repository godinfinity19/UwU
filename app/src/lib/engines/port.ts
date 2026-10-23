import type { EngineId } from '@/lib/engines/registry';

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
  | { kind: 'unauthorized' }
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

/** An engine-native workflow document, produced by a template builder. */
export type WorkflowDefinition = {
  readonly name: string;
  readonly document: unknown;
};

export type ListOptions = { readonly limit?: number };
export type ListRunsOptions = ListOptions & { readonly workflowId?: string };

export interface AutomationEnginePort {
  readonly engine: EngineId;
  /** The base URL this adapter will store and call for `input`, or why it refuses — pure, no network. */
  resolveBaseUrl(input: string): BaseUrlVerdict;
  probe(creds: EngineCredentials): Promise<EngineResult<EngineProbe>>;
  listWorkflows(creds: EngineCredentials, opts?: ListOptions): Promise<EngineResult<EngineWorkflowSummary[]>>;
  listRuns(creds: EngineCredentials, opts?: ListRunsOptions): Promise<EngineResult<EngineRunSummary[]>>;
  installWorkflow(creds: EngineCredentials, def: WorkflowDefinition): Promise<EngineResult<{ workflowId: string }>>;
  setWorkflowActive(creds: EngineCredentials, workflowId: string, active: boolean): Promise<EngineResult<void>>;
  removeWorkflow(creds: EngineCredentials, workflowId: string): Promise<EngineResult<void>>;
}

/** The message key a UI renders for an engine error — the port speaks keys, never prose. */
export function engineErrorKey(error: EngineError):
  | 'engine.err.unreachable'
  | 'engine.err.unauthorized'
  | 'engine.err.rejected'
  | 'engine.err.malformed'
  | 'engine.err.unsupported'
  | 'engine.err.elsewhere'
  | 'engine.err.noWorkspace' {
  switch (error.kind) {
    case 'unreachable':
      return 'engine.err.unreachable';
    case 'unauthorized':
      return 'engine.err.unauthorized';
    case 'rejected':
      return 'engine.err.rejected';
    case 'malformed':
      return 'engine.err.malformed';
    case 'unsupported':
      return 'engine.err.unsupported';
    case 'elsewhere':
      return error.zones.length > 0 ? 'engine.err.elsewhere' : 'engine.err.noWorkspace';
  }
}

/** The form's message key for a refused address. */
export function baseUrlRefusalKey(reason: BaseUrlRefusal): 'engine.form.notHttp' | 'engine.form.notEngineHost' {
  return reason === 'notHttp' ? 'engine.form.notHttp' : 'engine.form.notEngineHost';
}
