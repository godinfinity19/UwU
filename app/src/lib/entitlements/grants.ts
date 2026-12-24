import type { TemplateId } from '@/lib/templates/catalog';

import { rankOf, type TierId } from './tiers';

/**
 * Who may use which product (V6 slice 5, ADR-184): a fold over grant events in the order they were recorded, pure, so
 * the same history always gives the same rights. It decides rights only. Nothing here orders, resizes or cancels a
 * server, and no event is trusted for having arrived: the adapter that records one parses it at its boundary and, for
 * a paid source, checks the provider's signature, amount and account first (`NewVisionRust/MASTER-PLAN.md` §5).
 *
 * A grant id is one namespace across organisations, because a provider's subscription id is: an event that names a
 * grant another organisation holds is refused and recorded, never applied to either.
 */

/** Where a grant came from. Only the test source exists, and only where a setting allows it; a paid one joins with its adapter. */
export type GrantSource = 'test';
export const REVOKE_REASONS = ['refund', 'chargeback', 'withdrawn'] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

/**
 * What a package lets an organisation choose (ADR-185): any workflow up to the `ceiling` tier, while the units its
 * installed workflows hold stay within `units`. The terms are written into the grant when it is sold, so the company
 * changing what a package offers never changes a grant already given; only the organisation's own change of package
 * does, from the moment the change takes effect (`changed`).
 */
export type Allowance = { readonly ceiling: TierId; readonly units: number };

export type GrantEvent =
  | {
      readonly kind: 'granted';
      readonly key: string;
      readonly org: string;
      readonly grant: string;
      /** products given by name: one bought alone, a bundle, or those a package gives outright */
      readonly products: readonly TemplateId[];
      /** a package's choice, or `null` for a grant that gives only the products it names */
      readonly allowance: Allowance | null;
      readonly source: GrantSource;
      /** epoch milliseconds, exclusive; `null` while the grant has no end */
      readonly endsAt: number | null;
    }
  | {
      /** the grant's terms from `from` on: a smaller package at the end of the period paid for, or a larger one now */
      readonly kind: 'changed';
      readonly key: string;
      readonly org: string;
      readonly grant: string;
      /** epoch milliseconds the terms take effect */
      readonly from: number;
      readonly products: readonly TemplateId[];
      readonly allowance: Allowance | null;
    }
  | { readonly kind: 'revoked'; readonly key: string; readonly org: string; readonly grant: string; readonly reason: RevokeReason };

type Granted = Extract<GrantEvent, { kind: 'granted' }>;
type Changed = Extract<GrantEvent, { kind: 'changed' }>;

export type Revocation = { readonly reason: RevokeReason; readonly key: string };

/** What a grant gives from a moment on; `from` is `null` for the terms it was granted with. */
export type Terms = {
  readonly from: number | null;
  readonly products: readonly TemplateId[];
  readonly allowance: Allowance | null;
};

/** Terms a change set, which always take effect at a moment. */
type Change = Terms & { readonly from: number };

export type Grant = {
  readonly id: string;
  readonly org: string;
  /** the terms it was granted with, then every change in the order it was recorded */
  readonly terms: readonly [Terms, ...Terms[]];
  readonly source: GrantSource;
  readonly endsAt: number | null;
  readonly grantedBy: string;
  /** kept with its reason, never deleted, so a refund leaves a record */
  readonly revoked: Revocation | null;
};

/** What an event did when it arrived: `held` is a revoke waiting for a grant not recorded yet. */
export type Receipt = { readonly outcome: 'applied' | 'held' | 'refused'; readonly fingerprint: string };

export type Conflict = {
  readonly key: string;
  readonly why: 'key-reused' | 'foreign-grant' | 'grant-exists' | 'already-revoked' | 'malformed';
};

/** A revoke or a change that arrived before its grant, waiting to be applied, in order, when the grant is recorded. */
export type Held =
  | { readonly kind: 'revoked'; readonly org: string; readonly revocation: Revocation }
  | { readonly kind: 'changed'; readonly org: string; readonly key: string; readonly terms: Change };

