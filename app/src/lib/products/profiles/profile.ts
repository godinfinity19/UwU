import type { Limit } from '../manifest';

import { POINTS, type Point, type ProductDocument, type ProductSource, type Replacement, type Step } from './source';
import { everyMember } from './walk';

/**
 * ── The document a portable copy runs ───────────────────────────────────────
 *
 * The company's own document, with the steps each point owns taken out and the portable ones put in. A replacement may
 * neither touch a step no point owns nor wire one, so what a customer is handed is the product and not a variant of it:
 * the step the core hands on to, or reads, keeps its name whatever stands in its place. A document that would no
 * longer hold together is refused here, and never found out on a customer's engine.
 */

export type Portable =
  | { readonly ok: true; readonly document: ProductDocument; readonly limits: readonly Limit[] }
  /**
   * `outside-points`: a step no point owns was claimed, replaced or rewired; `dangling`: a step hands on to, or reads,
   * one that is gone; `unsaid-gap`: a point has nothing in its place and no limit says so. `at` is the step or the point.
   */
  | { readonly ok: false; readonly why: 'outside-points' | 'dangling' | 'unsaid-gap'; readonly at: string };

/** A step read by its name in an expression: `$('Name')`, a quote inside the name escaped. */
const READ_BY_NAME = /\$\((['"])((?:\\.|(?!\1)[^\\])+)\1\)/g;

const replacements = ({ portable }: ProductSource): readonly (readonly [Point, Replacement])[] =>
  POINTS.flatMap((point) => {
    const change = portable[point];
    return change === 'none' ? [] : [[point, change] as const];
  });

/** The first point with nothing in its place and no limit to say so; or that is said never to have been, and has steps. */
function unsaidGap({ points, portable }: ProductSource): Point | undefined {
  return POINTS.find((point) => {
    const change = portable[point];
    return change === 'none' ? points[point].length > 0 : change.nodes.length === 0 && change.limits.length === 0;
  });
}

/** The first step a point claims that is not in the document, or that an earlier point has. */
function misclaimed({ document, points }: ProductSource): string | undefined {
  const free = new Set(document.nodes.map(({ name }) => name));
  return POINTS.flatMap((point) => points[point]).find((name) => !free.delete(name));
}

/** The first replacing step under a name that is not its point's to give, or that is wired without being its point's. */
function trespasser(source: ProductSource): string | undefined {
  const given = new Set<string>();
  const inDocument = new Set(source.document.nodes.map(({ name }) => name));
  for (const [point, { nodes, connections }] of replacements(source)) {
    const isTaken = (name: string): boolean => given.has(name) || (inDocument.has(name) && !source.points[point].includes(name));
    for (const { name } of nodes) {
      if (isTaken(name)) return name;
      given.add(name);
    }
    const wired = Object.keys(connections).find((from) => !nodes.some(({ name }) => name === from));
    if (wired !== undefined) return wired;
  }
  return undefined;
}

function readsOf(step: Step): readonly string[] {
  return [...everyMember(step.parameters)].flatMap(({ value }) =>
    typeof value === 'string' ? [...value.matchAll(READ_BY_NAME)].map(([, , name = '']) => name.replace(/\\(.)/g, '$1')) : [],
  );
}

/** The first step that hands on to one the document has not, or reads one. */
function dangling({ nodes, connections }: ProductDocument): string | undefined {
  const here = new Set(nodes.map(({ name }) => name));
  const needs = (step: Step): readonly string[] => [...(connections[step.name]?.main ?? []).flat().map(({ node }) => node), ...readsOf(step)];
  return nodes.find((step) => needs(step).some((name) => !here.has(name)))?.name;
}

/** The document the portable build ships, and what the copy goes without; or the first thing that makes it no copy of the product. */
export function portableDocument(source: ProductSource): Portable {
  const { document, points } = source;
  const owned = new Set(POINTS.flatMap((point) => points[point]));
  const outside = misclaimed(source) ?? trespasser(source);
  if (outside !== undefined) return { ok: false, why: 'outside-points', at: outside };
  const gap = unsaidGap(source);
  if (gap !== undefined) return { ok: false, why: 'unsaid-gap', at: gap };

  const changes = replacements(source).map(([, change]) => change);
  const kept = Object.entries(document.connections).filter(([from]) => !owned.has(from));
  const built: ProductDocument = {
    ...document,
    nodes: [...document.nodes.filter(({ name }) => !owned.has(name)), ...changes.flatMap(({ nodes }) => nodes)],
    connections: Object.fromEntries([...kept, ...changes.flatMap(({ connections }) => Object.entries(connections))]),
  };
  const loose = dangling(built);
  return loose === undefined ? { ok: true, document: built, limits: changes.flatMap(({ limits }) => limits) } : { ok: false, why: 'dangling', at: loose };
}
