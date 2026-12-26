import { z } from 'zod';

import { canonicalJson, digestOf } from '@/lib/crypto/canonical';

import {
  decideFinish,
  decideReserve,
  isOverdue,
  type Address,
  type ExecuteAsk,
  type ExecuteOutcome,
  type Finding,
  type Invocation,
  type Refusal,
  type VaultFunction,
} from './ledger';
import type { VaultStore } from './store';

/**
 * ── One call of a Vault function ───────────────────────────────────────────
 *
 * A consumer asks with its own identity, which the transport has already proved. A server's management identity is
 * refused: it is never read as a consumer's, and nothing here can install, change or restart anything. The executor
 * behind the port holds whatever it needs to run; none of it passes through here.
 */

export const RESERVATION_MS = 5 * 60 * 1000;
const MOST_INPUT_LENGTH = 16_000;

export type Caller =
  | { readonly kind: 'consumer'; readonly org: string; readonly consumer: string }
  | { readonly kind: 'management'; readonly server: string };

export type VaultDeps = {
  readonly store: VaultStore;
  readonly executor: { readonly execute: (ask: ExecuteAsk) => Promise<ExecuteOutcome> };
  readonly functions: readonly VaultFunction[];
};

export type Answer =
  | { readonly ok: true; readonly output: unknown; readonly charged: number; readonly replayed: boolean }
  | {
      readonly ok: false;
      readonly why:
        | Refusal
        | 'not-a-consumer'
        | 'malformed'
        | 'unknown-function'
        | 'disabled'
        | 'bad-input'
        | 'in-progress'
        | 'unresolved'
        | 'failed'
        | 'bad-output'
        | 'forgotten';
    };

export const callSchema = z.strictObject({
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  fn: z.string().min(1).max(64),
  version: z.number().int().positive(),
  input: z.unknown(),
});

type Admitted = { readonly address: Address; readonly fn: VaultFunction; readonly input: unknown };

/** Everything that can be refused before the store is asked. */
function admit(deps: VaultDeps, caller: Caller, body: unknown): Admitted | Extract<Answer, { ok: false }> {
  if (caller.kind !== 'consumer') return { ok: false, why: 'not-a-consumer' };
  const call = callSchema.safeParse(body);
  if (!call.success) return { ok: false, why: 'malformed' };
  const fn = deps.functions.find((one) => one.id === call.data.fn && one.version === call.data.version);
  if (fn === undefined) return { ok: false, why: 'unknown-function' };
  if (fn.disabled) return { ok: false, why: 'disabled' };
  const input = fn.input.safeParse(call.data.input);
  if (!input.success || canonicalJson(input.data).length > (fn.maxInputLength ?? MOST_INPUT_LENGTH)) return { ok: false, why: 'bad-input' };
  const address = { org: caller.org, consumer: caller.consumer, requestId: call.data.requestId };
  return { address, fn, input: input.data };
}

/** What a recorded call answers at `now`. */
function answerOf(invocation: Invocation, now: number, replayed: boolean): Answer {
  if (invocation.state === 'settled') return { ok: true, output: invocation.output, charged: invocation.units, replayed };
  if (invocation.state === 'released') return { ok: false, why: invocation.why };
  if (invocation.state === 'forgotten') return { ok: false, why: 'forgotten' };
  return { ok: false, why: isOverdue(invocation, now) ? 'unresolved' : 'in-progress' };
}

/** `input` is what was asked, when the one who says the outcome still has it. */
export function findingOf(fn: VaultFunction, outcome: ExecuteOutcome, input?: unknown): Finding {
  if (outcome.kind === 'unknown') return { state: 'unresolved' };
  if (outcome.kind === 'failed') return { state: 'released', why: 'failed' };
  const output = fn.output.safeParse(outcome.output);
  const answers = output.success && (input === undefined || (fn.fits?.(input, output.data) ?? true));
  return answers ? { state: 'settled', output: output.data } : { state: 'released', why: 'bad-output' };
}

async function execute(deps: VaultDeps, { address, fn, input }: Admitted): Promise<ExecuteOutcome> {
  const invocation = await digestOf([address.org, address.consumer, address.requestId]);
  try {
    return await deps.executor.execute({ org: address.org, invocation, fn: fn.id, version: fn.version, input });
  } catch {
    // a broken connection says nothing of whether the function ran
    return { kind: 'unknown' };
  }
}

export async function invokeFunction(deps: VaultDeps, caller: Caller, body: unknown): Promise<Answer> {
  const admitted = admit(deps, caller, body);
  if ('ok' in admitted) return admitted;
  const { address, fn, input } = admitted;
  const fingerprint = await digestOf([fn.id, fn.version, input]);
  const wanted = { ...address, fingerprint, fn, lastsMs: RESERVATION_MS };
  const reservation = await deps.store.transact(address, (view) => decideReserve(view, wanted));
  if (reservation.kind === 'refused') return { ok: false, why: reservation.why };
  if (reservation.kind === 'known') return answerOf(reservation.invocation, reservation.now, true);
  const finding = findingOf(fn, await execute(deps, admitted), input);
  // the record reserved above is still there, and it is running no longer, so no moment changes what it answers
  const final = await deps.store.transact(address, (view) => decideFinish(view.existing!, finding, view.now));
  return answerOf(final, Number.POSITIVE_INFINITY, false);
}
