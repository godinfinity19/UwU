import type { Profile } from '../manifest';
import { isArtifactOf, type Release } from '../release';
import { readPackage, type ProductPackage } from './package';

/**
 * ── What may be installed ───────────────────────────────────────────────────
 *
 * The one way from an artifact's bytes to a package something can run: they are the bytes the release names, and
 * somebody answers for the release. An unsigned one opens in a test and never on a customer's server. A release that
 * names a key is refused everywhere until its signature is checked here, for a key only named is no signature.
 */

/** Where it is to be installed. There is no other word and no default, so nobody installs without having said. */
export type Ground = 'test' | 'customer';

/** Made by `openArtifact` alone, so whatever runs one was let through. */
export type OpenArtifact = { readonly release: Release; readonly profile: Profile; readonly pack: ProductPackage };

export type OpenedArtifact =
  | { readonly ok: true; readonly artifact: OpenArtifact }
  | { readonly ok: false; readonly why: 'artifact' | 'unsigned' | 'signature-unchecked' };

export type ArtifactAsk = { readonly release: Release; readonly profile: Profile; readonly bytes: Uint8Array; readonly ground: Ground };

export async function openArtifact({ release, profile, bytes, ground }: ArtifactAsk): Promise<OpenedArtifact> {
  const pack = (await isArtifactOf(release.manifest, profile, bytes)) ? readPackage(bytes) : null;
  if (pack === null) return { ok: false, why: 'artifact' };
  if (release.manifest.signer !== 'unsigned') return { ok: false, why: 'signature-unchecked' };
  return ground === 'test' ? { ok: true, artifact: { release, profile, pack } } : { ok: false, why: 'unsigned' };
}
