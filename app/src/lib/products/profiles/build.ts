import { sha256Hex } from '@/lib/crypto/sha256';

import type { Limit, Profile } from '../manifest';
import { sealRelease, type Release } from '../release';
import { bytesOf, managedPackage, portablePackage } from './package';
import { portableDocument, type Portable } from './profile';
import { scanPackage, type Finding } from './scan';
import type { ProductSource } from './source';

/**
 * ── One source, one release, two builds ─────────────────────────────────────
 *
 * Both builds are made at once from one product source and named by their digests in one manifest, so the release's
 * digest is the id of both and neither can be changed alone (`NewVisionRust/MASTER-PLAN.md` §7). The portable package
 * is scanned as it will be handed over, and a build that finds anything makes no release at all: there is no way to ask
 * for one without the scan. Signing is another's work, on another machine: this only writes down what the facts say of it.
 */

export type Built =
  | { readonly ok: true; readonly release: Release; readonly artifacts: { readonly [profile in Profile]: Uint8Array } }
  | Extract<Portable, { ok: false }>
  | { readonly ok: false; readonly why: 'not-clean'; readonly findings: readonly Finding[] }
  | { readonly ok: false; readonly why: 'malformed' };

const artifactOf = async (name: Profile, bytes: Uint8Array) => ({ name, sha256: await sha256Hex(bytes), bytes: bytes.byteLength });

const functionLimit = (id: unknown) => ({ feature: id, state: 'unavailable', why: 'function-not-connected' }) satisfies Record<keyof Limit, unknown>;

/**
 * The release of a source. `facts` are the manifest's other members, read as strictly as any manifest: what the build
 * itself knows, its artifacts, its limits and that it may be exported, is written over whatever they say.
 */
export async function buildRelease(source: ProductSource, facts: object): Promise<Built> {
  const portable = portableDocument(source);
  if (!portable.ok) return portable;
  const pack = portablePackage(source, portable.document);
  const findings = scanPackage(pack, source);
  if (findings.length > 0) return { ok: false, why: 'not-clean', findings };

  const artifacts = { managed: bytesOf(managedPackage(source)), portable: bytesOf(pack) };
  const functions = 'functions' in facts && Array.isArray(facts.functions) ? facts.functions : [];
  const release = await sealRelease({
    ...facts,
    export: 'portable',
    limits: [...portable.limits, ...functions.map(functionLimit)],
    artifacts: [await artifactOf('managed', artifacts.managed), await artifactOf('portable', artifacts.portable)],
  });
  return release === null ? { ok: false, why: 'malformed' } : { ok: true, release, artifacts };
}
