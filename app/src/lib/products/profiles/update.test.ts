import { describe, expect, it } from 'vitest';

import { SOURCE } from '@/test/product-source';
import { REPORT_DOCUMENT } from '@/test/releases';

import { buildRelease } from './build';
import { openArtifact, type OpenArtifact } from './install';
import type { ProductDocument, ProductSource, Step } from './source';
import { offerUpdate, takeUpdate, type UpdateAsk } from './update';

/**
 * A new release and a customer's own copy (`NewVisionRust/MASTER-PLAN.md` §7, "Manual ownership"): it is shown before
 * it is taken, and an edited copy is never written over without the person's yes to what they were shown.
 */

const WORK = 'Work';

const withWork = (source: ProductSource, change: Partial<Step>): ProductSource => ({
  ...source,
  document: { ...source.document, nodes: source.document.nodes.map((node) => (node.name === WORK ? { ...node, ...change } : node)) },
});

async function shipped(source: ProductSource, version: number, migratesFrom: readonly number[] = []): Promise<OpenArtifact> {
  const built = await buildRelease(source, { ...REPORT_DOCUMENT, version, migratesFrom, signer: 'unsigned' });
  if (!built.ok) throw new Error(built.why);
  const opened = await openArtifact({ release: built.release, profile: 'portable', bytes: built.artifacts.portable, ground: 'test' });
  if (!opened.ok) throw new Error(opened.why);
  return opened.artifact;
}

const documentOf = ({ pack }: OpenArtifact) => pack.files['steps.json'] as ProductDocument;
const edited = (document: ProductDocument, name: string, change: Partial<Step>): ProductDocument => ({
  ...document,
  nodes: document.nodes.map((node) => (node.name === name ? { ...node, ...change } : node)),
});

const NEXT = withWork(SOURCE, { parameters: { of: 'a week' } });
const base = await shipped(SOURCE, 1);
const next = await shipped(NEXT, 2, [1]);
const ask = (members: Partial<UpdateAsk> = {}): UpdateAsk => ({ file: 'steps.json', base, copy: documentOf(base), next, ...members });

describe('what an update would change', () => {
  it('is shown step by step, and nothing is taken by asking', async () => {
    const offered = await offerUpdate(ask());
    expect(offered).toMatchObject({ ok: true, offer: { from: base.release.digest, to: next.release.digest, edits: [], preview: [{ step: WORK, change: 'changed' }] } });
  });

  it('tells the customer’s own edits from the release’s, a step added, taken out or wired otherwise', async () => {
    const copy = documentOf(base);
    const { 'Hand it over': _cut, ...connections } = copy.connections;
    const mine: ProductDocument = {
      ...copy,
      nodes: [...copy.nodes.filter(({ name }) => name !== 'Keep the receipt'), { name: 'My step', type: 'set', parameters: {} }],
      connections,
    };
    const offered = await offerUpdate(ask({ copy: mine }));
    expect(offered.ok && offered.offer.edits).toEqual([
      { step: 'Hand it over', change: 'rewired' },
      { step: 'Keep the receipt', change: 'removed' },
      { step: 'My step', change: 'added' },
    ]);
    expect(offered.ok && offered.offer.preview).toEqual([
      { step: 'Hand it over', change: 'rewired' },
      { step: 'Keep the receipt', change: 'added' },
      { step: 'My step', change: 'removed' },
      { step: WORK, change: 'changed' },
    ]);
  });

  it('does not take for an edit what an engine or its owner had to fill in: ids, places, keys', async () => {
    const copy = edited(documentOf(base), WORK, { id: 'e-1', position: [40, 40], credentials: { key: { id: 'c-1' } }, webhookId: 'w-1' });
    expect(await offerUpdate(ask({ copy }))).toMatchObject({ ok: true, offer: { edits: [] } });
  });

  it('counts the copy’s settings among its owner’s edits', async () => {
    const offered = await offerUpdate(ask({ copy: { ...documentOf(base), settings: { order: 'v2' } } }));
    expect(offered).toMatchObject({ ok: true, offer: { edits: [{ step: null, change: 'settings' }] } });
  });

  it('is not offered for a copy it cannot read whole', async () => {
    const copy = documentOf(base);
    for (const unread of [null, 'x', { ...copy, nodes: undefined }, { ...copy, nodes: [...copy.nodes, copy.nodes[0]] }]) {
      expect(await offerUpdate(ask({ copy: unread }))).toEqual({ ok: false, why: 'not-a-copy' });
    }
  });

  it('is offered only along a way the new release says it can take', async () => {
    const skips = await shipped(NEXT, 3, [2]);
    expect(await offerUpdate(ask({ next: skips }))).toEqual({ ok: false, why: 'no-way' });
    expect(await offerUpdate(ask({ base: next, copy: documentOf(next), next: base }))).toEqual({ ok: false, why: 'no-way' });
  });

  it('is offered only between two portable builds of one product', async () => {
    expect(await offerUpdate(ask({ next: { ...next, profile: 'managed' } }))).toEqual({ ok: false, why: 'not-a-copy' });
    const other = { ...next, release: { ...next.release, manifest: { ...next.release.manifest, product: 'content-repost' as const } } };
    expect(await offerUpdate(ask({ next: other }))).toEqual({ ok: false, why: 'not-a-copy' });
  });
});

describe('taking an update', () => {
  const mine = edited(documentOf(base), WORK, { parameters: { of: 'my own way' } });
  const yesTo = async (asked: UpdateAsk) => {
    const offered = await offerUpdate(asked);
    if (!offered.ok) throw new Error(offered.why);
    return { copy: offered.offer.copy, to: offered.offer.to };
  };

  it('gives the new document to a copy nobody edited', async () => {
    expect(await takeUpdate(ask(), null)).toEqual({ ok: true, document: documentOf(next) });
  });

  it('is refused for an edited copy without a yes, and the copy is as it was', async () => {
    const before = structuredClone(mine);
    expect(await takeUpdate(ask({ copy: mine }), null)).toEqual({ ok: false, why: 'edited' });
    expect(mine).toEqual(before);
  });

  it('is given to an edited copy whose owner said yes to what they were shown', async () => {
    expect(await takeUpdate(ask({ copy: mine }), await yesTo(ask({ copy: mine })))).toEqual({ ok: true, document: documentOf(next) });
  });

  it('is refused on a yes to another copy or to another release', async () => {
    const yes = await yesTo(ask({ copy: mine }));
    const since = edited(mine, 'Started', { parameters: { what: 'another day' } });
    expect(await takeUpdate(ask({ copy: since }), yes)).toEqual({ ok: false, why: 'edited' });
    const later = await shipped(withWork(SOURCE, { parameters: { of: 'a month' } }), 3, [1]);
    expect(await takeUpdate(ask({ copy: mine, next: later }), yes)).toEqual({ ok: false, why: 'edited' });
  });
});
