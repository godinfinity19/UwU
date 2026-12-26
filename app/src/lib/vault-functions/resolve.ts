import { findingOf, type VaultDeps } from './invoke';
import { decideFinish, isFinal, isOverdue, type Address, type ExecuteOutcome, type Finding, type Step, type View } from './ledger';

/**
 * Says what happened to a call whose outcome was unknown: it ran and answered this, or it did not run. This is the
 * company's reconciler's and its operator's to call, from evidence of their own; no consumer reaches it.
 */

/** `ran`: it ran, and what it answered is nowhere to be had. */
export type Truth = Extract<ExecuteOutcome, { kind: 'done' }> | { readonly kind: 'not-done' } | { readonly kind: 'ran' };

export type Resolved =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: 'not-found' | 'still-running' | 'already-final' | 'unknown-function' | 'bad-output' };

function decideResolve(view: View, deps: VaultDeps, truth: Truth, by: string): Step<Resolved> {
  const found = view.existing;
  const refused = (why: Extract<Resolved, { ok: false }>['why']): Step<Resolved> => ({ result: { ok: false, why } });
  if (found === null) return refused('not-found');
  if (isFinal(found)) return refused('already-final');
  if (!isOverdue(found, view.now)) return refused('still-running');
  const fn = deps.functions.find((one) => one.id === found.fn && one.version === found.version);
  if (fn === undefined) return refused('unknown-function');
  const finding: Finding = truth.kind === 'ran' ? { state: 'forgotten' } : findingOf(fn, truth.kind === 'done' ? truth : { kind: 'failed' });
  // an answer that does not fit is no evidence: the call stays unresolved until one does
  if (truth.kind === 'done' && finding.state === 'released') return refused('bad-output');
  return { write: decideFinish(found, finding, view.now, by).write, result: { ok: true } };
}

/** `by` names who says so, and stays on the record. */
export async function resolveInvocation(deps: VaultDeps, address: Address, truth: Truth, by: string): Promise<Resolved> {
  return deps.store.transact(address, (view) => decideResolve(view, deps, truth, by));
}
