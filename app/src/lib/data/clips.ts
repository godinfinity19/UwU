import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { getObjectStore } from '@/lib/storage/object-store'
import { deleteFromPlatform } from '@/lib/publishing/delete'
import type { Clip, ClipStatus, Database, Platform } from '@/types/db'

/** A clip enriched for the dashboard: source title + signed media + post link. */
export type DashboardClip = Clip & {
  source_title: string | null
  preview_url: string | null
  thumb_url: string | null
  post_url: string | null
  post_platform: Platform | null
}

type Admin = SupabaseClient<Database>

const SIGN_TTL_SECONDS = 60 * 60 // 1h — long enough to review, short enough to expire.
const MAX_CLIPS = 100

/**
 * Open/closed: register a platform's public post-URL builder here — adding a new
 * platform is a registration, not an edit to the query/URL logic (§4).
 *
 * A builder returns null when the platform has no public URL to link to, and the
 * card then shows no link rather than a broken one.
 */
const POST_URL_BUILDERS: Record<Platform, (externalId: string) => string | null> = {
  youtube: (id) => `https://www.youtube.com/shorts/${id}`,
  // TikTok deliberately has NO link. We upload to the inbox, so what we store is a
  // publish_id, not a video id — `/@me/video/<publish_id>` was a dead page. An
  // inbox draft has no public URL at all: it arrives as a NOTIFICATION in the
  // TikTok mobile app's Inbox tab (not in Drafts) and only gets a URL once the
  // owner finishes posting it there.
  tiktok: () => null,
  facebook: (id) => `https://www.facebook.com/reel/${id}`,
  // Snapchat's Spotlight API returns an opaque spotlight_id, not a slug that maps
  // to a public /spotlight/<id> web URL — so there's no reliable link to show.
  snapchat: () => null,
}

const isStr = (v: string | null | undefined): v is string => Boolean(v)

async function loadSourceTitles(admin: Admin, sourceIds: string[]): Promise<Map<string, string | null>> {
  const titles = new Map<string, string | null>()
  if (!sourceIds.length) return titles
  const { data, error } = await admin.from('source_videos').select('id, title').in('id', sourceIds)
  if (error) throw new Error(`loadSourceTitles failed: ${error.message}`)
  for (const s of data ?? []) titles.set(s.id, s.title)
  return titles
}

async function loadPostLinks(
  admin: Admin,
  clipIds: string[],
): Promise<Map<string, { url: string; platform: Platform }>> {
  const links = new Map<string, { url: string; platform: Platform }>()
  if (!clipIds.length) return links
  const { data, error } = await admin
    .from('posts')
    .select('clip_id, platform, external_post_id')
    .in('clip_id', clipIds)
  if (error) throw new Error(`loadPostLinks failed: ${error.message}`)
  for (const p of data ?? []) {
    const build = POST_URL_BUILDERS[p.platform]
    if (!p.clip_id || !p.external_post_id || !build) continue
    const url = build(p.external_post_id)
    if (url) links.set(p.clip_id, { url, platform: p.platform })
  }
  return links
}

/** Batch-presign private clip objects via the active storage backend (R2/Supabase). */
async function signPaths(paths: Array<string | null>): Promise<Map<string, string>> {
  return getObjectStore().presignGet(paths, SIGN_TTL_SECONDS)
}

/**
 * Presigned read URL for a single clip's media (org-scoped). WHY it lives here:
 * publishing to platforms that ingest via a URL (e.g. TikTok's PULL_FROM_URL)
 * needs a signed link to the private object, and the storage_path→URL mapping is
 * this module's job — the n8n adapter must not reach into Storage directly (§A2).
 * Returns null when the clip has no media yet or isn't the caller's.
 */
export async function getClipPresignedUrl(orgId: string, clipId: string): Promise<string | null> {
  const admin = createSupabaseAdminClient()
  const { data: clip } = await admin
    .from('clips')
    .select('storage_path')
    .eq('id', clipId)
    .eq('org_id', orgId)
    .maybeSingle()
  if (!clip?.storage_path) return null
  const signed = await getObjectStore().presignGet([clip.storage_path], SIGN_TTL_SECONDS)
  return signed.get(clip.storage_path) ?? null
}

