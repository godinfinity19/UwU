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
  /** Distinct platforms this clip has a *published* post on (for the icon row). */
  published_platforms: Platform[]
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
  // Instagram's media_publish returns an opaque media id (not the /reel/<shortcode>
  // slug), so there's no reliable public URL without an extra Graph lookup.
  instagram: () => null,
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

type ClipPost = { platform: Platform; status: string; external_post_id: string | null }

/** All posts per clip (one query) — the source of truth for per-platform state. */
async function loadClipPosts(admin: Admin, clipIds: string[]): Promise<Map<string, ClipPost[]>> {
  const byClip = new Map<string, ClipPost[]>()
  if (!clipIds.length) return byClip
  const { data, error } = await admin
    .from('posts')
    .select('clip_id, platform, status, external_post_id')
    .in('clip_id', clipIds)
  if (error) throw new Error(`loadClipPosts failed: ${error.message}`)
  for (const p of data ?? []) {
    if (!p.clip_id) continue
    const arr = byClip.get(p.clip_id) ?? []
    arr.push({ platform: p.platform, status: p.status, external_post_id: p.external_post_id })
    byClip.set(p.clip_id, arr)
  }
  return byClip
}

/** The clip's primary "watch" link: the first published post whose platform has a URL. */
function primaryPostLink(posts: ClipPost[]): { url: string; platform: Platform } | null {
  for (const p of posts) {
    if (p.status !== 'published' || !p.external_post_id) continue
    const build = POST_URL_BUILDERS[p.platform]
    const url = build ? build(p.external_post_id) : null
    if (url) return { url, platform: p.platform }
  }
  return null
}

/** Distinct platforms this clip has a *published* post on. */
function publishedPlatforms(posts: ClipPost[]): Platform[] {
  const set = new Set<Platform>()
  for (const p of posts) if (p.status === 'published') set.add(p.platform)
  return [...set]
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

/** Enrich raw clip rows with source title, signed media URLs, and per-platform post state. */
async function enrichClips(admin: Admin, rows: Clip[]): Promise<DashboardClip[]> {
  const [titles, posts, signed] = await Promise.all([
    loadSourceTitles(admin, [...new Set(rows.map((c) => c.source_video_id).filter(isStr))]),
    loadClipPosts(admin, rows.map((c) => c.id)),
    signPaths(rows.flatMap((c) => [c.storage_path, c.thumb_storage_path])),
  ])

  return rows.map((c) => {
    const clipPosts = posts.get(c.id) ?? []
    const link = primaryPostLink(clipPosts)
    return {
      ...c,
      source_title: c.source_video_id ? (titles.get(c.source_video_id) ?? null) : null,
      preview_url: c.storage_path ? (signed.get(c.storage_path) ?? null) : null,
      thumb_url: c.thumb_storage_path ? (signed.get(c.thumb_storage_path) ?? null) : null,
      post_url: link?.url ?? null,
      post_platform: link?.platform ?? null,
      published_platforms: publishedPlatforms(clipPosts),
    }
  })
}

/** Load an org's clips for the dashboard (all clips, newest first). */
export async function getDashboardClips(orgId: string): Promise<DashboardClip[]> {
  const admin = createSupabaseAdminClient()
  const { data: clips, error } = await admin
    .from('clips')
    .select('*')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(MAX_CLIPS)
  if (error) throw new Error(`getDashboardClips failed: ${error.message}`)
  return enrichClips(admin, clips ?? [])
}

/** Load one source's clips, ordered by their position in the source (start time). */
export async function getClipsForSource(orgId: string, sourceId: string): Promise<DashboardClip[]> {
  const admin = createSupabaseAdminClient()
  const { data: clips, error } = await admin
    .from('clips')
    .select('*')
    .eq('org_id', orgId)
    .eq('source_video_id', sourceId)
    .order('start_s', { ascending: true })
  if (error) throw new Error(`getClipsForSource failed: ${error.message}`)
  return enrichClips(admin, clips ?? [])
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

/** The clip metadata the owner can edit from the dashboard (title/caption/hashtags). */
export type ClipMetadataPatch = {
  title: string | null
  caption: string | null
  hashtags: string[]
}

/** Update a clip's editable metadata (org-scoped, fails loudly on error). */
export async function updateClipMetadata(orgId: string, clipId: string, patch: ClipMetadataPatch): Promise<void> {
  const admin = createSupabaseAdminClient()
  const { error } = await admin
    .from('clips')
    .update({
      title: patch.title,
      caption: patch.caption,
      hashtags: patch.hashtags,
      updated_at: new Date().toISOString(),
    })
    .eq('id', clipId)
    .eq('org_id', orgId)
  if (error) throw new Error(`updateClipMetadata failed: ${error.message}`)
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
  // Best-effort per the contract: a platform/storage outage must never leave an
  // undeletable DB row, so each external call is isolated and the DB delete below
  // always runs.
  for (const p of posts ?? []) {
    if (!p.external_post_id) continue
    try {
      await deleteFromPlatform(orgId, p.platform, p.external_post_id)
    } catch (e) {
      console.error(`[deleteClip] platform delete failed (${p.platform}):`, e instanceof Error ? e.message : e)
    }
  }

  try {
    await getObjectStore().remove([clip.storage_path, clip.thumb_storage_path])
  } catch (e) {
    console.error('[deleteClip] storage remove failed:', e instanceof Error ? e.message : e)
  }

  const { error } = await admin.from('clips').delete().eq('id', clipId).eq('org_id', orgId)
  if (error) throw new Error(`deleteClipCompletely failed: ${error.message}`)
}
