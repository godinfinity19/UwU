import { describe, expect, it } from 'vitest';

import { replacementOf, SOURCE } from '@/test/product-source';

import { portableDocument } from './profile';
import type { Point, ProductSource, Replacement } from './source';

/**
 * The points a profile may replace are the product's own list (`NewVisionRust/MASTER-PLAN.md` §7, "a build-time
 * allowlist of replaceable integration points"): a replacement anywhere else is refused, and so is one that leaves the
 * document in pieces.
 */

const withChange = (point: Point, change: Partial<Replacement>): ProductSource => ({
  ...SOURCE,
  portable: { ...SOURCE.portable, [point]: { ...replacementOf(SOURCE, point), ...change } },
});
const step = (name: string, parameters: object = {}) => ({ name, type: 'work', parameters });
const to = (node: string) => ({ main: [[{ node, type: 'main', index: 0 }]] });

describe('the portable document of a product', () => {
  it('has the points’ own steps in place of the company’s, and the core step for step', () => {
    const built = portableDocument(SOURCE);
    if (!built.ok) throw new Error(built.why);
    const byName = Object.fromEntries(built.document.nodes.map((node) => [node.name, node]));
    expect(Object.keys(byName).sort()).toEqual(['Hand it over', 'Keep the receipt', 'Started', 'Wait for the hour', 'Work']);
    expect(byName.Work).toBe(SOURCE.document.nodes.find(({ name }) => name === 'Work'));
    expect(byName.Started).toMatchObject({ type: 'set' });
    expect(built.document.connections).toEqual({
      'Wait for the hour': to('Started'),
      Started: to('Work'),
      Work: to('Hand it over'),
      'Hand it over': to('Keep the receipt'),
    });
    expect(built.document.settings).toEqual(SOURCE.document.settings);
  });

  it('carries what every point says the copy goes without', () => {
    const built = portableDocument(SOURCE);
    expect(built.ok && built.limits.map(({ feature }) => feature)).toEqual(['publishing', 'dashboard', 'managed-updates']);
  });
});

describe('a replacement outside the points', () => {
  it('is refused where it takes a core step’s name, another point’s, or one twice', () => {
    for (const name of ['Work', 'Started', 'Ask the dashboard', 'Keep the receipt']) {
      const source = withChange('delivery', { nodes: [...replacementOf(SOURCE, 'delivery').nodes, step(name)] });
      expect(portableDocument(source), name).toEqual({ ok: false, why: 'outside-points', at: name });
    }
  });

  it('is refused where it rewires a step that is not its own', () => {
    const source = withChange('delivery', { connections: { Work: to('Wait for the hour') } });
    expect(portableDocument(source)).toEqual({ ok: false, why: 'outside-points', at: 'Work' });
  });

  it('is refused where a point claims a step the document has not, or one another point has', () => {
    const points = (delivery: readonly string[]): ProductSource => ({ ...SOURCE, points: { ...SOURCE.points, delivery } });
    expect(portableDocument(points(['Hand it over', 'Nothing']))).toEqual({ ok: false, why: 'outside-points', at: 'Nothing' });
    expect(portableDocument(points(['Hand it over', 'Started']))).toEqual({ ok: false, why: 'outside-points', at: 'Started' });
  });
});

describe('a document left in pieces', () => {
  it('is refused where a step is handed on to, and is gone', () => {
    expect(portableDocument(withChange('delivery', { nodes: [], connections: {}, limits: replacementOf(SOURCE, 'publisher').limits }))).toEqual({
      ok: false,
      why: 'dangling',
      at: 'Work',
    });
  });

  it('is refused where a step reads another by name, and it is gone', () => {
    const readsGone = step('Hand it over', { deep: [{ value: "={{ $('Ask the dashboard').item.json }}" }] });
    expect(portableDocument(withChange('delivery', { nodes: [readsGone], connections: {} }))).toEqual({ ok: false, why: 'dangling', at: 'Hand it over' });
  });

  it('is refused where a point is empty and no limit says so', () => {
    expect(portableDocument(withChange('publisher', { limits: [] }))).toEqual({ ok: false, why: 'unsaid-gap', at: 'publisher' });
  });

  it('is whole where the product never had the point, and refused where it only says so', () => {
    const none = (point: Point): ProductSource => ({ ...SOURCE, portable: { ...SOURCE.portable, [point]: 'none' } });
    const built = portableDocument(none('publisher'));
    expect(built.ok && built.limits.map(({ feature }) => feature)).toEqual(['dashboard', 'managed-updates']);
    expect(portableDocument(none('identity'))).toEqual({ ok: false, why: 'unsaid-gap', at: 'identity' });
  });
});
