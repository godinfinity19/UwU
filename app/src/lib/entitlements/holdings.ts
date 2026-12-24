import type { TemplateId } from '@/lib/templates/catalog';

import type { Install } from './admission';
import { grantsInForce, termsAt, type Allowance, type Grant, type Terms } from './grants';
import { standings, type StandingsInput } from './standing';

/**
 * What an organisation holds, told to its people (W-222 (h), the owner's answer of 2026-12-20 to question 4): the
 * customer is told a smaller package is on its way and chooses which workflows stay, by removing others, before it
 * comes; one who does not choose keeps the oldest. Pure, and no rule of its own: which workflow runs is `standings`,
 * asked once for now and once for the moment the terms change.
 */

export type HeldInstall = {
  readonly id: string;
  readonly product: TemplateId;
  readonly units: number;
  readonly runs: boolean;
  /** it runs now and the change on its way pauses it, unless the customer makes room */
  readonly pauses: boolean;
};

export type Holding = {
  /** the grant's own id, which the customer's receipt carries */
  readonly grant: string;
  readonly allowance: Allowance | null;
  readonly products: readonly TemplateId[];
  /** epoch milliseconds, or `null` while the grant has no end */
  readonly endsAt: number | null;
  /** the units its workflows hold, paused ones included */
  readonly used: number;
  /** oldest first, the order in which they keep their places */
  readonly installs: readonly HeldInstall[];
  /** the next moment its terms change, and what it gives from then on */
  readonly coming: { readonly at: number; readonly allowance: Allowance | null; readonly products: readonly TemplateId[] } | null;
};

function giveTheSame(a: Terms, b: Terms): boolean {
  if (a.allowance?.ceiling !== b.allowance?.ceiling || a.allowance?.units !== b.allowance?.units) return false;
  return a.products.length === b.products.length && a.products.every((product, i) => product === b.products[i]);
}

/** The first moment after `now` and before the grant's end at which it gives something else than it does now. */
function comingTo(grant: Grant, now: number): Holding['coming'] {
  const current = termsAt(grant, now);
  const moments = grant.terms
    .flatMap(({ from }) => (from !== null && from > now && (grant.endsAt === null || from < grant.endsAt) ? [from] : []))
    .sort((a, b) => a - b);
  const at = moments.find((moment) => !giveTheSame(termsAt(grant, moment), current));
  if (at === undefined) return null;
  const { allowance, products } = termsAt(grant, at);
  return { at, allowance, products };
}

function runningAt(input: StandingsInput, now: number): ReadonlySet<string> {
  return new Set(standings({ ...input, now }).flatMap(({ install, runs }) => (runs ? [install.id] : [])));
}

function holdingOf(input: StandingsInput, grant: Grant): Holding {
  const under = input.installed.filter((install) => install.drawsOn === grant.id).sort((a: Install, b: Install) => a.at - b.at);
  const coming = comingTo(grant, input.now);
  const runs = runningAt(input, input.now);
  const stays = coming === null ? runs : runningAt(input, coming.at);
  const { allowance, products } = termsAt(grant, input.now);
  return {
    grant: grant.id,
    allowance,
    products,
    endsAt: grant.endsAt,
    used: under.reduce((sum, install) => sum + install.units, 0),
    installs: under.map(({ id, product, units }) => ({ id, product, units, runs: runs.has(id), pauses: runs.has(id) && !stays.has(id) })),
    coming,
  };
}

/** Every grant in force for the organisation at `input.now`, in the order they were given. */
export function holdingsOf(input: StandingsInput): readonly Holding[] {
  return grantsInForce(input.ledger, input.org, input.now).map((grant) => holdingOf(input, grant));
}
