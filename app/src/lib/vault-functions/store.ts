import type { Address, Step, View } from './ledger';

/**
 * The one door to what the ledger keeps. `work` sees one consumer's grants and the call at that address, and what it
 * writes lands with what it read, or not at all. Every moment is the store's own: no caller passes one in.
 */
export type VaultStore = {
  readonly transact: <T>(address: Address, work: (view: View) => Step<T>) => Promise<T>;
};
