import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Platform } from '@/types/db'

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
    scheduled_at: input.scheduledAt,
    status: 'scheduled',
  })
  if (error) throw new Error(`createScheduledPost failed: ${error.message}`)
}
