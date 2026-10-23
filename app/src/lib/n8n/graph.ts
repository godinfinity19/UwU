import { boundedGraph, clipLabel, humanize } from '@/lib/engines/graph';
import type { EngineWay, EngineWorkflowGraph, EngineWorkflowLink, EngineWorkflowStep } from '@/lib/engines/port';

/**
 * ── An n8n workflow's shape ─────────────────────────────────────────────────
 *
 * n8n keeps a workflow as `nodes` and `connections`: connections are keyed by
 * the source node's NAME, then by connection type, then hold one array of
 * targets per output of that node. `main` is the flow a run follows; the
 * `ai_*` types attach a sub-node (a model, a memory, a tool) to the node that
 * uses it, pointing from the sub-node to its user.
 *
 * The adapter's schema hands this module the nodes without their parameters
 * or credentials; nothing here could show them if it wanted to.
 */

export type N8nNode = {
  readonly name: string;
  readonly type: string;
  readonly typeVersion?: number;
  readonly disabled?: boolean;
  readonly onError?: string;
};

export type N8nTarget = { readonly node: string };

/** source node name → connection type → for each output, its targets (n8n may store `null` for an unused output) */
export type N8nConnections = Readonly<Record<string, Readonly<Record<string, readonly (readonly N8nTarget[] | null)[]>>>>;

const STICKY_NOTE = 'n8n-nodes-base.stickyNote';
const MAIN = 'main';
const IF = 'n8n-nodes-base.if';
/** "Loop Over Items": from version 3 it has two outputs — `done` first, then the loop. */
const LOOP = 'n8n-nodes-base.splitInBatches';
const LOOP_TWO_OUTPUTS_FROM = 3;
/** A node set to "continue (using error output)" gains one output after its regular ones. */
const ERROR_OUTPUT = 'continueErrorOutput';

/** Nodes whose number of outputs is set in their parameters, which this module never sees. */
const SETTINGS_DECIDE_OUTPUTS = new Set([
  'n8n-nodes-base.switch',
  'n8n-nodes-base.compareDatasets',
  '@n8n/n8n-nodes-langchain.textClassifier',
  '@n8n/n8n-nodes-langchain.sentimentAnalysis',
]);

/** Nodes that start a workflow without a `…Trigger` name. */
const STARTS_WITHOUT_SUFFIX = new Set(['webhook', 'cron', 'interval', 'start', 'emailReadImap']);

/** n8n's own names for common nodes whose type does not read as their name (and brands with their own casing). */
const DISPLAY_NAMES = new Map<string, string>([
  ['set', 'Edit Fields'],
  ['splitInBatches', 'Loop Over Items'],
  ['noOp', 'No Operation'],
  ['agent', 'AI Agent'],
  ['lmChatOpenAi', 'OpenAI Chat Model'],
  ['lmChatAnthropic', 'Anthropic Chat Model'],
  ['lmChatGoogleGemini', 'Google Gemini Chat Model'],
  ['memoryBufferWindow', 'Simple Memory'],
  ['toolHttpRequest', 'HTTP Request Tool'],
  ['outputParserStructured', 'Structured Output Parser'],
  ['openAi', 'OpenAI'],
  ['whatsApp', 'WhatsApp'],
  ['youTube', 'YouTube'],
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['hubspot', 'HubSpot'],
  ['linkedIn', 'LinkedIn'],
  ['mySql', 'MySQL'],
  ['mongoDb', 'MongoDB'],
  ['wooCommerce', 'WooCommerce'],
  ['quickbooks', 'QuickBooks'],
  ['payPal', 'PayPal'],
  ['clickUp', 'ClickUp'],
]);

/** The part of a node type after its package: `n8n-nodes-base.googleSheets` → `googleSheets`. */
function baseType(type: string): string {
  return type.slice(type.lastIndexOf('.') + 1);
}

/** What a node is, in words: `n8n-nodes-base.httpRequest` → "HTTP Request". */
export function n8nTypeLabel(type: string): string {
  const base = baseType(type);
  return DISPLAY_NAMES.get(base) ?? humanize(base);
}

function startsWorkflow(type: string): boolean {
  const base = baseType(type);
  return base.endsWith('Trigger') || STARTS_WITHOUT_SUFFIX.has(base);
}

/** How many outputs a node has before its error output, or `null` when its settings decide. */
function regularOutputs(node: N8nNode): number | null {
  if (node.type === IF) return 2;
  if (node.type === LOOP) return (node.typeVersion ?? 1) >= LOOP_TWO_OUTPUTS_FROM ? 2 : 1;
  return SETTINGS_DECIDE_OUTPUTS.has(node.type) ? null : 1;
}

/**
 * Which way out of `node` its output number `output` is. The error output is
 * only named where the regular count is known — on a node whose settings
 * decide its outputs, a wrong "if it fails" would mislead; a number does not.
 */
function wayOf(node: N8nNode, output: number): EngineWay | null {
  const regular = regularOutputs(node);
  const routesErrors = node.onError === ERROR_OUTPUT && regular !== null;
  if (routesErrors && output === regular) return { kind: 'error' };
  if (node.type === IF && output < 2) return output === 0 ? { kind: 'yes' } : { kind: 'no' };
  if (node.type === LOOP && regular === 2 && output < 2) return output === 0 ? { kind: 'done' } : { kind: 'each' };
  if (routesErrors && regular === 1 && output === 0) return { kind: 'ok' };
  if (regular === null || regular > 1 || output > 0) return { kind: 'route', number: output + 1 };
  return null;
}

/**
 * Nodes and connections → the port's graph. Sticky notes are notes on the
 * canvas, not steps. A step's id is its position among the nodes, not its
 * name: names can be long, and the browser only needs to tell steps apart.
 */
export function n8nGraph(nodes: readonly N8nNode[], connections: N8nConnections): EngineWorkflowGraph {
  const ids = new Map<string, string>();
  const byName = new Map<string, N8nNode>();
  const steps: EngineWorkflowStep[] = [];
  nodes.forEach((node, index) => {
    if (node.type === STICKY_NOTE || byName.has(node.name)) return;
    const id = String(index);
    const type = n8nTypeLabel(node.type);
    ids.set(node.name, id);
    byName.set(node.name, node);
    steps.push({ id, name: clipLabel(node.name) || type, type, starts: startsWorkflow(node.type), disabled: node.disabled === true });
  });

  const links: EngineWorkflowLink[] = [];
  for (const [source, byType] of Object.entries(connections)) {
    const node = byName.get(source);
    const from = ids.get(source);
    if (!node || from === undefined) continue;
    for (const [connectionType, outputs] of Object.entries(byType)) {
      const kind = connectionType === MAIN ? 'next' : 'part';
      outputs.forEach((targets, output) => {
        for (const target of targets ?? []) {
          const to = ids.get(target.node);
          if (to !== undefined) links.push({ from, to, kind, way: kind === 'next' ? wayOf(node, output) : null, condition: null });
        }
      });
    }
  }
  return boundedGraph(steps, links);
}

/** Exposed for tests. */
export const _internal = { wayOf, startsWorkflow } satisfies Record<string, unknown>;
