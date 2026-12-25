/**
 * The process's one cache of the dashboard's summary, or none. Redis's adapter is loaded only where its setting is,
 * which is our own server: the Worker and development run no line of it.
 */
import 'server-only'

import { statusCacheSettings, type StatusCacheSettings } from '@/lib/env'

import { createStatusCache, type StatusCache } from './cache'
import { onDatabaseWrite } from './writes'

export type { StatusCache } from './cache'

/* short, since a write from outside this process (a second release, a hand in the database) is seen only when it ends */
const LIFE_MS = 15_000
const JITTER_MS = 5_000
const FALLBACKS_AT_ONCE = 8
const REPORT_EVERY_MS = 5 * 60_000
/* a summary at its ceilings (200 runs) is a few hundred KB */
const MAX_VALUE_BYTES = 1024 * 1024
const MAX_WAITING = 64
const CONNECT_MS = 300
const ANSWER_MS = 200
const BREAKER = { failures: 3, openMs: 5_000 }

type Running = { readonly cache: StatusCache; close(): void }

/* on globalThis: Next builds a module once for each of its layers, and they share one connection and its revisions */
const RUNNING = Symbol.for('uwu.status-cache')
const shared = globalThis as { [RUNNING]?: Promise<Running> | null }

async function start(settings: StatusCacheSettings): Promise<Running> {
  const { redisStore } = await import('./redis-store')
  let cache: StatusCache | null = null
  const store = redisStore({
    ...settings,
    connectMs: CONNECT_MS,
    answerMs: ANSWER_MS,
    maxValueBytes: MAX_VALUE_BYTES,
    maxWaiting: MAX_WAITING,
    breaker: BREAKER,
    onTrouble: (why) => cache?.trouble(why),
  })
  cache = createStatusCache({ store, lifeMs: LIFE_MS, jitterMs: JITTER_MS, fallbacksAtOnce: FALLBACKS_AT_ONCE })
  const made = cache
  onDatabaseWrite((orgs) => made.drop(orgs))
  const report = setInterval(() => {
    const line = made.report()
    if (line) console.warn(line)
  }, REPORT_EVERY_MS)
  report.unref?.()
  return {
    cache: made,
    close() {
      clearInterval(report)
      onDatabaseWrite(null)
      store.close()
    },
  }
}

export async function statusCache(): Promise<StatusCache | null> {
  const settings = statusCacheSettings()
  if (!settings) return null
  shared[RUNNING] ??= start(settings)
  return (await shared[RUNNING]).cache
}

/** For a test or a stop: the next ask starts afresh. */
export function closeStatusCache(): void {
  void shared[RUNNING]?.then((running) => running.close())
  shared[RUNNING] = null
}
