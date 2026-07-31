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

/** Short cache so dashboard refreshes don't burn API quota. Successes only. */
const CACHE_TTL_MS = 5 * 60_000
const cache = new Map<string, { data: PlatformInsights; expiresAt: number }>()

/** Fetch normalized insights for one platform, cached per (org, platform). */
export async function getPlatformInsights(
  orgId: string,
  platform: PlatformId,
): Promise<PlatformInsights> {
  const adapter = ADAPTERS[platform]
  if (!adapter) throw new UserFacingError('تحليلات هذه المنصة غير متاحة بعد')

  const cacheKey = `${orgId}:${platform}`
  const hit = cache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) return hit.data

  // Failures are thrown, not cached — the next call retries the API.
  const data = await adapter(orgId)
  cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS })
  return data
}