export type Ledger = {
  readonly grants: ReadonlyMap<string, Grant>;
  readonly receipts: ReadonlyMap<string, Receipt>;
  readonly waiting: ReadonlyMap<string, readonly Held[]>;
  /** identical deliveries of an event already recorded */
  readonly repeats: number;
  readonly conflicts: readonly Conflict[];
};

export type Rights = { readonly has: boolean; readonly through: readonly string[] };

type Fold = {
  grants: Map<string, Grant>;
  receipts: Map<string, Receipt>;
  waiting: Map<string, Held[]>;
  repeats: number;
  conflicts: Conflict[];
};

function productsOf(event: Granted | Changed): TemplateId[] {
  return [...new Set(event.products)].sort();
}

function termsOf(event: Granted | Changed): Terms {
  return { from: event.kind === 'changed' ? event.from : null, products: productsOf(event), allowance: event.allowance };
}

function fingerprintOf(event: GrantEvent): string {
  if (event.kind === 'revoked') return JSON.stringify([event.kind, event.org, event.grant, event.reason]);
  const terms = event.allowance === null ? null : [event.allowance.ceiling, event.allowance.units];
  const head = [event.kind, event.org, event.grant, productsOf(event), terms];
  return JSON.stringify(event.kind === 'changed' ? [...head, event.from] : [...head, event.source, event.endsAt]);
}

/**
 * Whether two events say the same thing, whatever their keys: an event delivered again under the key it was recorded
 * with is a repeat when it says the same, and a conflict when it says anything else.
 */
export function isSameEvent(a: GrantEvent, b: GrantEvent): boolean {
  return fingerprintOf(a) === fingerprintOf(b);
}

function withTerms(grant: Grant, change: Change): Grant {
  return { ...grant, terms: [...grant.terms, change] };
}

/**
 * The terms `grant` gives at `now`: those of the last change recorded whose moment has come, or the terms it was
 * granted with. A change recorded later wins from its own moment on, so a customer who changes their mind before the
 * period ends, or takes a larger package at once, leaves only their last choice.
 */
export function termsAt(grant: Grant, now: number): Terms {
  let inEffect = grant.terms[0];
  for (const terms of grant.terms) if (terms.from === null || terms.from <= now) inEffect = terms;
  return inEffect;
}

/**
 * Applies, in the order they arrived, the revokes and changes that came before their grant: only its own
 * organisation's count, the first revoke wins, and nothing changes a grant after it is revoked.
 */
function applyHeld(fold: Fold, grant: Grant): Grant {
  let applied = grant;
  for (const held of fold.waiting.get(grant.id) ?? []) {
    const key = held.kind === 'revoked' ? held.revocation.key : held.key;
    if (held.org !== grant.org) fold.conflicts.push({ key, why: 'foreign-grant' });
    else if (applied.revoked !== null) fold.conflicts.push({ key, why: 'already-revoked' });
    else applied = held.kind === 'revoked' ? { ...applied, revoked: held.revocation } : withTerms(applied, held.terms);
  }
  fold.waiting.delete(grant.id);
  return applied;
}

/** Whole units under a known tier: a package that is anything else gives nothing rather than unlimited room. */
function isWholeAllowance(allowance: Allowance): boolean {
  return Number.isSafeInteger(allowance.units) && allowance.units >= 0 && rankOf(allowance.ceiling) >= 0;
}

function applyGranted(fold: Fold, event: Granted): Receipt['outcome'] {
  if (event.allowance !== null && !isWholeAllowance(event.allowance)) {
    fold.conflicts.push({ key: event.key, why: 'malformed' });
    return 'refused';
  }
  const existing = fold.grants.get(event.grant);
  if (existing !== undefined) {
    fold.conflicts.push({ key: event.key, why: existing.org === event.org ? 'grant-exists' : 'foreign-grant' });
    return 'refused';
  }
  const granted: Grant = {
    id: event.grant,
    org: event.org,
    terms: [termsOf(event)],
    source: event.source,
    endsAt: event.endsAt,
    grantedBy: event.key,
    revoked: null,
  };
  fold.grants.set(event.grant, applyHeld(fold, granted));
  return 'applied';
}

