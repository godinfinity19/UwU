import type { Address, ConsumerGrant, Invocation, Step, View } from '@/lib/vault-functions/ledger';
import type { VaultStore } from '@/lib/vault-functions/store';

/**
 * The ledger's store in memory, for the suites. One call's work reads and writes without a pause between, which is
 * what a row lock gives a table.
 */

export type MemoryStore = VaultStore & {
  readonly invocations: () => readonly Invocation[];
  readonly revoke: (grant: string) => void;
};

const keyOf = ({ org, consumer, requestId }: Address): string => JSON.stringify([org, consumer, requestId]);

export function memoryStore(clock: { readonly now: () => number }, seeded: readonly ConsumerGrant[]): MemoryStore {
  let grants = [...seeded];
  const calls = new Map<string, Invocation>();
  const used = (grant: string): number =>
    [...calls.values()].reduce((sum, call) => (call.grant === grant && call.state !== 'released' ? sum + call.units : sum), 0);
  return {
    async transact<T>(address: Address, work: (view: View) => Step<T>): Promise<T> {
      const own = grants.filter((grant) => grant.org === address.org && grant.consumer === address.consumer);
      const { write, result } = work({ now: clock.now(), grants: own, existing: calls.get(keyOf(address)) ?? null, used });
      if (write !== undefined) calls.set(keyOf(write), write);
      return result;
    },
    invocations: () => [...calls.values()],
    revoke: (id) => {
      grants = grants.map((grant) => (grant.id === id ? { ...grant, revoked: true } : grant));
    },
  };
}
