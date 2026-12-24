import { describe, expect, it } from 'vitest';

import { PLANTED } from '@/test/planted';
import { replacementOf, SOURCE } from '@/test/product-source';
import { SHORTS_DOCUMENT } from '@/test/releases';

import { isArtifactOf } from '../release';
import { buildRelease } from './build';
import { managedPackage, readPackage } from './package';
import type { ProductSource } from './source';

/** One release of one product: both builds, their digests in one manifest, under the one digest that names them. */

const FACTS = { ...SHORTS_DOCUMENT, functions: ['media.analyze'], signer: 'unsigned' };

const withPortable = (point: 'delivery' | 'trigger', change: object): ProductSource => ({
  ...SOURCE,
  portable: { ...SOURCE.portable, [point]: { ...replacementOf(SOURCE, point), ...change } },
});

async function built(source = SOURCE, facts: object = FACTS) {
  const answer = await buildRelease(source, facts);
  if (!answer.ok) throw new Error(answer.why);
  return answer;
}

describe('a release', () => {
  it('names both builds by their digests, so the one id it has is the id of both', async () => {
    const { release, artifacts } = await built();
    expect(release.manifest.artifacts.map(({ name }) => name)).toEqual(['managed', 'portable']);
    expect(await isArtifactOf(release.manifest, 'managed', artifacts.managed)).toBe(true);
    expect(await isArtifactOf(release.manifest, 'portable', artifacts.portable)).toBe(true);
    expect(await isArtifactOf(release.manifest, 'portable', artifacts.managed)).toBe(false);
    expect(readPackage(artifacts.managed)).toEqual(managedPackage(SOURCE));
  });

  it('is another release when either build changes, and the same one when nothing does', async () => {
    const { release } = await built();
    const [send, keep] = replacementOf(SOURCE, 'delivery').nodes;
    const portableOnly = await built(withPortable('delivery', { nodes: [send, { ...keep, parameters: { as: 'x' } }] }));
    expect((await built()).release.digest).toBe(release.digest);
    expect(portableOnly.release.digest).not.toBe(release.digest);
    expect(portableOnly.artifacts.managed).toEqual((await built()).artifacts.managed);
  });

  it('says what the portable copy goes without: at its points, and every function of the company', async () => {
    const { release } = await built();
    expect(release.manifest.export).toBe('portable');
    expect(release.manifest.limits).toEqual([
      { feature: 'dashboard', state: 'unavailable', why: 'company-side' },
      { feature: 'managed-updates', state: 'unavailable', why: 'company-side' },
      { feature: 'media.analyze', state: 'unavailable', why: 'function-not-connected' },
      { feature: 'publishing', state: 'unavailable', why: 'company-side' },
    ]);
  });
});

describe('a release that is not made', () => {
  it('is one whose replacement stands outside the points', async () => {
    const trespass = withPortable('delivery', { nodes: [...replacementOf(SOURCE, 'delivery').nodes, { name: 'Work', type: 'work', parameters: {} }] });
    expect(await buildRelease(trespass, FACTS)).toEqual({ ok: false, why: 'outside-points', at: 'Work' });
  });

  it('is one whose portable package holds a secret, whichever way it came in', async () => {
    const [start, set] = replacementOf(SOURCE, 'trigger').nodes;
    const inPoint = withPortable('trigger', { nodes: [{ ...start, parameters: { at: PLANTED.passes['a signed token'] } }, set] });
    const nodes = SOURCE.document.nodes.map((node) => (node.name === 'Work' ? { ...node, parameters: { of: PLANTED.credentials['a provider key'] } } : node));
    for (const source of [inPoint, { ...SOURCE, document: { ...SOURCE.document, nodes } }]) {
      const answer = await buildRelease(source, FACTS);
      expect(answer).toMatchObject({ ok: false, why: 'not-clean' });
      expect(answer).not.toHaveProperty('artifacts');
    }
  });

  it('is one whose facts are no manifest', async () => {
    expect(await buildRelease(SOURCE, { ...FACTS, signer: undefined })).toEqual({ ok: false, why: 'malformed' });
    expect(await buildRelease(SOURCE, { ...FACTS, command: 'sh' })).toEqual({ ok: false, why: 'malformed' });
  });
});
