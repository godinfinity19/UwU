import type { z } from 'zod';

/**
 * ── The ledger of function calls (`MASTER-PLAN.md` §8) ─────────────────────
 *
 * A call is reserved, run and settled once. These are its rules, pure over what the store holds and the store's own
 * moment, so that a table applies them inside one transaction. A reservation is `running` until an answer arrives.
 * Once its end has passed, or the executor cannot tell what happened, it is `unresolved`: it still holds its units, and
 * only an answer about what happened moves it. Time alone frees nothing.
 */

export type VaultFunction = {
  readonly id: string;
  readonly version: number;
  /** what one call reserves and, when it succeeds, is charged */
  readonly units: number;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
  readonly disabled: boolean;
  /** `none`: a lost call can have done nothing outside, and nobody was given its answer */
  readonly effects: 'none' | 'outside';
  /** the longest its input may be, written out, when the common bound is too small for it */
  readonly maxInputLength?: number;
  /** what a schema cannot say: whether an output answers this input */
  readonly fits?: (input: unknown, output: unknown) => boolean;
};

/** A consumer's own right to one version of one function. */
export type ConsumerGrant = {
  readonly id: string;
  readonly org: string;
  readonly consumer: string;
  readonly fn: string;
  readonly version: number;
  readonly budgetUnits: number;
  /** epoch milliseconds by the store's clock, exclusive */
  readonly expiresAt: number;
  readonly revoked: boolean;
};

export type Address = { readonly org: string; readonly consumer: string; readonly requestId: string };

/** When a call ended, by the store's clock, and who said so when it did not end by itself. */
export type Ended = { readonly endedAt: number; readonly resolvedBy: string | null };

export type Invocation = Address & {
  /** the digest of what was asked, so that a request id means one body */
  readonly fingerprint: string;
  readonly grant: string;
  readonly fn: string;
  readonly version: number;
  readonly units: number;
  readonly expiresAt: number;
} & (
    | { readonly state: 'running' | 'unresolved' }
    | ({ readonly state: 'settled'; readonly output: unknown } & Ended)
    | ({ readonly state: 'released'; readonly why: 'failed' | 'bad-output' } & Ended)
    /** settled, and its answer emptied since: charged as before */
    | ({ readonly state: 'forgotten' } & Ended)
  );

/** How long an answer is kept for a repeated request to read. */
export const KEPT_ANSWER_MS = 7 * 24 * 60 * 60 * 1000;

export type ExecuteAsk = {
  /** whose call it is, for an executor that keeps its own allowance */
  readonly org: string;
  /** stable for one request of one consumer, for an executor that can refuse to run a thing twice */
  readonly invocation: string;
  readonly fn: string;
  readonly version: number;
  readonly input: unknown;
};

/** `failed` says it certainly did not run; anything less certain is `unknown`. */
export type ExecuteOutcome =
  | { readonly kind: 'done'; readonly output: unknown }
  | { readonly kind: 'failed' }
  | { readonly kind: 'unknown' };

/** What the store shows of one consumer at one moment, to be read and written as one. */
export type View = {
  readonly now: number;
  readonly grants: readonly ConsumerGrant[];
  readonly existing: Invocation | null;
  /** units a grant's calls hold or were charged: every call of it that was not released */
  readonly used: (grant: string) => number;
};

export type Step<T> = { readonly write?: Invocation; readonly result: T };

export type Refusal = 'no-right' | 'revoked' | 'expired' | 'conflict' | 'quota';

export type Reservation =
  | { readonly kind: 'refused'; readonly why: Refusal }
  | { readonly kind: 'reserved'; readonly invocation: Invocation }
  | { readonly kind: 'known'; readonly invocation: Invocation; readonly now: number };

export type Wanted = Address & {
  readonly fingerprint: string;
  readonly fn: VaultFunction;
  readonly lastsMs: number;
};

/** Why none of a consumer's grants stands, or those that do. */
function standing(view: View, fn: VaultFunction): readonly ConsumerGrant[] | Refusal {
  const named = view.grants.filter((grant) => grant.fn === fn.id && grant.version === fn.version);
  if (named.length === 0) return 'no-right';
  const kept = named.filter((grant) => !grant.revoked);
  if (kept.length === 0) return 'revoked';
  const live = kept.filter((grant) => view.now < grant.expiresAt);
  return live.length === 0 ? 'expired' : live;
}

/** The right is checked first, the record next and the budget last: a spent quota still answers what it already did. */
export function decideReserve(view: View, wanted: Wanted): Step<Reservation> {
  const { fn, fingerprint, lastsMs, org, consumer, requestId } = wanted;
  const refused = (why: Refusal): Step<Reservation> => ({ result: { kind: 'refused', why } });
  const live = standing(view, fn);
  if (typeof live === 'string') return refused(live);
  if (view.existing !== null) {
    if (view.existing.fingerprint !== fingerprint) return refused('conflict');
    return { result: { kind: 'known', invocation: view.existing, now: view.now } };
  }
  // a price of nothing or less would pass any budget, and the comparison admits nothing when the budget is no number
  const isPriced = Number.isSafeInteger(fn.units) && fn.units > 0;
  const grant = live.find((candidate) => isPriced && view.used(candidate.id) + fn.units <= candidate.budgetUnits);
  if (grant === undefined) return refused('quota');
  const invocation: Invocation = {
    org,
    consumer,
    requestId,
    fingerprint,
    grant: grant.id,
    fn: fn.id,
    version: fn.version,
    units: fn.units,
    expiresAt: view.now + lastsMs,
    state: 'running',
  };
  return { write: invocation, result: { kind: 'reserved', invocation } };
}

export type Finding =
  | { readonly state: 'settled'; readonly output: unknown }
  | { readonly state: 'released'; readonly why: 'failed' | 'bad-output' }
  /** charged, with no answer to keep: a person's word that it ran */
  | { readonly state: 'forgotten' }
  | { readonly state: 'unresolved' };

/** A call that ended is final: whatever arrives after changes nothing and reads what stands. */
export function isFinal(invocation: Invocation): boolean {
  return invocation.state !== 'running' && invocation.state !== 'unresolved';
}

function identityOf(invocation: Invocation) {
  const { org, consumer, requestId, fingerprint, grant, fn, version, units, expiresAt } = invocation;
  return { org, consumer, requestId, fingerprint, grant, fn, version, units, expiresAt };
}

export function decideFinish(existing: Invocation, finding: Finding, now: number, by: string | null = null): Step<Invocation> {
  if (isFinal(existing)) return { result: existing };
  const ended = finding.state === 'unresolved' ? {} : { endedAt: now, resolvedBy: by };
  const invocation = { ...identityOf(existing), ...finding, ...ended } as Invocation;
  return { write: invocation, result: invocation };
}

/** A settled answer past its days is emptied. True when this step empties it. */
export function decideForget(existing: Invocation | null, now: number): Step<boolean> {
  if (existing?.state !== 'settled' || now < existing.endedAt + KEPT_ANSWER_MS) return { result: false };
  const { endedAt, resolvedBy } = existing;
  return { write: { ...identityOf(existing), state: 'forgotten', endedAt, resolvedBy }, result: true };
}

export function isOverdue(invocation: Invocation, now: number): boolean {
  return invocation.state === 'unresolved' || (invocation.state === 'running' && !(now < invocation.expiresAt));
}
