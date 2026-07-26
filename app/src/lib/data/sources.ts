import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { getObjectStore } from '@/lib/storage/object-store'
import type { SourceVideo } from '@/types/db'
import { getClipsForSource, type DashboardClip } from './clips'

const SIGN_TTL_SECONDS = 60 * 60 // 1h, matches clips.ts.
const MAX_SOURCES = 100

/** An original video enriched for the studio grid: clip counts + a cover thumb. */
export type SourceSummary = SourceVideo & {
  clip_count: number
  published_count: number
  cover_url: string | null
}

/**
 * List an org's original (source) videos, newest first, each with its clip count,
 * how many of those clips are published, and a cover thumbnail (the first clip's
 * poster — source videos have no thumbnail of their own).
 */
export async function getSourceVideos(orgId: string): Promise<SourceSummary[]> {
  const admin = createSupabaseAdminClient()
  const { data: sources, error } = await admin
    .from('source_videos')
    .select('*')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(MAX_SOURCES)
  if (error) throw new Error(`getSourceVideos failed: ${error.message}`)
  const rows = sources ?? []
  if (!rows.length) return []

  const { data: clips, error: clipsErr } = await admin
    .from('clips')
    .select('source_video_id, thumb_storage_path, status, start_s')
    .eq('org_id', orgId)
    .in(
      'source_video_id',
      rows.map((s) => s.id),
    )
    .order('start_s', { ascending: true })
  if (clipsErr) throw new Error(`getSourceVideos clips failed: ${clipsErr.message}`)

  type Agg = { count: number; published: number; cover: string | null }
  const byId = new Map<string, Agg>()
  for (const c of clips ?? []) {
    if (!c.source_video_id) continue
    const g = byId.get(c.source_video_id) ?? { count: 0, published: 0, cover: null }
    g.count += 1
    if (c.status === 'published') g.published += 1
    if (!g.cover && c.thumb_storage_path) g.cover = c.thumb_storage_path
    byId.set(c.source_video_id, g)
  }

  const signed = await getObjectStore().presignGet(
    [...byId.values()].map((g) => g.cover),
    SIGN_TTL_SECONDS,
  )

  return rows.map((s) => {
    const g = byId.get(s.id)
    return {
      ...s,
      clip_count: g?.count ?? 0,
      published_count: g?.published ?? 0,
      cover_url: g?.cover ? (signed.get(g.cover) ?? null) : null,
    }
  })
}

/**
 * The YouTube video id inside any of its URL shapes (watch?v=, youtu.be/,
 * /shorts/, /embed/). Null when the URL carries no recognizable id.
 */
export function youtubeVideoId(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
  )
  return match?.[1] ?? null
}

/**
 * Has this org already processed this video? Returns the existing source row so
 * the caller can link to it. WHY this exists: the n8n pipeline dedups internally
 * and simply stops — a *silent* skip that reported "success" while producing no
 * clips (the owner pasted an already-cut video twice and waited for drafts that
 * were never coming). Checking here lets the dashboard say so out loud (§1 fail
 * loudly, §13 no silent skips).
 */
export async function findProcessedSource(
  orgId: string,
  videoId: string,
): Promise<{ id: string; title: string | null; clip_count: number } | null> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('source_videos')
    .select('id, title')
    .eq('org_id', orgId)
    .eq('platform_video_id', videoId)
    .maybeSingle()
  if (error) throw new Error(`findProcessedSource failed: ${error.message}`)
  if (!data) return null
  const { count } = await admin
    .from('clips')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
    .eq('source_video_id', data.id)
  return { id: data.id, title: data.title, clip_count: count ?? 0 }
}

/** One source + its clips (for the source-detail workflow graph). Null if not found. */
export async function getSourceWithClips(
  orgId: string,
  sourceId: string,
): Promise<{ source: SourceVideo; clips: DashboardClip[] } | null> {
  const admin = createSupabaseAdminClient()
  const { data: source, error } = await admin
    .from('source_videos')
    .select('*')
    .eq('id', sourceId)
    .eq('org_id', orgId)
    .maybeSingle()
  if (error) throw new Error(`getSourceWithClips failed: ${error.message}`)
  if (!source) return null
  const clips = await getClipsForSource(orgId, sourceId)
  return { source, clips }
}
