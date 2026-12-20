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

/** Where a grant came from. Only the test adapter exists; a paid source joins after the owner settles the model. */
export type GrantSource = 'test';
export type RevokeReason = 'refund' | 'chargeback' | 'withdrawn';

/**
 * What a package lets an organisation choose (ADR-185): any workflow up to the `ceiling` tier, while the units its
 * installed workflows hold stay within `units`. The terms are written into the grant when it is sold, so a later
 * change to a package's terms never changes a grant already given.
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
  | { readonly kind: 'revoked'; readonly key: string; readonly org: string; readonly grant: string; readonly reason: RevokeReason };

export type Revocation = { readonly reason: RevokeReason; readonly key: string };

export type Grant = {
  readonly id: string;
  readonly org: string;
  readonly products: readonly TemplateId[];
  readonly allowance: Allowance | null;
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

/** A revoke that arrived before its grant, waiting to be applied when the grant is recorded. */
export type HeldRevoke = { readonly org: string; readonly revocation: Revocation };

export type Ledger = {
  readonly grants: ReadonlyMap<string, Grant>;
  readonly receipts: ReadonlyMap<string, Receipt>;
  readonly waiting: ReadonlyMap<string, readonly HeldRevoke[]>;
  /** identical deliveries of an event already recorded */
  readonly repeats: number;
  readonly conflicts: readonly Conflict[];
};

export type Rights = { readonly has: boolean; readonly through: readonly string[] };

type Fold = {
  grants: Map<string, Grant>;
  receipts: Map<string, Receipt>;
  waiting: Map<string, HeldRevoke[]>;
  repeats: number;
  conflicts: Conflict[];
};

function productsOf(event: Extract<GrantEvent, { kind: 'granted' }>): TemplateId[] {
  return [...new Set(event.products)].sort();
}

function fingerprintOf(event: GrantEvent): string {
  if (event.kind === 'revoked') return JSON.stringify([event.kind, event.org, event.grant, event.reason]);
  const terms = event.allowance === null ? null : [event.allowance.ceiling, event.allowance.units];
  return JSON.stringify([event.kind, event.org, event.grant, productsOf(event), terms, event.source, event.endsAt]);
}

/** Splits the revokes that arrived before their grant: the first from the grant's own organisation applies. */
function claimHeld(fold: Fold, grant: string, org: string): Revocation | null {
  let revocation: Revocation | null = null;
  for (const held of fold.waiting.get(grant) ?? []) {
    if (held.org !== org) fold.conflicts.push({ key: held.revocation.key, why: 'foreign-grant' });
    else if (revocation !== null) fold.conflicts.push({ key: held.revocation.key, why: 'already-revoked' });
    else revocation = held.revocation;
  }
  fold.waiting.delete(grant);
  return revocation;
}

/** Whole units under a known tier: a package that is anything else gives nothing rather than unlimited room. */
function isWholeAllowance(allowance: Allowance): boolean {
  return Number.isSafeInteger(allowance.units) && allowance.units >= 0 && rankOf(allowance.ceiling) >= 0;
}

function applyGranted(fold: Fold, event: Extract<GrantEvent, { kind: 'granted' }>): Receipt['outcome'] {
  if (event.allowance !== null && !isWholeAllowance(event.allowance)) {
    fold.conflicts.push({ key: event.key, why: 'malformed' });
    return 'refused';
  }
  const existing = fold.grants.get(event.grant);
  if (existing !== undefined) {
    fold.conflicts.push({ key: event.key, why: existing.org === event.org ? 'grant-exists' : 'foreign-grant' });
    return 'refused';
  }
  fold.grants.set(event.grant, {
    id: event.grant,
    org: event.org,
    products: productsOf(event),
    allowance: event.allowance,
    source: event.source,
    endsAt: event.endsAt,
    grantedBy: event.key,
    revoked: claimHeld(fold, event.grant, event.org),
  });
  return 'applied';
}

function applyRevoked(fold: Fold, event: Extract<GrantEvent, { kind: 'revoked' }>): Receipt['outcome'] {
  const revocation: Revocation = { reason: event.reason, key: event.key };
  const existing = fold.grants.get(event.grant);
  if (existing === undefined) {
    fold.waiting.set(event.grant, [...(fold.waiting.get(event.grant) ?? []), { org: event.org, revocation }]);
    return 'held';
  }
  if (existing.org !== event.org || existing.revoked !== null) {
    fold.conflicts.push({ key: event.key, why: existing.org !== event.org ? 'foreign-grant' : 'already-revoked' });
    return 'refused';
  }
  fold.grants.set(event.grant, { ...existing, revoked: revocation });
  return 'applied';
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
    const outcome = event.kind === 'granted' ? applyGranted(fold, event) : applyRevoked(fold, event);
    fold.receipts.set(event.key, { outcome, fingerprint });
  }
  return fold;
}

/** The grants that give `org` the use of `product` at `now`, in the order they were granted. */
export function rightsFor(ledger: Ledger, org: string, product: TemplateId, now: number): Rights {
  const through = [...ledger.grants.values()]
    .filter((grant) => grant.org === org && grant.revoked === null && (grant.endsAt === null || now < grant.endsAt))
    .filter((grant) => grant.products.includes(product))
    .map((grant) => grant.id);
  return { has: through.length > 0, through };
}
