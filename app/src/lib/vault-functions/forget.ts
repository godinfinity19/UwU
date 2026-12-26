import type { VaultDeps } from './invoke'
import { decideForget, type Address } from './ledger'

/** Empties one call's answer once its days have passed. True when it did. */
export async function forgetAnswer(deps: Pick<VaultDeps, 'store'>, address: Address): Promise<boolean> {
  return deps.store.transact(address, (view) => decideForget(view.existing, view.now))
}
