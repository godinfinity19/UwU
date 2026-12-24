import { sealRelease, type Release } from '@/lib/products/release';

/**
 * Two products' release documents as a publisher would write them: Long to Shorts, and the daily operations report with
 * a private edition of it. Every value is made up; only the shape is the product's (`lib/products/manifest.ts`).
 */

export const ORG_A = '3f0a1c52-7b7e-4c0e-9d55-0a1b2c3d4e5f';
export const ORG_B = '9c8b7a65-4d3e-4f21-8a90-1f2e3d4c5b6a';

/** SHA-256 of the three bytes "abc" (FIPS 180-4's own example), standing for the bytes of an artifact. */
export const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

export const REPORT_DOCUMENT = {
  v: 1,
  product: 'daily-report',
  version: 1,
  edition: { kind: 'public' },
  source: '6beb5654a0c1d2e3f405162738495a6b7c8d9e0f',
  settings: [1],
  engines: [{ id: 'n8n', from: '2.0.0', below: '3.0.0' }],
  components: [],
  capabilities: ['sheets', 'email'],
  functions: [],
  resources: { millicpus: 250, memoryMb: 512, scratchMb: 1_000, stages: 1 },
  triggers: ['schedule', 'manual'],
  destinations: ['test'],
  approval: 'none',
  export: 'managed-only',
  limits: [],
  artifacts: [{ name: 'managed', sha256: ABC_SHA256, bytes: 3 }],
  signer: '1f'.repeat(32),
  migratesFrom: [],
  rollback: null,
};

export const SHORTS_DOCUMENT = {
  ...REPORT_DOCUMENT,
  product: 'content-repost',
  components: [{ id: 'media', from: '1.0.0', below: null }],
  capabilities: ['video', 'social'],
  functions: ['clip-words'],
  resources: { millicpus: 2_000, memoryMb: 4_096, scratchMb: 120_000, stages: 1 },
  triggers: ['manual', 'watch'],
  destinations: ['youtube', 'facebook'],
  approval: 'each-delivery',
};

/** The report as made for organisation A alone. */
export const PRIVATE_REPORT_DOCUMENT = { ...REPORT_DOCUMENT, edition: { kind: 'private', org: ORG_A } };

/** The release a document describes, for a test whose document is known to be one. */
export async function sealed(document: unknown): Promise<Release> {
  const release = await sealRelease(document);
  if (release === null) throw new Error('the document is not a release');
  return release;
}
