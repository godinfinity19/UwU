import { countAllowance, type LedgerStore } from '@/lib/guardrails/allowance-ledger'
import type { RateLimitPolicy } from '@/lib/guardrails/window'

/**
 * The organisations' rooms as the Worker's binding hands them out, counting with the ledger the real room counts with
 * (`worker/room.ts`). Each room keeps its own ledger, whatever isolate asks it; `asked` names every count in order.
 */
export type FakeRooms = {
  readonly asked: { readonly org: string; readonly name: string; readonly policy: RateLimitPolicy }[]
  /** what the binding holds, for `env.LIVE_ROOM` */
  readonly binding: object
}

/** An in-memory ledger store, as a Durable Object's synchronous storage behaves. */
export function fakeLedgerStore(): LedgerStore & { readonly rows: Map<string, unknown>; writes: number } {
  const rows = new Map<string, unknown>()
  return {
    rows,
    writes: 0,
    get<T>(key: string): T | undefined {
      return structuredClone(rows.get(key)) as T | undefined
    },
    put(key, value) {
      this.writes += 1
      rows.set(key, structuredClone(value))
    },
    delete(key) {
      return rows.delete(key)
    },
  }
}

export function fakeRooms(): FakeRooms {
  const stores = new Map<string, LedgerStore>()
  const asked: { org: string; name: string; policy: RateLimitPolicy }[] = []
  const storeOf = (org: string): LedgerStore => {
    const kept = stores.get(org) ?? fakeLedgerStore()
    stores.set(org, kept)
    return kept
  }
  return {
    asked,
    binding: {
      idFromName: (org: string) => org,
      get: (org: string) => ({
        publish: async () => 0,
        countAllowance: async (name: string, policy: RateLimitPolicy, units: number) => {
          asked.push({ org, name, policy })
          return countAllowance(storeOf(org), name, policy, Date.now(), units).allowed
        },
      }),
    },
  }
}
