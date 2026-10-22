import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Platform, PostOptions } from '@/types/db'

/** Post statuses that mean "there's already an active post for this clip+platform". */
const ACTIVE_STATUSES = ['scheduled', 'publishing', 'published'] as const

/**
 * True when this clip already has an active post on this platform — the guard
 * that keeps the publish modal from double-posting the same target on re-open.
 */
export async function hasActivePost(orgId: string, clipId: string, platform: Platform): Promise<boolean> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('posts')
    .select('id')
    .eq('org_id', orgId)
    .eq('clip_id', clipId)
    .eq('platform', platform)
    .in('status', ACTIVE_STATUSES as unknown as string[])
    .limit(1)
  if (error) throw new Error(`hasActivePost failed: ${error.message}`)
  return (data?.length ?? 0) > 0
}

export type ScheduledPostInput = {
  clipId: string
  platform: Platform
  title: string | null
  hashtags: string[]
  /** ISO timestamp the dashboard-side scheduler will publish at. */
  scheduledAt: string
  /** Platform-specific choices to publish WITH, kept beside the intent (PRD-1). */
  options?: PostOptions
}

/** Insert a `scheduled` post the cron publishes at `scheduledAt` (org-scoped). */
export async function createScheduledPost(orgId: string, input: ScheduledPostInput): Promise<void> {
  const admin = createSupabaseAdminClient()
  const { error } = await admin.from('posts').insert({
    org_id: orgId,
    clip_id: input.clipId,
    platform: input.platform,
    title: input.title,
    hashtags: input.hashtags,
    options: input.options ?? {},
    scheduled_at: input.scheduledAt,
    status: 'scheduled',
  })
  if (error) throw new Error(`createScheduledPost failed: ${error.message}`)
}

/** A wide-enough window to contain "today" in any timezone, in milliseconds. */
const TWO_DAYS_MS = 48 * 60 * 60 * 1000

/**
 * How many posts this org has published *today*, in the owner's timezone.
 *
 * This is the denominator of `settings.daily_post_limit`, so the day boundary has
 * to be the owner's local one — counting a UTC day would let the limit reset in
 * the middle of a Cairo evening. The query takes a 48-hour window (wide enough to
 * contain the local day at any offset) and the calendar comparison happens in JS,
 * because Postgres would need the timezone pushed into the predicate.
 *
 * Deliberately uses `Date.now()`, NOT `lib/now.ts` — a Server Action runs outside
 * the render that pins that instant.
 */
export async function countPublishedToday(orgId: string, timeZone: string): Promise<number> {
  const admin = createSupabaseAdminClient()
  const since = new Date(Date.now() - TWO_DAYS_MS).toISOString()

  const { data, error } = await admin
    .from('posts')
    .select('published_at')
    .eq('org_id', orgId)
    .eq('status', 'published')
    .gte('published_at', since)
  if (error) throw new Error(`countPublishedToday failed: ${error.message}`)

  const dayKey = (d: Date): string =>
    new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(d)

  const today = dayKey(new Date())
  return (data ?? []).filter((row) => {
    const at = row.published_at
    return typeof at === 'string' && dayKey(new Date(at)) === today
  }).length
}

/** The settings the publish guard reads, plus the timezone its day boundary needs. */
export type PublishPolicy = {
  require_publish_confirmation: boolean
  daily_post_limit: number
  timezone: string
  /** may a clip publish straight from `draft`, with no human approval step? */
  allow_publish_without_review: boolean
}

/**
 * The org's publish policy, defaulted to the SAFE end of every switch.
 *
 * A missing settings row must never read as "auto-publish, no confirmation", so
 * the fallbacks match the column defaults in `0001_schema.sql` rather than being
 * permissive.
 */
export async function getPublishPolicy(orgId: string): Promise<PublishPolicy> {
  const admin = createSupabaseAdminClient()
  // `select('*')`: `allow_publish_without_review` arrives with migration 0011, and
  // naming a column PostgREST cannot find fails the whole query — which would take
  // the publish guard down rather than degrade it.
  const { data, error } = await admin.from('settings').select('*').eq('org_id', orgId).maybeSingle()
  if (error) throw new Error(`getPublishPolicy failed: ${error.message}`)

  const row = data as { allow_publish_without_review?: boolean | null } | null

  return {
    require_publish_confirmation: data?.require_publish_confirmation ?? true,
    daily_post_limit: typeof data?.daily_post_limit === 'number' ? data.daily_post_limit : 5,
    timezone: data?.timezone ?? 'Africa/Cairo',
    // Strict by default: an absent row, or a database still on 0010, must never
    // read as "publish anything without review".
    allow_publish_without_review: row?.allow_publish_without_review ?? false,
  }
}
