/**
 * A short-lived copy of one answer the database gave, for the same organization and role. The database stays the
 * only truth: the caller has read who is asking before it asks here, every write of an organization moves its
 * revision (`writes.ts`), and a store that cannot help means the database answers, a few at a time.
 *
 * The revision lives in this process, not in the store, so a write is never forgotten because the store was away
 * when it happened. The server runs one process; a second one's writes would be seen once the life ran out.
 */
import type { StatusStore } from './port'
import { turns } from './turns'
import type { Written } from './writes'

/** Raised when what is kept changes shape. */
const SCHEMA = 's1'
/** Past this many organizations written to, their revisions are forgotten together. */
const REVISIONS_MAX = 10_000

export type Viewer = { readonly orgId: string; readonly role: string }

/** `encode` answers null for a value that must be neither kept nor shared; `decode` null for one it cannot trust. */
export type Codec<T> = { encode(value: T): string | null; decode(text: string): T | null }

export type StatusCacheOptions = {
  readonly store: StatusStore
  readonly lifeMs: number
  readonly jitterMs: number
  readonly fallbacksAtOnce: number
  readonly random?: () => number
}

export type StatusCache = {
  /** `onDown` is called when the answer had to come from the database because the store could not help. */
  remember<T>(viewer: Viewer, codec: Codec<T>, read: () => Promise<T>, onDown?: () => void): Promise<T>
  drop(written: Written): void
  trouble(why: string): void
  /** What happened since the last report, in one line with no key and no content; null when nothing did. */
  report(): string | null
}

type Flight = { readonly value: unknown; readonly isShared: boolean; readonly isDown: boolean }

const none = () => ({ hits: 0, misses: 0, joined: 0, down: 0, kept: 0, drops: 0, troubles: 0 })

function revisions() {
  const boot = crypto.randomUUID().slice(0, 8)
  const byOrg = new Map<string, number>()
  let all = 0
  return {
    of: (orgId: string): string => `${boot}.${all}.${byOrg.get(orgId.toLowerCase()) ?? 0}`,
    move(written: Written): void {
      if (written === 'all' || byOrg.size >= REVISIONS_MAX) {
        all += 1
        byOrg.clear()
        return
      }
      for (const org of written) byOrg.set(org.toLowerCase(), (byOrg.get(org.toLowerCase()) ?? 0) + 1)
    },
  }
}

export function createStatusCache(options: StatusCacheOptions): StatusCache {
  const { store, lifeMs, jitterMs, random = Math.random } = options
  const revision = revisions()
  const flights = new Map<string, Promise<Flight>>()
  const inTurn = turns(options.fallbacksAtOnce)
  let counts = none()
  let lastTrouble = ''

  async function fetchFor<T>(key: string, codec: Codec<T>, read: () => Promise<T>): Promise<Flight> {
    const found = await store.get(key)
    const kept = found.state === 'hit' ? codec.decode(found.value) : null
    if (kept !== null) {
      counts.hits += 1
      return { value: kept, isShared: true, isDown: false }
    }
    const isDown = found.state === 'down'
    counts[isDown ? 'down' : 'misses'] += 1
    const value = isDown ? await inTurn(read) : await read()
    const text = codec.encode(value)
    if (text !== null && !isDown) {
      // not waited for: the page does not owe the cache a round trip
      void store.put(key, text, lifeMs + Math.floor(random() * jitterMs)).then((isKept) => {
        if (isKept) counts.kept += 1
      })
    }
    return { value, isShared: text !== null, isDown }
  }

  return {
    async remember<T>(viewer: Viewer, codec: Codec<T>, read: () => Promise<T>, onDown?: () => void): Promise<T> {
      const key = `uwu:${SCHEMA}:${viewer.orgId}:${viewer.role}:${revision.of(viewer.orgId)}`
      const other = flights.get(key)
      if (other) {
        // another's failure, or an answer not fit to keep, was that asker's own: this one reads for itself
        const flight = await other.catch(() => null)
        if (flight?.isDown) onDown?.()
        if (!flight?.isShared) return read()
        counts.joined += 1
        return flight.value as T
      }
      const mine = fetchFor(key, codec, read).finally(() => flights.delete(key))
      flights.set(key, mine)
      const flight = await mine
      if (flight.isDown) onDown?.()
      return flight.value as T
    },
    drop(written) {
      counts.drops += 1
      revision.move(written)
    },
    trouble(why) {
      counts.troubles += 1
      lastTrouble = why
    },
    report() {
      if (Object.values(counts).every((count) => count === 0)) return null
      const words = Object.entries(counts).map(([name, count]) => `${name}=${count}`)
      const why = counts.troubles > 0 ? ` (${lastTrouble})` : ''
      counts = none()
      return `[status-cache] ${words.join(' ')}${why}`
    },
  }
}
