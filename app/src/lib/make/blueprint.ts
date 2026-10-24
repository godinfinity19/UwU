import { z } from 'zod';

import { boundedGraph, clipLabel, humanize } from '@/lib/engines/graph';
import { MAX_STEP_OUTPUTS, MAX_WORKFLOW_STEPS } from '@/lib/engines/limits';
import { MAX_GRAPH_STEPS, type EngineWay, type EngineWorkflowGraph, type EngineWorkflowLink, type EngineWorkflowStep } from '@/lib/engines/port';

/**
 * ── A Make scenario's shape, from its blueprint ──────────────────────────────
 *
 * A blueprint's `flow` is the modules in order. A router holds `routes`, each
 * a flow of its own; a module's error handler is a flow in `onerror`; and a
 * `filter` on a module is the condition on the way INTO it. A module the
 * builder renamed carries the name in `metadata.designer.name`; otherwise
 * Make shows the module's own label, which the API does not send — its id
 * (`google-sheets:addRow`) is put into words instead.
 *
 * Only what the schema below names is ever read: a module's `mapper` and
 * `parameters` (where its settings, and sometimes keys, live) and a filter's
 * conditions are dropped as the blueprint is parsed. The nesting is walked
 * by hand, one module at a time, so a blueprint nested past `MAX_DEPTH` stops
 * the walk instead of a recursive parser.
 */

const MAX_DEPTH = 32;

const idLike = z.union([z.string(), z.number()]).transform((v) => String(v));

const blueprintModule = z.object({
  id: idLike,
  module: z.string(),
  metadata: z
    .object({ designer: z.object({ name: z.string().optional().catch(undefined) }).optional().catch(undefined) })
    .optional()
    .catch(undefined),
  filter: z.object({ name: z.string().nullish().catch(null) }).nullish().catch(null),
  routes: z
    .array(z.object({ flow: z.array(z.unknown()).max(MAX_WORKFLOW_STEPS).catch([]) }).nullable().catch(null))
    .max(MAX_STEP_OUTPUTS)
    .nullish()
    .catch(null),
  onerror: z.array(z.unknown()).max(MAX_WORKFLOW_STEPS).nullish().catch(null),
});

/** Make's internal app names that do not read as the names its editor shows. */
const APP_NAMES = new Map<string, string>([
  ['gateway', 'Webhooks'],
  ['util', 'Tools'],
  ['regexp', 'Text parser'],
  ['openai-gpt-3', 'OpenAI'],
]);

/** The built-in modules, by the names Make's editor gives them. */
const BUILTIN_NAMES = new Map<string, string>([
  ['BasicRouter', 'Router'],
  ['BasicFeeder', 'Iterator'],
  ['BasicAggregator', 'Array aggregator'],
]);

/** What a module is, in words: `google-sheets:addRow` → "Google Sheets · Add Row", `builtin:BasicRouter` → "Router". */
export function makeTypeLabel(module: string): string {
  const colon = module.indexOf(':');
  const app = colon < 0 ? module : module.slice(0, colon);
  // A trailing number is the module's version (`util:SetVariable2`), not part of its name.
  const action = colon < 0 ? '' : module.slice(colon + 1);
  const actionLabel = BUILTIN_NAMES.get(action) ?? humanize(action.replace(/\d+$/, ''));
  if (app === 'builtin') return actionLabel || 'Flow control';
  const appLabel = APP_NAMES.get(app) ?? humanize(app);
  return actionLabel ? `${appLabel} · ${actionLabel}` : appLabel;
}

type Walk = { readonly steps: EngineWorkflowStep[]; readonly links: EngineWorkflowLink[]; cut: boolean };

/** Where a flow is entered from: the module before it, and which of that module's ways out leads here. */
type Entry = { readonly from: string; readonly way: EngineWay | null };

/** One flow, in order; routes and error handlers are walked where they hang. */
function walkFlow(flow: readonly unknown[], walk: Walk, depth: number, entry: Entry | null): void {
  if (depth > MAX_DEPTH) {
    walk.cut = true;
    return;
  }
  let previous = entry;
  for (const raw of flow) {
    // Past the bound there is nothing more to keep; `boundedGraph` reports the cut.
    if (walk.steps.length > MAX_GRAPH_STEPS) return;
    const parsed = blueprintModule.safeParse(raw);
    if (!parsed.success) continue;
    const { id, module, metadata, filter, routes, onerror } = parsed.data;
    const type = makeTypeLabel(module);
    walk.steps.push({ id, name: clipLabel(metadata?.designer?.name ?? '') || type, type, starts: depth === 0 && previous === null, disabled: false });
    if (previous) {
      walk.links.push({ from: previous.from, to: id, kind: 'next', way: previous.way, condition: filter ? clipLabel(filter.name ?? '') : null });
    }
    (routes ?? []).forEach((route, index) => {
      if (route) walkFlow(route.flow, walk, depth + 1, { from: id, way: { kind: 'route', number: index + 1 } });
    });
    if (onerror && onerror.length > 0) walkFlow(onerror, walk, depth + 1, { from: id, way: { kind: 'error' } });
    previous = { from: id, way: null };
  }
}

/** A blueprint's `flow` → the port's graph. The first module of the main flow is where the scenario starts. */
export function blueprintGraph(flow: readonly unknown[]): EngineWorkflowGraph {
  const walk: Walk = { steps: [], links: [], cut: false };
  walkFlow(flow, walk, 0, null);
  const graph = boundedGraph(walk.steps, walk.links);
  return walk.cut ? { ...graph, truncated: true } : graph;
}
