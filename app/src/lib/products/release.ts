import { sha256Hex } from '@/lib/crypto/sha256';

import { readManifest, type Manifest } from './manifest';

/**
 * ── A release: a manifest known by its digest ───────────────────────────────
 *
 * An install, a run and a person's approval name a release by its digest and never by a number, so what was approved is
 * what runs, and a release of another organisation cannot be reached by guessing its version. The digest is taken of
 * the manifest as it was read, in the canonical JSON of RFC 8785, so the order a document was written in never makes it
 * another release.
 */

/** Made by `sealRelease` and `openRelease`, which is what makes its digest the manifest's own. */
export type Release = { readonly digest: string; readonly manifest: Manifest };

export type Opened = { readonly ok: true; readonly release: Release } | { readonly ok: false; readonly why: 'malformed' | 'digest' };

/** RFC 8785 for what a manifest holds, texts, whole numbers and nulls: members by their names' code units, no spaces. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const members = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${members.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(',')}}`;
}

/** The release a document describes, under the digest it is published with; null for a document that is no manifest. */
export async function sealRelease(document: unknown): Promise<Release | null> {
  const manifest = readManifest(document);
  if (manifest === null) return null;
  return { digest: await sha256Hex(canonicalJson(manifest)), manifest };
}

/** The release a document describes, only when it is the one published under `digest`. */
export async function openRelease(document: unknown, digest: string): Promise<Opened> {
  const release = await sealRelease(document);
  if (release === null) return { ok: false, why: 'malformed' };
  return release.digest === digest ? { ok: true, release } : { ok: false, why: 'digest' };
}

/** Whether these bytes are the artifact the manifest names, by its size and its digest. */
export async function isArtifactOf(manifest: Manifest, name: string, bytes: Uint8Array): Promise<boolean> {
  const artifact = manifest.artifacts.find((held) => held.name === name);
  return artifact !== undefined && artifact.bytes === bytes.byteLength && artifact.sha256 === (await sha256Hex(bytes));
}
