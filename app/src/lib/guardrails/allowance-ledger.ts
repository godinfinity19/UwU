import { countOne, type FixedWindow, type RateLimitPolicy } from './window'

/**
 * What one organisation has spent of each allowance, kept in its room (`worker/room.ts`, ADR-205). Every isolate of the
 * Worker asks the same room, so a count here is the organisation's whatever machine its requests land on, which an
 * isolate's own memory cannot be. Each call reads and writes the store without a pause between, and a Durable Object
 * runs one call at a time up to its first pause, so two requests at once never both take the last place.
 *
 * Framework-free: the room imports it, and so do the tests.
 */

/** A Durable Object's synchronous storage (`ctx.storage.kv`), by the calls the ledger makes. */
export type LedgerStore = {
  get<T>(key: string): T | undefined
  put(key: string, value: unknown): void
  delete(key: string): boolean
}

type Ledger = ReadonlyMap<string, FixedWindow>

/** One row holds the whole ledger: a few windows, each forgotten once it has closed. */
const LEDGER_KEY = 'allowances'

const openWindows = (store: LedgerStore, nowMs: number): Map<string, FixedWindow> =>
  new Map([...(store.get<Ledger>(LEDGER_KEY) ?? [])].filter(([, window]) => window.resetAt > nowMs))

/** When the last of these windows closes, or null when none is open. */
const lastClose = (ledger: Ledger): number | null => (ledger.size === 0 ? null : Math.max(...[...ledger.values()].map((window) => window.resetAt)))

/** Whether the attempt had a place, and when the ledger has nothing left to remember. */
export type Counted = { readonly allowed: boolean; readonly emptyAt: number | null }

/** Counts one attempt, of so many `units`, against the allowance `name`. One that has no place is refused and writes nothing. */
export function countAllowance(store: LedgerStore, name: string, policy: RateLimitPolicy, nowMs: number, units = 1): Counted {
  const ledger = openWindows(store, nowMs)
  const counted = countOne(ledger.get(name), policy.windowMs, nowMs, units)
  if (counted.count > policy.limit) return { allowed: false, emptyAt: lastClose(ledger) }
  ledger.set(name, counted)
  store.put(LEDGER_KEY, ledger)
  return { allowed: true, emptyAt: lastClose(ledger) }
}

/** Drops the ledger once every window in it has closed; answers when that will be while one is still open. */
export function forgetAllowances(store: LedgerStore, nowMs: number): number | null {
  const emptyAt = lastClose(openWindows(store, nowMs))
  if (emptyAt === null) store.delete(LEDGER_KEY)
  return emptyAt
}
