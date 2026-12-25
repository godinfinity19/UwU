/**
 * The cache port on Redis, over `node:net`: one kept connection, short time limits, bounded values, replies and
 * queue, and a circuit breaker. `node:net` stands outside the outbound guard, so the address comes from settings
 * alone. Nothing it tells holds a key, a value or the password.
 */
import 'server-only'

import { breaker, type BreakerOptions } from './breaker'
import type { Found, StatusStore } from './port'
import { openLink, type Link, type LinkOptions } from './redis-link'
import type { Reply } from './resp'

export type RedisStoreOptions = LinkOptions & {
  readonly username: string
  readonly password: string
  readonly breaker: BreakerOptions
  readonly onTrouble: (why: string) => void
  readonly now?: () => number
}

const DOWN: Found = { state: 'down' }

export function redisStore(options: RedisStoreOptions): StatusStore {
  const guard = breaker(options.breaker, options.now ?? Date.now)
  let link: Link | null = null
  let opening: Promise<Link | null> | null = null
  let closed = false
  /* one failure is one trouble, however many asks were waiting on the connection that had it */
  let told = false

  function trouble(why: string): void {
    if (!told) options.onTrouble(why)
    told = true
  }

  async function signIn(): Promise<Link | null> {
    const made = await openLink(options, trouble)
    if (!made) return null
    const reply = await made.ask(['AUTH', options.username, options.password])
    if (reply?.type === 'simple') return made
    trouble('the sign-in was refused')
    made.close()
    return null
  }

  /** The kept connection, or the one being made: asks that arrive together share it. */
  function connected(): Promise<Link | null> {
    if (link && !link.isDead()) return Promise.resolve(link)
    if (!opening) {
      told = false
      /* a connection that cannot even be started is one that failed, or this promise would refuse every later ask */
      const attempt = signIn().catch(() => {
        trouble('the connection could not be started')
        return null
      })
      opening = attempt.then((made) => {
        link = made
        opening = null
        return made
      })
    }
    return opening
  }

  /** The reply of the kind asked for, or null. A reply of any other kind puts the whole connection in doubt. */
  async function ask(command: readonly string[], kind: Reply['type']): Promise<Reply | null> {
    if (closed || !guard.allows()) return null
    const on = await connected()
    const reply = (await on?.ask(command)) ?? null
    if (reply?.type === kind) {
      guard.worked()
      return reply
    }
    if (reply) {
      trouble(reply.type === 'error' ? 'Redis refused a command' : 'a reply of the wrong kind')
      on?.close()
    }
    guard.failed()
    return null
  }

  return {
    async get(key) {
      const reply = await ask(['GET', key], 'bulk')
      if (reply?.type !== 'bulk') return DOWN
      return reply.value === null ? { state: 'miss' } : { state: 'hit', value: reply.value.toString('utf8') }
    },
    async put(key, value, lifeMs) {
      if (Buffer.byteLength(value) > options.maxValueBytes) return false
      return (await ask(['SET', key, value, 'PX', String(lifeMs)], 'simple')) !== null
    },
    close() {
      closed = true
      link?.close()
      void opening?.then((on) => on?.close())
    },
  }
}