/** Load an org's clips for the Pipeline page — a thin orchestrator over helpers. */
export async function getDashboardClips(orgId: string): Promise<DashboardClip[]> {
  const admin = createSupabaseAdminClient()
  const { data: clips, error } = await admin
    .from('clips')
    .select('*')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(MAX_CLIPS)
  if (error) throw new Error(`getDashboardClips failed: ${error.message}`)
  const rows = clips ?? []

  const [titles, links, signed] = await Promise.all([
    loadSourceTitles(admin, [...new Set(rows.map((c) => c.source_video_id).filter(isStr))]),
    loadPostLinks(admin, rows.map((c) => c.id)),
    signPaths(rows.flatMap((c) => [c.storage_path, c.thumb_storage_path])),
  ])

  return rows.map((c) => {
    const link = links.get(c.id)
    return {
      ...c,
      source_title: c.source_video_id ? (titles.get(c.source_video_id) ?? null) : null,
      preview_url: c.storage_path ? (signed.get(c.storage_path) ?? null) : null,
      thumb_url: c.thumb_storage_path ? (signed.get(c.thumb_storage_path) ?? null) : null,
      post_url: link?.url ?? null,
      post_platform: link?.platform ?? null,
    }
  })
}

/** Draft-review lifecycle transitions the dashboard is allowed to perform. */
export const CLIP_ACTIONS: Record<'approve' | 'reject' | 'reset', ClipStatus> = {
  approve: 'approved',
  reject: 'rejected',
  reset: 'draft',
}

/** The single door to clip-status writes (org-scoped, fails loudly on error). */
export async function setClipStatus(orgId: string, clipId: string, status: ClipStatus): Promise<void> {
  const admin = createSupabaseAdminClient()
  const { error } = await admin
    .from('clips')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', clipId)
    .eq('org_id', orgId)
  if (error) throw new Error(`setClipStatus failed: ${error.message}`)
}

/**
 * Guarded transition — only flips the clip when its current status is one of
 * `from`. Returns whether a row actually changed, so callers can enforce a state
 * gate server-side (e.g. publish only from a *publishable* state) instead of
 * trusting the UI. The `.in('status', …)` is the whole safety property: the write
 * is atomic, so a clip already `scheduled`/`published` can never be re-published,
 * and a `rejected` clip can never be published at all.
 */
export async function setClipStatusIfCurrent(
  orgId: string,
  clipId: string,
  from: ClipStatus | readonly ClipStatus[],
  to: ClipStatus,
): Promise<boolean> {
  const admin = createSupabaseAdminClient()
  const fromStates = Array.isArray(from) ? from : [from]
  const { data, error } = await admin
    .from('clips')
    .update({ status: to, updated_at: new Date().toISOString() })
    .eq('id', clipId)
    .eq('org_id', orgId)
    .in('status', fromStates)
    .select('id')
  if (error) throw new Error(`setClipStatusIfCurrent failed: ${error.message}`)
  return (data?.length ?? 0) > 0
}

/**
 * Fully remove a clip: from every platform it was published to, from Storage
 * (the media the dashboard serves), and from the DB (its `posts` rows cascade
 * via FK). Org-scoped. Platform/Storage failures are best-effort so a partial
 * outage can't leave an undeletable row.
 */
export async function deleteClipCompletely(orgId: string, clipId: string): Promise<void> {
  const admin = createSupabaseAdminClient()

  const { data: clip } = await admin
    .from('clips')
    .select('storage_path, thumb_storage_path')
    .eq('id', clipId)
    .eq('org_id', orgId)
    .maybeSingle()
  if (!clip) return

  const { data: posts } = await admin
    .from('posts')
    .select('platform, external_post_id')
    .eq('clip_id', clipId)
    .eq('org_id', orgId)
  for (const p of posts ?? []) {
    if (p.external_post_id) await deleteFromPlatform(orgId, p.platform, p.external_post_id)
  }

  await getObjectStore().remove([clip.storage_path, clip.thumb_storage_path])

  const { error } = await admin.from('clips').delete().eq('id', clipId).eq('org_id', orgId)
  if (error) throw new Error(`deleteClipCompletely failed: ${error.message}`)
}
