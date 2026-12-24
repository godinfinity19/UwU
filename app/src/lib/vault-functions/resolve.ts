import { findingOf, type VaultDeps } from './invoke';
import { decideFinish, isOverdue, type Address, type ExecuteOutcome, type Step, type View } from './ledger';

/**
 * Says what happened to a call whose outcome was unknown: it ran and answered this, or it did not run. This is the
 * company's reconciler's to call, from evidence of its own; no consumer reaches it.
 */

export type Truth = Extract<ExecuteOutcome, { kind: 'done' }> | { readonly kind: 'not-done' };

export type Resolved =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: 'not-found' | 'still-running' | 'already-final' | 'unknown-function' | 'bad-output' };

function decideResolve(view: View, deps: VaultDeps, truth: Truth): Step<Resolved> {
  const found = view.existing;
  const refused = (why: Extract<Resolved, { ok: false }>['why']): Step<Resolved> => ({ result: { ok: false, why } });
  if (found === null) return refused('not-found');
  if (found.state === 'settled' || found.state === 'released') return refused('already-final');
  if (!isOverdue(found, view.now)) return refused('still-running');
  const fn = deps.functions.find((one) => one.id === found.fn && one.version === found.version);
  if (fn === undefined) return refused('unknown-function');
  const finding = findingOf(fn, truth.kind === 'done' ? truth : { kind: 'failed' });
  // an answer that does not fit is no evidence: the call stays unresolved until one does
  if (truth.kind === 'done' && finding.state === 'released') return refused('bad-output');
  return { write: decideFinish(found, finding).write, result: { ok: true } };
}

export async function resolveInvocation(deps: VaultDeps, address: Address, truth: Truth): Promise<Resolved> {
  return deps.store.transact(address, (view) => decideResolve(view, deps, truth));
}
