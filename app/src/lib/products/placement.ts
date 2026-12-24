import { admit, type Install, type Refusal } from '@/lib/entitlements/admission';
import { fitsCapacity, type Resources, type Shortage } from '@/lib/entitlements/capacity';
import type { Ledger } from '@/lib/entitlements/grants';
import type { TierId } from '@/lib/entitlements/tiers';
import type { TemplateId } from '@/lib/templates/catalog';

import { releasesSeenBy } from './access';
import type { Release } from './release';

/**
 * ── Installing a release on a server the organisation has ───────────────────
 *
 * The three answers an install needs, in one place: the release exists for the organisation, a grant admits one more
 * install of its product (ADR-185), and the allocation has room for it beside what it holds (ADR-184). Whichever says
 * no is told apart, and none of them is an order: a server is bought, resized or ended by a person's own act, never
 * because a product did not fit (`NewVisionRust/MASTER-PLAN.md` §5 step 3).
 *
 * Pure, and only as fresh as the installs it is given: whoever records a placement does it as a compare-and-set on the
 * organisation's installs, as `admit` asks (`W-222`).
 */

/** One server slot an organisation holds, by its whole size. */
export type Allocation = { readonly id: string; readonly org: string; readonly size: Resources };

/** An install on an allocation, with the release it runs and the room it keeps while installed, paused or not. */
export type Placement = Install & {
  readonly allocation: string;
  /** the release's digest */
  readonly release: string;
  readonly resources: Resources;
};

export type PlacementInput = {
  readonly releases: readonly Release[];
  readonly ledger: Ledger;
  readonly org: string;
  readonly now: number;
  /** the company's ranking of its workflows */
  readonly tiers: ReadonlyMap<TemplateId, TierId>;
  /** everything the organisation has installed, on any allocation */
  readonly installed: readonly Placement[];
  readonly allocation: Allocation;
  /** the digest of the release to install */
  readonly release: string;
  /** the new install's id */
  readonly id: string;
};

export type Placing =
  | { readonly placed: true; readonly placement: Placement }
  /** another organisation's release or server is answered as one that does not exist */
  | { readonly placed: false; readonly why: 'unknown-release' | 'unknown-allocation' | Refusal }
  /** every resource that would run out, for the person to wait, remove something or choose a larger server */
  | { readonly placed: false; readonly why: 'no-room'; readonly short: readonly Shortage[] };

/** Installs one more release for `org` on `allocation` at `now`, or says what stands in the way. */
export function placeInstall(input: PlacementInput): Placing {
  const { org, now, installed, allocation } = input;
  const release = releasesSeenBy(input.releases, org).find(({ digest }) => digest === input.release);
  if (release === undefined) return { placed: false, why: 'unknown-release' };
  if (allocation.org !== org) return { placed: false, why: 'unknown-allocation' };

  const { product, resources } = release.manifest;
  const admission = admit({ ledger: input.ledger, org, now, installed, product, tiers: input.tiers });
  if (!admission.admitted) return { placed: false, why: admission.why };

  const beside = installed.filter((placement) => placement.allocation === allocation.id).map((placement) => placement.resources);
  const fit = fitsCapacity(allocation.size, beside, resources);
  if (!fit.fits) return { placed: false, why: 'no-room', short: fit.short };

  const { drawsOn, tier, units } = admission;
  return {
    placed: true,
    placement: { id: input.id, product, drawsOn, tier, units, at: now, allocation: allocation.id, release: release.digest, resources },
  };
}
