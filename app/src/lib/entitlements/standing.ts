import type { Install } from './admission';
import { termsAt, type Grant, type Ledger, type Terms } from './grants';
import { rankOf } from './tiers';

/**
 * Which installed workflows run at a moment (ADR-185, the owner's answer of 2026-12-20 to question 4). A workflow runs
 * while the grant it was installed under gives it, and a grant's terms can change: a smaller package taken at the end
 * of the period paid for pauses, from that moment, what it no longer holds. A paused workflow stays installed with its
 * settings and keeps its units, so it runs again when the organisation moves to a package that holds it, or removes
 * others to make room. Nothing here removes, stops or bills anything: the caller acts on the answer.
 */

export type Pause =
  /** the grant is unknown or another organisation's */
  | 'no-grant'
  | 'revoked'
  | 'ended'
  /** the terms in effect no longer name the product, or no longer give a package */
  | 'not-given'
  | 'above-ceiling'
  | 'allowance'
  /** the install's tier, units or time cannot be read, so it is never given room */
  | 'malformed';

export type Standing =
  | { readonly install: Install; readonly runs: true }
  | { readonly install: Install; readonly runs: false; readonly why: Pause };

export type StandingsInput = {
  readonly ledger: Ledger;
  readonly org: string;
  /** the database's time, the clock grants end and change by */
  readonly now: number;
  /** the organisation's installs that draw on grants */
  readonly installed: readonly Install[];
};

/** A whole time, and for a package's install a known tier and whole units; a product its grant names holds none. */
function isReadable(install: Install): boolean {
  if (!Number.isSafeInteger(install.at)) return false;
  if (install.tier === null) return true;
  return rankOf(install.tier) >= 0 && Number.isSafeInteger(install.units) && install.units >= 0;
}

/** Oldest first, ties by id, so the answer never depends on the order the installs were read in. */
function olderFirst(a: Install, b: Install): number {
  if (a.at !== b.at) return a.at - b.at;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function grantPause(grant: Grant, org: string, now: number): Pause | null {
  if (grant.org !== org) return 'no-grant';
  if (grant.revoked !== null) return 'revoked';
  if (grant.endsAt !== null && now >= grant.endsAt) return 'ended';
  return null;
}

/** Whether `install` runs under the terms in effect, taking its units from what its package has `left`. */
function placeOf(install: Install, terms: Terms, left: Map<string, number>): Pause | null {
  if (install.tier === null) return terms.products.includes(install.product) ? null : 'not-given';
  if (terms.allowance === null) return 'not-given';
  if (rankOf(install.tier) > rankOf(terms.allowance.ceiling)) return 'above-ceiling';
  const room = left.get(install.drawsOn) ?? terms.allowance.units;
  if (install.units > room) return 'allowance';
  left.set(install.drawsOn, room - install.units);
  return null;
}

function standingOf(input: StandingsInput, install: Install, left: Map<string, number>): Standing {
  const grant = input.ledger.grants.get(install.drawsOn);
  const why =
    grant === undefined ? 'no-grant' : (grantPause(grant, input.org, input.now) ?? placeOf(install, termsAt(grant, input.now), left));
  return why === null ? { install, runs: true } : { install, runs: false, why };
}

/**
 * Every install's standing at `input.now`, in the order given. When a package's allowance cannot hold every workflow
 * installed under it, the oldest keep their places: in the order they were installed, each runs if its tier is within
 * the ceiling and its units fit beside those running before it, so a small one can still run after a larger one that
 * no longer fits.
 */
export function standings(input: StandingsInput): readonly Standing[] {
  const left = new Map<string, number>();
  const found: Standing[] = input.installed.map((install) => ({ install, runs: false, why: 'malformed' }));
  const byAge = input.installed
    .map((install, place) => ({ install, place }))
    .filter(({ install }) => isReadable(install))
    .sort((a, b) => olderFirst(a.install, b.install));
  for (const { install, place } of byAge) found[place] = standingOf(input, install, left);
  return found;
}
