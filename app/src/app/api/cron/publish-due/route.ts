import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { getSecret, SECRET_KEYS } from '@/lib/secrets'
import { createPipelineTrigger } from '@/lib/n8n'
import { getClipPresignedUrl, setClipStatusIfCurrent } from '@/lib/data/clips'
import { authenticateTick, TICK_SECRET_HEADER } from '@/lib/publishing/tick-auth'
import type { Platform, PostOptions } from '@/types/db'
import { tikTokPostInfoSchema } from '@/lib/publishing/tiktok-options'

/**
 * Dashboard-side scheduler tick. The unified n8n workflow's Schedule trigger POSTs
 * here every few minutes; we publish any `posts` row whose `scheduled_at` is due.
 *
 * WHY the dashboard and not n8n: firing a scheduled post needs the org's decrypted
 * platform token (n8n can't decrypt the vault), so n8n only triggers the poll and
 * the dashboard does the work — uniform across every platform.
 *
 * A scheduled `posts` row is a scheduling INTENT: on a successful fire we delete it
 * and let n8n INSERT the real `published` row (as it does for immediate publishes),
 * so there is never a duplicate per (clip, platform).
 *
 * The caller names its org (`{ orgId }` in the body) and proves it with that org's
 * pipeline secret in `x-rf-secret`. Both are checked BEFORE any `posts` query, and
 * a failure is a `401` — never a healthy-looking `{ published: 0 }` (ISSUES `SEC-4`).
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const BATCH = 50

async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return null
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  const auth = await authenticateTick(req.headers.get(TICK_SECRET_HEADER), await readJsonBody(req), (orgId) =>
    getSecret(orgId, SECRET_KEYS.pipelineWebhookSecret),
  )
  if (!auth.ok) {
    // The reason goes to the log, not the caller: an unauthenticated probe learns
    // nothing about which half it got wrong.
    console.warn(`[cron/publish-due] refused: ${auth.reason}`)
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { orgId } = auth

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()

  const { data: due, error } = await admin
    .from('posts')
    .select('id, org_id, clip_id, platform, title, hashtags, options')
    .eq('org_id', orgId)
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .order('scheduled_at', { ascending: true })
    .limit(BATCH)
  if (error) return NextResponse.json({ error: 'query failed' }, { status: 500 })
  if (!due?.length) return NextResponse.json({ published: 0, failed: 0 })

  let published = 0
  let failed = 0
  for (const post of due) {
    if (!post.clip_id) continue

    // Claim atomically so an overlapping tick can't double-fire the same post.
    const { data: claimed } = await admin
      .from('posts')
      .update({ status: 'publishing', updated_at: new Date().toISOString() })
      .eq('id', post.id)
      .eq('status', 'scheduled')
      .select('id')
    if (!claimed?.length) continue

    try {
      /* The choices made when the post was scheduled, published as made (PRD-1).
         A TikTok intent whose stored choices do not parse is refused, not
         published with defaults TikTok never saw the creator pick. */
      const storedTikTok = tikTokPostInfoSchema.safeParse((post.options as PostOptions | null)?.tiktok)
      if (post.platform === 'tiktok' && !storedTikTok.success) {
        throw new Error('TikTok publish options are missing from this scheduled post — re-schedule it from the publish sheet.')
      }
      const trigger = await createPipelineTrigger(post.org_id)
      const storageUrl = await getClipPresignedUrl(post.org_id, post.clip_id)
      // Show the clip as in-progress in the workbench while it publishes.
      await setClipStatusIfCurrent(post.org_id, post.clip_id, ['draft', 'approved'], 'scheduled')
      const res = await trigger.publishClip({
        clipId: post.clip_id,
        platform: post.platform as Platform,
        storageUrl,
        title: post.title,
        hashtags: (post.hashtags as string[]) ?? [],
        tiktokPostInfo: storedTikTok.success ? storedTikTok.data : null,
      })
      if (res.ok) {
        // Intent fulfilled → remove it; n8n records the real published row.
        await admin.from('posts').delete().eq('id', post.id)
        published += 1
      } else {
        await admin.from('posts').update({ status: 'failed', error: res.message }).eq('id', post.id)
        // Don't leave the clip stuck on 'scheduled' (mirrors the interactive path).
        await setClipStatusIfCurrent(post.org_id, post.clip_id, 'scheduled', 'approved')
        failed += 1
      }
    } catch (e) {
      await admin
        .from('posts')
        .update({ status: 'failed', error: (e instanceof Error ? e.message : String(e)).slice(0, 300) })
        .eq('id', post.id)
      await setClipStatusIfCurrent(post.org_id, post.clip_id, 'scheduled', 'approved')
      failed += 1
    }
  }

  return NextResponse.json({ published, failed })
}
