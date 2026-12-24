import { describe, expect, it } from 'vitest';

import { ABC_SHA256, PRIVATE_REPORT_DOCUMENT, REPORT_DOCUMENT } from '@/test/releases';

import { isArtifactOf, openRelease, sealRelease } from './release';

/**
 * A release is known by the digest of its manifest (`NewVisionRust/MASTER-PLAN.md` §9, "approval bound to org +
 * revision + digest"): the same content is the same release however it was written, and any other content is another.
 */

describe('the digest a release is known by', () => {
  /** `REPORT_DOCUMENT` in RFC 8785's canonical form, digested by Python's `hashlib`. */
  const REPORT_DIGEST = 'd822cbeb926f13875eadcb4371aaa0e9beb130455329cda447297a81f91a01f8';

  it('is the SHA-256 of its canonical form', async () => {
    expect((await sealRelease(REPORT_DOCUMENT))?.digest).toBe(REPORT_DIGEST);
  });

  it('does not depend on the order members or sets were written in', async () => {
    const backwards = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(backwards).reverse();
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, backwards(member)]).reverse());
    };
    expect((await sealRelease(backwards(REPORT_DOCUMENT)))?.digest).toBe(REPORT_DIGEST);
  });

  it('changes with every member of the document', async () => {
    const [managed] = REPORT_DOCUMENT.artifacts;
    const portable = { ...REPORT_DOCUMENT, export: 'portable', artifacts: [managed, { ...managed, name: 'portable' }] };
    const changes: Record<string, unknown> = {
      product: 'lead-capture',
      version: 2,
      edition: PRIVATE_REPORT_DOCUMENT.edition,
      source: '0'.repeat(40),
      settings: [1, 2],
      engines: [{ id: 'n8n', from: '2.0.0', below: null }],
      components: [{ id: 'media', from: '1.0.0', below: null }],
      capabilities: ['email'],
      functions: ['clip-words'],
      resources: { ...REPORT_DOCUMENT.resources, stages: 2 },
      triggers: ['manual'],
      destinations: ['youtube'],
      approval: 'each-delivery',
      artifacts: [{ name: 'managed', sha256: ABC_SHA256, bytes: 4 }],
      signer: '2f'.repeat(32),
    };
    const later = { ...REPORT_DOCUMENT, version: 3 };
    const digests = await Promise.all(
      [
        REPORT_DOCUMENT,
        ...Object.entries(changes).map(([member, value]) => ({ ...REPORT_DOCUMENT, [member]: value })),
        portable,
        { ...portable, limits: [{ feature: 'publishing', state: 'unavailable', why: 'company-side' }] },
        later,
        { ...later, rollback: 1 },
        { ...later, migratesFrom: [1] },
      ].map(async (document) => (await sealRelease(document))?.digest),
    );
    expect(digests).not.toContain(undefined);
    expect(new Set(digests).size).toBe(digests.length);
    expect([...Object.keys(changes), 'v', 'export', 'limits', 'rollback', 'migratesFrom'].sort()).toEqual(Object.keys(REPORT_DOCUMENT).sort());
  });

  it('opens a release only as the digest it was published under', async () => {
    expect(await openRelease(REPORT_DOCUMENT, REPORT_DIGEST)).toMatchObject({ ok: true, release: { digest: REPORT_DIGEST } });
    expect(await openRelease({ ...REPORT_DOCUMENT, version: 2 }, REPORT_DIGEST)).toEqual({ ok: false, why: 'digest' });
    expect(await openRelease({ ...REPORT_DOCUMENT, command: 'sh' }, REPORT_DIGEST)).toEqual({ ok: false, why: 'malformed' });
    expect(await sealRelease({ ...REPORT_DOCUMENT, command: 'sh' })).toBeNull();
  });
});

describe('the bytes of an artifact', () => {
  const abc = new TextEncoder().encode('abc');

  it('are the release’s only with the digest and the size it names', async () => {
    const release = await sealRelease(REPORT_DOCUMENT);
    if (release === null) throw new Error('the document is a release');
    expect(await isArtifactOf(release.manifest, 'managed', abc)).toBe(true);
    expect(await isArtifactOf(release.manifest, 'managed', new TextEncoder().encode('abd'))).toBe(false);
    expect(await isArtifactOf(release.manifest, 'portable', abc)).toBe(false);
    const longer = await sealRelease({ ...REPORT_DOCUMENT, artifacts: [{ name: 'managed', sha256: ABC_SHA256, bytes: 4 }] });
    expect(longer && (await isArtifactOf(longer.manifest, 'managed', abc))).toBe(false);
  });
});
