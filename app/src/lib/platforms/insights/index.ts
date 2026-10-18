import { UserFacingError } from '@/lib/errors'
import type { InsightsAdapter, PlatformId, PlatformInsights } from '../types'
import { fetchFacebookInsights } from './facebook'
import { fetchYoutubeInsights } from './youtube'

/**
 * Insights registry (Constitution §4 — open/closed): a new platform's analytics
 * is a new adapter entry here, never an edit to callers.
 */
const ADAPTERS: Partial<Record<PlatformId, InsightsAdapter>> = {
  youtube: fetchYoutubeInsights,
  facebook: fetchFacebookInsights,
}

/**
 * Stale-while-revalidate, because the wait was the complaint.
 *
 * The old cache was a plain 5-minute TTL: inside the window an open was instant,
 * one second past it the reader waited on YouTube's two sequential round trips or
 * Graph's two, every time. And a *failed* refresh showed an error even though
 * perfectly good numbers from four minutes earlier were sitting in memory.
 *
 * So an entry now has two ages. Under `FRESH_MS` it is served as is. Between
 * `FRESH_MS` and `STALE_MS` it is served **immediately** and a refresh is kicked
 * off in the background, so the reader waits only on the very first open of a
 * platform. Past `STALE_MS`, or with nothing cached at all, the fetch is awaited.
 *
 * A failed background refresh keeps the last good data and is logged — the entry
 * simply ages until it falls out of the stale window, at which point the next
 * caller waits and sees the real error. Failures are still never cached.
 *
 * ⚠️ Per-process, so a deploy empties it. That is fine for a single container
 * and is the reason the *client* keeps its own module-scope cache too; if this
 * ever runs multi-instance, this map is the thing to move to Redis.
 */
const FRESH_MS = 5 * 60_000
const STALE_MS = 6 * 60 * 60_000

type Entry = { data: PlatformInsights; fetchedAt: number }
const cache = new Map<string, Entry>()
/** de-dupes concurrent refreshes for one (org, platform) */
const inflight = new Map<string, Promise<PlatformInsights>>()

function refresh(cacheKey: string, adapter: InsightsAdapter, orgId: string): Promise<PlatformInsights> {
  const existing = inflight.get(cacheKey)
  if (existing) return existing

  const promise = adapter(orgId)
    .then((data) => {
      cache.set(cacheKey, { data, fetchedAt: Date.now() })
      return data
    })
    .finally(() => inflight.delete(cacheKey))

  inflight.set(cacheKey, promise)
  return promise
}

/** Fetch normalized insights for one platform, cached per (org, platform). */
export async function getPlatformInsights(
  orgId: string,
  platform: PlatformId,
): Promise<PlatformInsights> {
  const adapter = ADAPTERS[platform]
  if (!adapter) throw new UserFacingError('Analytics for this platform are not available yet')

  const cacheKey = `${orgId}:${platform}`
  const hit = cache.get(cacheKey)
  const age = hit ? Date.now() - hit.fetchedAt : Number.POSITIVE_INFINITY

  if (hit && age < FRESH_MS) return hit.data

  if (hit && age < STALE_MS) {
    /* Serve the stale copy now; refresh behind it. The rejection is handled here
       rather than left floating — an unhandled rejection from a background task
       can take the Node process down. */
    void refresh(cacheKey, adapter, orgId).catch((e: unknown) => {
      console.error(`[insights] background refresh failed for ${platform}:`, e instanceof Error ? e.message : e)
    })
    return hit.data
  }

  return refresh(cacheKey, adapter, orgId)
}
