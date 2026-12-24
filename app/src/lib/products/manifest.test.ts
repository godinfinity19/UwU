import { describe, expect, it } from 'vitest';

import { ABC_SHA256, PRIVATE_REPORT_DOCUMENT, REPORT_DOCUMENT, SHORTS_DOCUMENT } from '@/test/releases';

import { readManifest } from './manifest';

/**
 * What a product release says of itself (`NewVisionRust/MASTER-PLAN.md` §7 "Minimum manifest", backlog D): one
 * versioned document read strictly, known by the digest of its one spelling, so an install, an approval and a run all
 * name the same release and nothing in it can change unseen.
 */

/** A document with some members written otherwise. */
const withMembers = (members: Record<string, unknown>): unknown => ({ ...REPORT_DOCUMENT, ...members });

describe('reading a release manifest', () => {
  it('reads each product’s release and a private edition of one', () => {
    for (const document of [REPORT_DOCUMENT, SHORTS_DOCUMENT, PRIVATE_REPORT_DOCUMENT]) {
      expect(readManifest(document)?.product).toBe(document.product);
    }
  });

  it('refuses a member it does not name, wherever it sits, and a member left out', () => {
    expect(readManifest(withMembers({ command: 'sh' }))).toBeNull();
    expect(readManifest(withMembers({ edition: { kind: 'public', org: 'everyone' } }))).toBeNull();
    expect(readManifest(withMembers({ resources: { ...REPORT_DOCUMENT.resources, gpus: 1 } }))).toBeNull();
    expect(readManifest(withMembers({ signer: undefined }))).toBeNull();
    expect(readManifest(withMembers({ v: 2 }))).toBeNull();
  });

  it('refuses a component, an engine, a capability or an artifact named twice', () => {
    const media = { id: 'media', from: '1.0.0', below: null };
    expect(readManifest(withMembers({ components: [media, { ...media, from: '2.0.0' }] }))).toBeNull();
    const [n8n] = REPORT_DOCUMENT.engines;
    expect(readManifest(withMembers({ engines: [n8n, n8n] }))).toBeNull();
    expect(readManifest(withMembers({ capabilities: ['email', 'email'] }))).toBeNull();
    const [artifact] = REPORT_DOCUMENT.artifacts;
    expect(readManifest(withMembers({ artifacts: [artifact, { ...artifact, bytes: 4 }] }))).toBeNull();
  });

  it('refuses a digest that is not 64 lowercase hex digits', () => {
    const [artifact] = REPORT_DOCUMENT.artifacts;
    for (const sha256 of ['', ABC_SHA256.slice(1), ABC_SHA256.toUpperCase(), `${ABC_SHA256.slice(1)}g`, `sha256:${ABC_SHA256}`]) {
      expect(readManifest(withMembers({ artifacts: [{ ...artifact, sha256 }] })), sha256).toBeNull();
    }
  });

  it('refuses versions no engine could satisfy, compared as numbers and not as text', () => {
    const engine = (from: string, below: string | null) => readManifest(withMembers({ engines: [{ id: 'n8n', from, below }] }));
    expect(engine('2.9.0', '2.10.0')).not.toBeNull();
    expect(engine('2.0.0', null)).not.toBeNull();
    expect(engine('2.10.0', '2.9.0')).toBeNull();
    expect(engine('2.0.0', '2.0.0')).toBeNull();
    expect(engine('2.0', null)).toBeNull();
  });

  it('goes back only to a release before it, and migrates only from ones before it', () => {
    expect(readManifest(withMembers({ version: 3, rollback: 2, migratesFrom: [1, 2] }))).not.toBeNull();
    expect(readManifest(withMembers({ version: 3, rollback: 3 }))).toBeNull();
    expect(readManifest(withMembers({ version: 3, migratesFrom: [4] }))).toBeNull();
  });

  it('refuses a resource profile no server could be measured against', () => {
    const profile = (members: object) => readManifest(withMembers({ resources: { ...REPORT_DOCUMENT.resources, ...members } }));
    expect(profile({ memoryMb: -1 })).toBeNull();
    expect(profile({ memoryMb: 0.5 })).toBeNull();
    expect(profile({ memoryMb: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it('refuses a release with nothing to run, no way to start or nowhere to deliver', () => {
    for (const list of ['settings', 'engines', 'triggers', 'destinations', 'artifacts']) {
      expect(readManifest(withMembers({ [list]: [] })), list).toBeNull();
    }
  });
});