function hold(fold: Fold, grant: string, held: Held): Receipt['outcome'] {
  fold.waiting.set(grant, [...(fold.waiting.get(grant) ?? []), held]);
  return 'held';
}

function applyChanged(fold: Fold, event: Changed): Receipt['outcome'] {
  const isWhole = event.allowance === null || isWholeAllowance(event.allowance);
  if (!Number.isSafeInteger(event.from) || event.from < 0 || !isWhole) {
    fold.conflicts.push({ key: event.key, why: 'malformed' });
    return 'refused';
  }
  const terms: Change = { ...termsOf(event), from: event.from };
  const existing = fold.grants.get(event.grant);
  if (existing === undefined) return hold(fold, event.grant, { kind: 'changed', org: event.org, key: event.key, terms });
  if (existing.org !== event.org || existing.revoked !== null) {
    fold.conflicts.push({ key: event.key, why: existing.org !== event.org ? 'foreign-grant' : 'already-revoked' });
    return 'refused';
  }
  fold.grants.set(event.grant, withTerms(existing, terms));
  return 'applied';
}

function applyRevoked(fold: Fold, event: Extract<GrantEvent, { kind: 'revoked' }>): Receipt['outcome'] {
  const revocation: Revocation = { reason: event.reason, key: event.key };
  const existing = fold.grants.get(event.grant);
  if (existing === undefined) return hold(fold, event.grant, { kind: 'revoked', org: event.org, revocation });
  if (existing.org !== event.org || existing.revoked !== null) {
    fold.conflicts.push({ key: event.key, why: existing.org !== event.org ? 'foreign-grant' : 'already-revoked' });
    return 'refused';
  }
  fold.grants.set(event.grant, { ...existing, revoked: revocation });
  return 'applied';
}

function applyEvent(fold: Fold, event: GrantEvent): Receipt['outcome'] {
  if (event.kind === 'granted') return applyGranted(fold, event);
  if (event.kind === 'changed') return applyChanged(fold, event);
  return applyRevoked(fold, event);
}

/**
 * Folds grant events, oldest first. An event whose key was seen with the same contents is a repeat and changes
 * nothing; the same key with other contents is a conflict and changes nothing either.
 */
export function foldGrants(events: readonly GrantEvent[]): Ledger {
  const fold: Fold = { grants: new Map(), receipts: new Map(), waiting: new Map(), repeats: 0, conflicts: [] };
  for (const event of events) {
    const fingerprint = fingerprintOf(event);
    const seen = fold.receipts.get(event.key);
    if (seen !== undefined) {
      if (seen.fingerprint === fingerprint) fold.repeats += 1;
      else fold.conflicts.push({ key: event.key, why: 'key-reused' });
      continue;
    }
    const outcome = applyEvent(fold, event);
    fold.receipts.set(event.key, { outcome, fingerprint });
  }
  return fold;
}

/** The grants of `org` in force at `now`, neither revoked nor ended, in the order they were granted. */
export function grantsInForce(ledger: Ledger, org: string, now: number): Grant[] {
  return [...ledger.grants.values()].filter(
    (grant) => grant.org === org && grant.revoked === null && (grant.endsAt === null || now < grant.endsAt),
  );
}

/** The grants that give `org` the use of `product` at `now`, in the order they were granted. */
export function rightsFor(ledger: Ledger, org: string, product: TemplateId, now: number): Rights {
  const through = grantsInForce(ledger, org, now)
    .filter((grant) => termsAt(grant, now).products.includes(product))
    .map((grant) => grant.id);
  return { has: through.length > 0, through };
}
