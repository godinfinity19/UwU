'use server';

import { fail, succeed, type ActionResult, type Failure } from '@/lib/action-result';
import { isEngineWorkflowId, type EngineWorkflowSummary } from '@/lib/engines';
import { engineErrorMessage } from '@/lib/engines/errors';
import { isBuiltEngine, type BuiltEngineId } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';

import { engineFailure, isFailure, reachConnection, session } from './access';

/**
 * ── The engine's own workflows ───────────────────────────────────────────────
 *
 * Read live with the stored key and never stored (ADR-069): what the page shows
 * is what the engine said at `readAt`. Switching one on or off is the engine's
 * job; these actions only ask, and answer with what the engine said.
 */

const WORKFLOW_LIST_LIMIT = 50;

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

export type EngineWorkflowsAnswer =
  | { readonly ok: true; readonly workflows: readonly EngineWorkflowSummary[]; readonly readAt: string }
  | Failure;

/** The engine's workflows, now. Any member may look: a viewer "reads everything" (`lib/org/types.ts`). */
export async function listEngineWorkflows(connectionId: string): Promise<EngineWorkflowsAnswer> {
  const s = await session();
  if (isFailure(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;

  const res = await reached.adapter.listWorkflows(reached.creds, { limit: WORKFLOW_LIST_LIMIT });
  if (!res.ok) return engineFailure(res.error);
  return { ok: true, workflows: res.value, readAt: new Date().toISOString() };
}

/** Switch one of the engine's own workflows on or off — `workflows.manage`: a member may, a viewer may not. */
export async function setEngineWorkflowActive(connectionId: string, workflowId: string, active: boolean): Promise<ActionResult> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;

  if (!isEngineWorkflowId(workflowId) || typeof active !== 'boolean') return fail('err.invalid');

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;

  const res = await reached.adapter.setWorkflowActive(reached.creds, workflowId, active);
  if (res.ok) return succeed(active ? 'wf.engine.activated' : 'wf.engine.deactivated');

  const engine = reached.adapter.engine;
  if (res.error.kind === 'forbidden' && isBuiltEngine(engine)) {
    return fail(SWITCH_REFUSED[engine], engineErrorMessage(res.error).params);
  }
  return engineFailure(res.error);
}
