import type { VaultDeps } from './invoke'
import { decideFinish, isOverdue, type Address } from './ledger'
import { forgetAnswer } from './forget'
import { resolveInvocation } from './resolve'

/**
 * ── Who asks about a call nobody answered (`MASTER-PLAN.md` §8) ─────────────
 *
 * The minute's step. A call past its end of a function that can have done nothing outside, whose answer was kept
 * nowhere, can never be delivered: that, and not the time that passed, is the evidence it is released on. A call of any
 * other function waits for a person: it keeps its units and is written to the log once. Kept answers past their days
 * are emptied in the same step. One failure never stops the rest.
 */

export type Waiting = Address & { readonly fn: string }

/** The calls a minute has something to do with, a bounded number of each. */
export type DueCalls = {
  /** overdue calls of the functions named, running or unresolved */
  readonly releasable: (functions: readonly string[]) => Promise<readonly Address[]>
  /** running calls past their end, of any function */
  readonly running: () => Promise<readonly Address[]>
  /** unresolved calls of other functions not yet told, marked as told */
  readonly tellWaiting: (functions: readonly string[]) => Promise<readonly Waiting[]>
  /** settled calls whose answer has been kept its days */
  readonly forgettable: () => Promise<readonly Address[]>
}

export type Reconciled = {
  readonly released: number
  readonly marked: number
  readonly waiting: number
  readonly forgotten: number
  readonly failed: number
}

const RECONCILER = 'reconciler'

/** An overdue running call written down as unresolved. */
const mark = (deps: VaultDeps, address: Address): Promise<boolean> =>
  deps.store.transact(address, (view) => {
    const found = view.existing
    if (found?.state !== 'running' || !isOverdue(found, view.now)) return { result: false }
    return { write: decideFinish(found, { state: 'unresolved' }, view.now).write, result: true }
  })

export async function reconcileCalls(deps: VaultDeps, due: DueCalls, releasable: readonly string[]): Promise<Reconciled> {
  let failed = 0
  const attempted = async <T>(doing: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      return await doing()
    } catch (error) {
      failed += 1
      console.warn('[vault] the reconciler could not finish a step:', error instanceof Error ? error.message : String(error))
      return otherwise
    }
  }
  /** how many of a list's calls a step was carried out on */
  const each = async (list: () => Promise<readonly Address[]>, step: (address: Address) => Promise<boolean>): Promise<number> => {
    let count = 0
    for (const address of await attempted(list, [])) if (await attempted(() => step(address), false)) count += 1
    return count
  }

  const released = await each(
    () => due.releasable(releasable),
    async (address) => (await resolveInvocation(deps, address, { kind: 'not-done' }, RECONCILER)).ok,
  )
  const marked = await each(due.running, (address) => mark(deps, address))
  const waiting = await attempted(() => due.tellWaiting(releasable), [])
  for (const one of waiting) console.warn(`[vault] a call waits for a person: ${one.fn} of organization ${one.org}, request ${one.requestId}`)
  const forgotten = await each(due.forgettable, (address) => forgetAnswer(deps, address))
  return { released, marked, waiting: waiting.length, forgotten, failed }
}
