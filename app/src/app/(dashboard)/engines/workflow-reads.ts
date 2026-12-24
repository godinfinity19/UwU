import { askOnce, askOverHttp } from '@/lib/net/ask-over-http';
import { reportTrouble } from '@/lib/observability/client';

import type { EngineWorkflowList, EngineWorkflowsAnswer, EngineWorkflowView, EngineWorkflowViewAnswer } from './workflow-actions';

/**
 * ── An engine's own workflows, read by a page over HTTP (ADR-069, ADR-075, ADR-169) ──
 *
 * Each read waits on the customer's engine, and Next sends a page's server actions one at a time: an engine that said
 * nothing held the page's next press for its ten seconds, and a request the network lost took the whole page to its
 * error page. Here a read holds nothing, and always ends in words the panel can show beside its "Try again".
 */

/** How long a page waits for one read: twice the ten seconds an engine is given for a call (an older n8n is asked twice), and what the server reads before it. */
export const WORKFLOW_READ_LIMIT_MS = 30_000;

export type WorkflowReads = {
  /** the engine's workflows, now (`listEngineWorkflows`) */
  readonly list: (connectionId: string) => Promise<EngineWorkflowsAnswer>;
  /** one workflow's steps, now (`viewEngineWorkflow`) */
  readonly view: (connectionId: string, workflowId: string) => Promise<EngineWorkflowViewAnswer>;
};

/** The two reads. `tell` hears of each that got no answer. */
export function workflowReads(fetcher: typeof fetch, tell: (error: unknown) => void): WorkflowReads {
  const read = <T>(address: string, isValue: (value: unknown) => value is T) =>
    askOnce(WORKFLOW_READ_LIMIT_MS, (signal) => askOverHttp(fetcher, address, { signal }, isValue), tell);
  const workflowsOf = (connectionId: string): string => `/api/engines/${encodeURIComponent(connectionId)}/workflows`;

  return {
    list: (connectionId) => read(workflowsOf(connectionId), isList),
    view: (connectionId, workflowId) => read(`${workflowsOf(connectionId)}/${encodeURIComponent(workflowId)}`, isView),
  };
}

/** The dashboard's own reads. */
export const WORKFLOW_READS = workflowReads(
  (address, init) => fetch(address, init),
  (error) => reportTrouble('engine.workflows', error, { online: navigator.onLine }),
);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is EngineWorkflowList => isObject(value) && Array.isArray(value.workflows) && typeof value.readAt === 'string';
const isView = (value: unknown): value is EngineWorkflowView =>
  isObject(value) && isObject(value.graph) && Array.isArray(value.graph.steps) && Array.isArray(value.graph.links) && typeof value.readAt === 'string';
