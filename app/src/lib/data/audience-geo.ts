import type { SupabaseClient } from '@supabase/supabase-js'

/** One country's share of the audience/views (code = ISO 3166-1 numeric or English name). */
export type GeoDatum = { code: string; label: string; value: number }

/**
 * Aggregate audience geography ("views by country") across the org's connected
 * platforms — the data source for the overview's audience map.
 *
 * Honest by design: the per-platform geo breakdowns (Facebook/Instagram
 * `audience_country`, YouTube Analytics `country` dimension) are wired in the
 * publishing phase. Until a platform actually returns geo data this resolves to
 * an empty array, and the map card renders its "connect your platforms" empty
 * state — we never fabricate a distribution. This is the single extension point:
 * when the adapters expose geo, merge it here (Constitution §A2, open/closed).
 */
export async function getAudienceGeo(
  _supabase: SupabaseClient,
  _orgId: string,
): Promise<GeoDatum[]> {
  return []
}
