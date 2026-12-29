import type { Limit } from '@/lib/products/manifest';
import type { ProductSource } from '@/lib/products/profiles/source';

import document from './n8n-workflow.json';
import { ABOUT_STEPS, DELIVERY_LINKS, DELIVERY_STEPS, TRIGGER_LINKS, TRIGGER_STEPS } from './portable-steps';

/**
 * ── Long to Shorts as a product source ──────────────────────────────────────
 *
 * The workflow file as it is, the company's build of it step for step, and the few steps a copy on a customer's own
 * engine has otherwise (`NewVisionRust/MASTER-PLAN.md` §7). The doors only the dashboard knocks at are points: a
 * copy has no dashboard, so it has none of them.
 */

const limit = (feature: string, why: Limit['why']): Limit => ({ feature, state: 'unavailable', why });

export const SHORTS_SOURCE: ProductSource = {
  file: 'workflow.json',
  document,
  points: {
    trigger: [
      'Run requested',
      'Answer: run started',
      'Answer: run refused',
      'Note: start a run',
      'File stretch sent',
      'Pass the stretch',
      'Answer with the stretch',
      'File asked about',
      'Read what came in',
      'Answer with what came in',
      "Note: the owner's file comes in",
    ],
    delivery: ['Done', 'Clip asked for', 'Read the clip', 'Is the clip there?', 'Answer with the clip', 'Answer: no clip', 'Note: one clip'],
    publisher: [],
    identity: [
      'Run asked about',
      'Read the run',
      'Answer with the run',
      'Note: where a run is',
      'Cancel asked for',
      'Cancel the run',
      'Answer the cancel',
      'Note: stop a run',
      'Note: about this workflow',
    ],
    updates: [],
  },
  portable: {
    trigger: {
      nodes: TRIGGER_STEPS,
      connections: TRIGGER_LINKS,
      // YouTube gives a video to its channel's owner alone (ADR-173), and the words of the owner's own file are heard by the company
      limits: [limit('youtube-link', 'source-policy'), limit('own-file', 'function-not-connected'), limit('channel-watch', 'company-side')],
    },
    delivery: { nodes: DELIVERY_STEPS, connections: DELIVERY_LINKS, limits: [] },
    publisher: { nodes: [], connections: {}, limits: [limit('publishing', 'company-side')] },
    identity: { nodes: ABOUT_STEPS, connections: {}, limits: [limit('dashboard', 'company-side')] },
    updates: { nodes: [], connections: {}, limits: [limit('managed-updates', 'company-side')] },
  },
  allowance: {
    document: ['name', 'nodes', 'connections', 'settings'],
    settings: ['executionOrder', 'saveDataSuccessExecution', 'saveDataErrorExecution', 'saveManualExecutions', 'saveExecutionProgress'],
    node: ['id', 'name', 'type', 'typeVersion', 'position', 'parameters', 'onError', 'retryOnFail', 'maxTries', 'waitBetweenTries', 'alwaysOutputData'],
    types: {
      'n8n-nodes-base.formTrigger': ['authentication', 'formTitle', 'formDescription', 'formFields', 'responseMode', 'options'],
      'n8n-nodes-base.errorTrigger': [],
      'n8n-nodes-base.httpRequest': [
        'authentication',
        'genericAuthType',
        'method',
        'url',
        'sendBody',
        'specifyBody',
        'jsonBody',
        'contentType',
        'bodyParameters',
        'inputDataFieldName',
        'options',
      ],
      'n8n-nodes-base.wait': [
        'resume',
        'httpMethod',
        'incomingAuthentication',
        'responseMode',
        'limitWaitTime',
        'limitType',
        'resumeAmount',
        'resumeUnit',
        'amount',
        'unit',
        'options',
      ],
      'n8n-nodes-base.if': ['conditions', 'options'],
      'n8n-nodes-base.filter': ['conditions', 'options'],
      'n8n-nodes-base.switch': ['rules', 'options'],
      'n8n-nodes-base.set': ['mode', 'assignments', 'includeOtherFields', 'options'],
      'n8n-nodes-base.splitOut': ['fieldToSplitOut', 'options'],
      'n8n-nodes-base.aggregate': ['aggregate', 'destinationFieldName', 'options'],
      'n8n-nodes-base.dataTable': ['resource', 'operation', 'tableName', 'dataTableId', 'columns', 'options'],
      'n8n-nodes-base.noOp': [],
      'n8n-nodes-base.stopAndError': ['errorMessage'],
      'n8n-nodes-base.stickyNote': ['content', 'width', 'height', 'color'],
    },
    // the media component, by its name on the network it shares with the engine
    hosts: ['uwu-media:8080'],
  },
};
