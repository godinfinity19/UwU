/**
 * A short-lived copy of one answer the database gave, for the same organization and role. The database stays the
 * only truth: the caller has read who is asking before it asks here, every write of an organization moves its
 * revision (`writes.ts`), and a store that cannot help means the database answers, a few at a time.
 *
 * Whoever reads the database has the answer at once. Whether it may stand for others, its encoding and its way to the
 * store come after: only the cache needs them, and a page that waited for them paid for the next page's speed.
 *
 * The revision lives in this process, not in the store, so a write is never forgotten because the store was away
 * when it happened. The server runs one process; a second one's writes would be seen once the life ran out.
 */
import type { StatusStore } from './port'
import { turns } from './turns'
import type { Written } from './writes'

/** Raised when what is kept changes shape. */
const SCHEMA = 's2'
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

export type Asking = {
  /** Asked once the value is read, and only the cache waits for it: may it be kept, and shared with who else asks? */
  readonly mayKeep?: () => Promise<boolean>
  /** Called when the answer had to come from the database because the store could not help. */
  readonly onDown?: () => void
}

export type StatusCache = {
  remember<T>(viewer: Viewer, codec: Codec<T>, read: () => Promise<T>, asking?: Asking): Promise<T>
  drop(written: Written): void
  trouble(why: string): void
  /** What happened since the last report, in one line with no key and no content; null when nothing did. */
  report(): string | null
}

/** One answer on its way. `isShared` settles after the value is in hand, and never fails. */
type Flight = { readonly value: unknown; readonly isDown: boolean; readonly isShared: Promise<boolean> }

type Ask<T> = {
  readonly key: string
  readonly codec: Codec<T>
  readonly read: () => Promise<T>
  readonly mayKeep: () => Promise<boolean>
}

const none = () => ({ hits: 0, misses: 0, joined: 0, down: 0, kept: 0, drops: 0, troubles: 0 })

/** Behind everything already waiting for its turn, the page that asked among it. */
const behindTheAsker = () => new Promise<void>((done) => setImmediate(done))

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

  function trouble(why: string): void {
    counts.troubles += 1
    lastTrouble = why
  }

  /** Whether what was just read may stand for others. If it may, it is on its way to the store by then. */
  async function share<T>({ key, codec, mayKeep }: Ask<T>, value: T, isDown: boolean): Promise<boolean> {
    await behindTheAsker()
    try {
      const text = codec.encode(value)
      if (text === null || !(await mayKeep())) return false
      if (!isDown) {
        void store.put(key, text, lifeMs + Math.floor(random() * jitterMs)).then((isKept) => {
          if (isKept) counts.kept += 1
        })
      }
      return true
    } catch {
      trouble('what was read could not be kept')
      return false
    }
  }

  async function fetchFor<T>(ask: Ask<T>): Promise<Flight> {
    const found = await store.get(ask.key)
    const kept = found.state === 'hit' ? ask.codec.decode(found.value) : null
    if (kept !== null) {
      counts.hits += 1
      return { value: kept, isDown: false, isShared: Promise.resolve(true) }
    }
    const isDown = found.state === 'down'
    counts[isDown ? 'down' : 'misses'] += 1
    const value = isDown ? await inTurn(ask.read) : await ask.read()
    return { value, isDown, isShared: share(ask, value, isDown) }
  }

  /** A flight stands until its value has left for the store, so nobody reads the same a second time in between. */
  async function standing(key: string, flight: Promise<Flight>): Promise<void> {
    try {
      await (await flight).isShared
    } catch {
      // whoever asked hears of it
    } finally {
      flights.delete(key)
    }
  }

  return {
    async remember<T>(
      viewer: Viewer,
      codec: Codec<T>,
      read: () => Promise<T>,
      { mayKeep = async () => true, onDown }: Asking = {},
    ): Promise<T> {
      const key = `uwu:${SCHEMA}:${viewer.orgId}:${viewer.role}:${revision.of(viewer.orgId)}`
      const other = flights.get(key)
      if (other) {
        // another's failure, or an answer not fit to keep, was that asker's own: this one reads for itself
        const flight = await other.catch(() => null)
        if (flight?.isDown) onDown?.()
        if (!flight || !(await flight.isShared)) return read()
        counts.joined += 1
        return flight.value as T
      }
      const mine = fetchFor({ key, codec, read, mayKeep })
      flights.set(key, mine)
      void standing(key, mine)
      const flight = await mine
      if (flight.isDown) onDown?.()
      return flight.value as T
    },
    drop(written) {
      counts.drops += 1
      revision.move(written)
    },
    trouble,
    report() {
      if (Object.values(counts).every((count) => count === 0)) return null
      const words = Object.entries(counts).map(([name, count]) => `${name}=${count}`)
      const why = counts.troubles > 0 ? ` (${lastTrouble})` : ''
      counts = none()
      return `[status-cache] ${words.join(' ')}${why}`
    },
  }
}
