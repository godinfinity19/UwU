import type { TemplateId } from '@/lib/templates/catalog';

import type { Allowance, Grant, Ledger } from './grants';
import { rankOf, TIER_UNITS, type TierId } from './tiers';

/**
 * Which workflow an organisation may install next, and what it holds (V6, ADR-185, the owner's answer of 2026-12-20).
 * Pure, like the fold it reads: the same grants and installs always give the same answer.
 *
 * A grant that names a product gives one install of it and holds no units, whatever any package's ceiling says: that
 * is a product bought alone, a bundle, or a product a package gives outright. A package gives a choice instead: any
 * workflow the company has ranked up to its ceiling tier, each holding its tier's units while it stays installed and
 * giving them back when it is removed. Room on the server is a separate check (`fitsCapacity`), and neither one orders
 * a server.
 *
 * The answer is only as fresh as the installs it is given: two admissions that read the same installs can both take
 * the last units, so whoever records an install does it as a compare-and-set on the organisation's installs (`W-222`).
 */

/** One workflow installed under a grant, with the units it was admitted with, which it keeps. */
export type Install = { readonly product: TemplateId; readonly drawsOn: string; readonly units: number };

export type Refusal =
  /** no unrevoked, unended grant of the organisation names the product or is a package */
  | 'no-right'
  /** every grant that names the product has it installed already, and no package takes another copy */
  | 'installed'
  /** the company has not ranked the product, so no package can take it */
  | 'unranked'
  | 'above-ceiling'
  | 'allowance'
  /** a package's installs carry units that are not whole, so its room cannot be known */
  | 'malformed';

/** When no package can take a workflow, the refusal that says most, weakest first: a record that is not whole wins. */
const PACKAGE_REFUSALS = ['above-ceiling', 'allowance', 'malformed'] as const satisfies readonly Refusal[];
type PackageRefusal = (typeof PACKAGE_REFUSALS)[number];

export type Admission =
  | { readonly admitted: true; readonly drawsOn: string; readonly units: number }
  | { readonly admitted: false; readonly why: Refusal };

export type AdmissionInput = {
  readonly ledger: Ledger;
  readonly org: string;
  readonly now: number;
  /** the organisation's installs that draw on grants */
  readonly installed: readonly Install[];
  readonly product: TemplateId;
  /** the company's ranking of its workflows; a product missing from it is unranked */
  readonly tiers: ReadonlyMap<TemplateId, TierId>;
};

type Package = Grant & { readonly allowance: Allowance };

function isActive(grant: Grant, org: string, now: number): boolean {
  return grant.org === org && grant.revoked === null && (grant.endsAt === null || now < grant.endsAt);
}

function louder(a: PackageRefusal | null, b: PackageRefusal): PackageRefusal {
  return a !== null && PACKAGE_REFUSALS.indexOf(a) > PACKAGE_REFUSALS.indexOf(b) ? a : b;
}

/** The units a package's installs hold, or `null` when one of them carries units that are not whole. */
function unitsHeldUnder(grant: Grant, installed: readonly Install[]): number | null {
  const under = installed.filter((install) => install.drawsOn === grant.id);
  if (!under.every((install) => Number.isSafeInteger(install.units) && install.units >= 0)) return null;
  return under.reduce((sum, install) => sum + install.units, 0);
}

function admitNamed(input: AdmissionInput, grants: readonly Grant[]): Admission | null {
  const named = grants.filter((grant) => grant.products.includes(input.product));
  const free = named.find(
    (grant) => !input.installed.some((install) => install.drawsOn === grant.id && install.product === input.product),
  );
  if (free !== undefined) return { admitted: true, drawsOn: free.id, units: 0 };
  return named.length > 0 ? { admitted: false, why: 'installed' } : null;
}

/** Packages by ceiling, lowest first, so a higher ceiling keeps its units for what only it opens; ties in grant order. */
function packagesOf(grants: readonly Grant[]): Package[] {
  return grants
    .filter((grant): grant is Package => grant.allowance !== null)
    .sort((a, b) => rankOf(a.allowance.ceiling) - rankOf(b.allowance.ceiling));
}

function admitFromPackage(input: AdmissionInput, grants: readonly Grant[]): Admission | null {
  const tier = input.tiers.get(input.product);
  let why: PackageRefusal | null = null;
  for (const grant of packagesOf(grants)) {
    if (tier === undefined || rankOf(tier) < 0) return { admitted: false, why: 'unranked' };
    if (rankOf(tier) > rankOf(grant.allowance.ceiling)) {
      why = louder(why, 'above-ceiling');
      continue;
    }
    const cost = TIER_UNITS[tier];
    const held = unitsHeldUnder(grant, input.installed);
    if (held === null) why = louder(why, 'malformed');
    else if (held + cost <= grant.allowance.units) return { admitted: true, drawsOn: grant.id, units: cost };
    else why = louder(why, 'allowance');
  }
  return why === null ? null : { admitted: false, why };
}

/**
 * Admits one more install of `product` for `org` at `now`: through a grant that names it first, then through the
 * package with the lowest ceiling that opens its tier and still holds its units. When nothing admits it, a refusal
 * from a grant that names the product outranks a package's, since the organisation already holds that product.
 */
export function admit(input: AdmissionInput): Admission {
  const grants = [...input.ledger.grants.values()].filter((grant) => isActive(grant, input.org, input.now));
  const named = admitNamed(input, grants);
  if (named?.admitted === true) return named;
  const chosen = admitFromPackage(input, grants);
  if (chosen?.admitted === true) return chosen;
  return named ?? chosen ?? { admitted: false, why: 'no-right' };
}

/**
 * Whether a workflow already installed keeps its right at `now`: the grant it was installed under is the
 * organisation's, unrevoked and not ended, and names the product or is a package. An install keeps the units it was
 * admitted with, so a later ranking never stops a workflow already running; a refunded package stops its workflows,
 * and admitting one again under another grant is a new decision.
 */
export function holds(input: {
  readonly ledger: Ledger;
  readonly org: string;
  readonly now: number;
  readonly install: Install;
}): boolean {
  const grant = input.ledger.grants.get(input.install.drawsOn);
  if (grant === undefined || !isActive(grant, input.org, input.now)) return false;
  return grant.products.includes(input.install.product) || grant.allowance !== null;
}
