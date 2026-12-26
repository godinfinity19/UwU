'use server';

import { fail, isFailure, ok, succeed, type ActionResult, type Failure } from '@/lib/action-result';
import { isEngineWorkflowId, tookNothing, type EngineError, type EngineWorkflowGraph, type EngineWorkflowSummary } from '@/lib/engines';
import { engineErrorMessage } from '@/lib/engines/errors';
import { isBuiltEngine, type BuiltEngineId, type EngineId } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { closedInside } from '@/lib/ops/closed-engine';
import { startFenced } from '@/lib/ops/start-fence';

import { engineFailure, reachConnection } from '@/lib/engines/access';
import { session } from '@/lib/org/session';

/**
 * ── The engine's own workflows ───────────────────────────────────────────────
 *
 * Read live with the stored key and never stored (ADR-069): what the page shows
 * is what the engine said at `readAt`. Switching one on or off is the engine's
 * job; these only ask, and answer with what the engine said. A page asks the two
 * reads through their routes (`workflow-reads.ts`), never as actions (ADR-169).
 */

const WORKFLOW_LIST_LIMIT = 50;
const NOT_FOUND = 404;

/**
 * What to tell someone whose switch the engine refused with a 403: the key is
 * known but may not change workflows, and each engine says how to get one that
 * may — then "Replace key" gives it to this connection without losing it.
 * Keyed by `BuiltEngineId`, so a new engine does not compile without its words.
 */
const SWITCH_REFUSED: Record<BuiltEngineId, MessageKey> = {
  n8n: 'wf.engine.err.forbidden.n8n',
  make: 'wf.engine.err.forbidden.make',
};

/**
 * What to tell someone whose key may list workflows but not read one: on n8n a
 * scoped key needs `workflow:read` besides `workflow:list`; on Make reading a
 * blueprint takes `scenarios:read`, the scope listing already needs.
 */
const VIEW_REFUSED: Record<BuiltEngineId, MessageKey> = {
  n8n: 'wf.view.err.forbidden.n8n',
  make: 'wf.view.err.forbidden.make',
};

export type EngineWorkflowList = { readonly workflows: readonly EngineWorkflowSummary[]; readonly readAt: string };
export type EngineWorkflowsAnswer = ActionResult<EngineWorkflowList>;

export type EngineWorkflowView = { readonly graph: EngineWorkflowGraph; readonly readAt: string };
export type EngineWorkflowViewAnswer = ActionResult<EngineWorkflowView>;

/** The engine's workflows, now. Any member may look: a viewer "reads everything" (`lib/org/types.ts`). */
export async function listEngineWorkflows(connectionId: string): Promise<EngineWorkflowsAnswer> {
  const s = await session();
  if (isFailure(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;

  const res = await reached.adapter.listWorkflows(reached.creds, { limit: WORKFLOW_LIST_LIMIT });
  if (!res.ok) return engineFailure(res.error);
  return ok({ workflows: res.value, readAt: new Date().toISOString() });
}

/**
 * One workflow's steps and how they connect, now — never its settings, never
 * what its runs carried (`EngineWorkflowGraph`). Any member may look, like the
 * list: seeing what runs on their own account is the point (ADR-075). On a
 * server the company manages nobody may: its inside is closed (ADR-080).
 */
export async function viewEngineWorkflow(connectionId: string, workflowId: string): Promise<EngineWorkflowViewAnswer> {
  const s = await session();
  if (isFailure(s)) return s;

  if (!isEngineWorkflowId(workflowId)) return fail('err.invalid');

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;

  const closed = await closedInside({ orgId: s.orgId, connectionId: reached.row.id });
  if (closed) return closed;

  const res = await reached.adapter.getWorkflow(reached.creds, workflowId);
  if (res.ok) return ok({ graph: res.value, readAt: new Date().toISOString() });
  return refusedView(reached.adapter.engine, res.error);
}

/** A workflow gone since the list was read says so; a 403 says which permission to give the key. */
function refusedView(engine: EngineId, error: EngineError): Failure {
  if (error.kind === 'rejected' && error.status === NOT_FOUND) return fail('wf.view.gone');
  if (error.kind === 'forbidden' && isBuiltEngine(engine)) return fail(VIEW_REFUSED[engine], engineErrorMessage(error).params);
  return engineFailure(error);
}

/** Switch one of the engine's own workflows on or off — `workflows.manage`: a member may, a viewer may not. */
export async function setEngineWorkflowActive(connectionId: string, workflowId: string, active: boolean): Promise<ActionResult> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;

  if (!isEngineWorkflowId(workflowId) || typeof active !== 'boolean') return fail('err.invalid');

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;

  return startFenced<ActionResult>({ orgId: s.orgId, connectionId: reached.row.id, kind: 'change' }, async () => {
    const res = await reached.adapter.setWorkflowActive(reached.creds, workflowId, active);
    if (res.ok) return { answer: succeed(active ? 'wf.engine.activated' : 'wf.engine.deactivated'), known: true };
    return { answer: switchRefused(reached.adapter.engine, res.error), known: tookNothing(res.error) };
  });
}

/** Why the engine did not switch: a key that may not, in that engine's words for getting one that may, or its error. */
function switchRefused(engine: EngineId, error: EngineError): Failure {
  if (error.kind === 'forbidden' && isBuiltEngine(engine)) return fail(SWITCH_REFUSED[engine], engineErrorMessage(error).params);
  return engineFailure(error);
}
