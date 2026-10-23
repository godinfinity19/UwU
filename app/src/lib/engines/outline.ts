import type { EngineWay, EngineWorkflowGraph, EngineWorkflowLink, EngineWorkflowStep } from '@/lib/engines/port';

/**
 * ── A workflow's shape, as something to read top to bottom ───────────────────
 *
 * The viewer shows a workflow as a list, not a canvas: a list reads the same
 * in both directions, on a phone, and to a screen reader. This module turns a
 * graph into that list.
 *
 * Each place a run can start opens a lane. A lane follows the run step by
 * step; where a step has more than one way out, the lane forks into branches,
 * each a lane of its own. A step is listed once, at the first place a run
 * reaches it, and numbered in that order; any other link to it — two branches
 * meeting again, or a loop going back — is a `jump` that names the number
 * instead of listing the step twice. The parts a step uses (an AI model, a
 * memory, a tool) are listed with it rather than as steps of their own.
 *
 * Pure and zod-free: it runs in the browser on the graph an action returned.
 */

export type NumberedStep = { readonly number: number; readonly step: EngineWorkflowStep };

export type OutlineEntry =
  | {
      readonly kind: 'step';
      readonly number: number;
      readonly step: EngineWorkflowStep;
      /** what this step uses, nested parts included, each listed once */
      readonly parts: readonly EngineWorkflowStep[];
      /** the condition on the link that led here, as `EngineWorkflowLink.condition` */
      readonly condition: string | null;
    }
  | {
      readonly kind: 'jump';
      readonly to: NumberedStep;
      /** `true` when the target is earlier on the same path — the run loops back */
      readonly back: boolean;
      readonly condition: string | null;
    }
  | { readonly kind: 'fork'; readonly branches: readonly OutlineBranch[] };

export type OutlineBranch = {
  readonly way: EngineWay | null;
  /** 1-based place among the fork's branches, for a branch whose way has no name */
  readonly position: number;
  readonly entries: readonly OutlineEntry[];
};

export type WorkflowOutline = {
  readonly lanes: readonly (readonly OutlineEntry[])[];
  /** steps listed — every step that is not only a part of another */
  readonly stepCount: number;
};

type Index = {
  readonly steps: ReadonlyMap<string, EngineWorkflowStep>;
  readonly next: ReadonlyMap<string, readonly EngineWorkflowLink[]>;
  readonly partsOf: ReadonlyMap<string, readonly string[]>;
  /** steps that only serve others — never a lane of their own */
  readonly partIds: ReadonlySet<string>;
  readonly reached: ReadonlySet<string>;
};

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function indexGraph(graph: EngineWorkflowGraph): Index {
  const steps = new Map(graph.steps.map((step) => [step.id, step] as const));
  const next = new Map<string, EngineWorkflowLink[]>();
  const partsOf = new Map<string, string[]>();
  const reached = new Set<string>();
  const serving = new Set<string>();
  for (const link of graph.links) {
    if (!steps.has(link.from) || !steps.has(link.to)) continue;
    if (link.kind === 'next') {
      push(next, link.from, link);
      reached.add(link.to);
    } else {
      push(partsOf, link.to, link.from);
      serving.add(link.from);
    }
  }
  // A step that serves another is a part unless a run also reaches it, or starts there.
  const partIds = new Set([...serving].filter((id) => !reached.has(id) && !steps.get(id)?.starts));
  return { steps, next, partsOf, partIds, reached };
}

/** Everything `id` uses, nested parts included, each once, in the order found. */
function partsUsedBy(index: Index, id: string): EngineWorkflowStep[] {
  const found: EngineWorkflowStep[] = [];
  const seen = new Set<string>([id]);
  const queue = [...(index.partsOf.get(id) ?? [])];
  while (queue.length > 0) {
    const partId = queue.shift();
    if (partId === undefined || seen.has(partId)) continue;
    seen.add(partId);
    const part = index.steps.get(partId);
    if (part) found.push(part);
    queue.push(...(index.partsOf.get(partId) ?? []));
  }
  return found;
}

/** Where lanes begin: the steps that start a run, then steps nothing leads to, then anything still unread. */
function laneStarts(graph: EngineWorkflowGraph, index: Index): EngineWorkflowStep[] {
  const steps = graph.steps.filter((step) => !index.partIds.has(step.id));
  return [
    ...steps.filter((step) => step.starts),
    ...steps.filter((step) => !step.starts && !index.reached.has(step.id)),
    ...steps.filter((step) => !step.starts && index.reached.has(step.id)),
  ];
}

/** The graph as lanes of numbered steps, forks and jumps — see the module comment. */
export function outlineOf(graph: EngineWorkflowGraph): WorkflowOutline {
  const index = indexGraph(graph);
  const numbers = new Map<string, number>();

  const walk = (startId: string, startCondition: string | null, ancestors: ReadonlySet<string>): OutlineEntry[] => {
    const entries: OutlineEntry[] = [];
    const path = new Set(ancestors);
    let id = startId;
    let condition = startCondition;
    for (;;) {
      const step = index.steps.get(id);
      if (!step) return entries;
      const known = numbers.get(id);
      if (known !== undefined) {
        entries.push({ kind: 'jump', to: { number: known, step }, back: path.has(id), condition });
        return entries;
      }
      const number = numbers.size + 1;
      numbers.set(id, number);
      path.add(id);
      entries.push({ kind: 'step', number, step, parts: partsUsedBy(index, id), condition });

      const out = index.next.get(id) ?? [];
      const only = out.length === 1 ? out[0] : undefined;
      if (only && only.way === null) {
        id = only.to;
        condition = only.condition;
        continue;
      }
      if (out.length > 0) {
        entries.push({
          kind: 'fork',
          branches: out.map((link, position) => ({ way: link.way, position: position + 1, entries: walk(link.to, link.condition, path) })),
        });
      }
      return entries;
    }
  };

  const lanes: OutlineEntry[][] = [];
  for (const start of laneStarts(graph, index)) {
    if (!numbers.has(start.id)) lanes.push(walk(start.id, null, new Set()));
  }
  return { lanes, stepCount: numbers.size };
}
