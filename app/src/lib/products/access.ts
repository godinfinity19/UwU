import type { Install } from '@/lib/entitlements/admission';
import { rightsFor, type Ledger } from '@/lib/entitlements/grants';
import { standings } from '@/lib/entitlements/standing';

import type { OpenArtifact } from './profiles/install';
import type { Release } from './release';

/**
 * ── Who sees a release, and who runs it ─────────────────────────────────────
 *
 * Two questions that never answer each other. A release's edition says who it exists for: everyone, or one organisation
 * it was made for. A grant says who may use its product, and names the product alone, so a private edition is sold and
 * refunded as the product it is (ADR-184). Pure: whoever asks passes an organisation taken from the session, never
 * one a request named.
 */

/** What starting a run of a release takes: made by `passFor` and `passOfCopy`, so work that asks for one was allowed to start. */
export type RunPass = {
  readonly org: string;
  readonly release: Release;
  /** the grants the right is held through */
  readonly through: readonly string[];
};

export type Access =
  | { readonly ok: true; readonly pass: RunPass }
  /** `unknown`: no such release for this organisation, said alike of one that is another's and one nobody has */
  | { readonly ok: false; readonly why: 'unknown' | 'no-right' };

export type AccessInput = {
  readonly releases: readonly Release[];
  readonly ledger: Ledger;
  readonly org: string;
  readonly now: number;
  /** the organisation's installs that draw on grants */
  readonly installed: readonly Install[];
  /** the digest of the release asked for */
  readonly release: string;
};

function existsFor({ manifest: { edition } }: Release, org: string): boolean {
  return edition.kind === 'public' || edition.org === org;
}

/** The releases that exist for `org`, in the order given: the catalogue's, and those made for it alone. */
export function releasesSeenBy(releases: readonly Release[], org: string): readonly Release[] {
  return releases.filter((release) => existsFor(release, org));
}

/** The release `org` names by its digest; one that is another's is undefined, as one nobody has. */
export function releaseSeenBy(releases: readonly Release[], org: string, digest: string): Release | undefined {
  return releasesSeenBy(releases, org).find((release) => release.digest === digest);
}

/** The packages an install of the product runs under now: a package gives a right to what was chosen from it only. */
function packagesRunning(input: AccessInput, release: Release): readonly string[] {
  return standings(input)
    .filter(({ install, runs }) => runs && install.product === release.manifest.product)
    .map(({ install }) => install.drawsOn);
}

/** The pass to run a release: it exists for the organisation, and a grant in force gives the organisation its product. */
export function passFor(input: AccessInput): Access {
  const release = releaseSeenBy(input.releases, input.org, input.release);
  if (release === undefined) return { ok: false, why: 'unknown' };
  const named = rightsFor(input.ledger, input.org, release.manifest.product, input.now).through;
  const through = [...new Set([...named, ...packagesRunning(input, release)])];
  return through.length > 0 ? { ok: true, pass: { org: input.org, release, through } } : { ok: false, why: 'no-right' };
}

/**
 * The pass of a copy its owner runs. Nobody is asked, because a copy that was handed over is its owner's for good and has
 * nobody to ask; so only the portable build has one, and a private edition's only for the organisation it was made for.
 */
export function passOfCopy({ release, profile }: Pick<OpenArtifact, 'release' | 'profile'>, owner: string): RunPass | null {
  return profile === 'portable' && existsFor(release, owner) ? { org: owner, release, through: [] } : null;
}
