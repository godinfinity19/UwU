import { describe, expect, it } from 'vitest';

import { replacementOf, SOURCE } from '@/test/product-source';

import { bytesOf, managedPackage, portablePackage, readPackage, SETUP_FILE } from './package';
import { portableDocument } from './profile';

/** What each build ships, before anything is said of whether it may. */

function portable() {
  const built = portableDocument(SOURCE);
  if (!built.ok) throw new Error(built.why);
  return portablePackage(SOURCE, built.document);
}

describe('the managed package', () => {
  it('is the product’s document as it is, and nothing beside it', () => {
    expect(managedPackage(SOURCE)).toEqual({ files: { 'steps.json': SOURCE.document } });
  });
});

describe('the portable package', () => {
  it('holds no reference to a stored credential, and says which steps need one of the customer’s own', () => {
    const { files } = portable();
    expect(Object.keys(files)).toEqual(['steps.json', SETUP_FILE]);
    expect(JSON.stringify(files['steps.json'])).not.toContain('credentials');
    expect(files[SETUP_FILE]).toEqual({ connections: [{ type: 'key', name: 'Your key', nodes: ['Hand it over'] }] });
  });

  it('names a connection once, with every step that uses it', () => {
    const [sends] = replacementOf(SOURCE, 'delivery').nodes;
    const document = { ...SOURCE.document, nodes: ['One', 'Two'].map((name) => ({ ...sends!, name })) };
    expect(portablePackage(SOURCE, document).files[SETUP_FILE]).toEqual({ connections: [{ type: 'key', name: 'Your key', nodes: ['One', 'Two'] }] });
  });

  it('leaves a credential it cannot read where it is, for the scan to refuse, and never drops it unsaid', () => {
    const document = { ...SOURCE.document, nodes: [{ ...SOURCE.document.nodes[0]!, credentials: { key: 'k-1' } }] };
    expect(portablePackage(SOURCE, document).files).toMatchObject({ 'steps.json': { nodes: [{ credentials: { key: 'k-1' } }] } });
  });

  it('leaves the engine’s own webhook id out', () => {
    const document = { ...SOURCE.document, nodes: SOURCE.document.nodes.map((node) => ({ ...node, webhookId: 'w-1' })) };
    expect(JSON.stringify(portablePackage(SOURCE, document))).not.toContain('w-1');
  });
});

describe('a package as bytes', () => {
  it('is read back as it was, and is the same bytes however it was built', () => {
    const pack = portable();
    expect(readPackage(bytesOf(pack))).toEqual(pack);
    const backwards = { files: Object.fromEntries(Object.entries(pack.files).reverse()) };
    expect(bytesOf(backwards)).toEqual(bytesOf(pack));
  });

  it('is null for bytes that are no package', () => {
    const text = (content: string) => readPackage(new TextEncoder().encode(content));
    for (const content of ['', '{', '[]', '{"files":[]}', '{"files":{},"script":"x"}']) expect(text(content), content).toBeNull();
    expect(readPackage(new Uint8Array([0xff, 0xfe]))).toBeNull();
  });
});
