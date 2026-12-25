import { z } from 'zod';

import type { Caller, VaultDeps } from '@/lib/vault-functions/invoke';
import type { ExecuteAsk, ExecuteOutcome, ConsumerGrant, VaultFunction } from '@/lib/vault-functions/ledger';
import { memoryStore, type MemoryStore } from './vault-memory-store';

/** A synthetic function, consumer and executor for the suites. */

export const CONSUMER: Caller = { kind: 'consumer', org: 'org-a', consumer: 'node-1' };

export const ANALYZE: VaultFunction = {
  id: 'vault://media/analyze',
  version: 1,
  units: 2,
  input: z.strictObject({ excerpt: z.string().max(200) }),
  output: z.strictObject({ label: z.string() }),
  disabled: false,
  effects: 'none',
};

export const GRANT: ConsumerGrant = {
  id: 'grant-1',
  org: 'org-a',
  consumer: 'node-1',
  fn: ANALYZE.id,
  version: 1,
  budgetUnits: 6,
  expiresAt: 10_000_000,
  revoked: false,
};

export const DONE: ExecuteOutcome = { kind: 'done', output: { label: 'calm' } };

export function call(requestId: string, excerpt = 'a line'): unknown {
  return { requestId, fn: ANALYZE.id, version: 1, input: { excerpt } };
}

export type World = {
  readonly deps: VaultDeps;
  readonly store: MemoryStore;
  readonly asked: ExecuteAsk[];
  clock: number;
  behave: (ask: ExecuteAsk) => Promise<ExecuteOutcome>;
};

export function world(grants: readonly ConsumerGrant[] = [GRANT], functions: readonly VaultFunction[] = [ANALYZE]): World {
  const made: World = {
    clock: 1_000_000,
    asked: [],
    behave: async () => DONE,
    store: memoryStore({ now: () => made.clock }, grants),
    get deps() {
      return {
        store: made.store,
        functions,
        executor: {
          execute: (ask: ExecuteAsk) => {
            made.asked.push(ask);
            return made.behave(ask);
          },
        },
      };
    },
  };
  return made;
}
