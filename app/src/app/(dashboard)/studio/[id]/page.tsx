import { notFound } from 'next/navigation'
import { getOrgId } from '@/lib/data/org'
import { getSourceWithClips } from '@/lib/data/sources'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { SourceDetail, type ClipMedia } from './source-detail'

export const dynamic = 'force-dynamic'

type RouteParams = { params: { id: string } }

/**
 * One source, and the clips that came out of it.
 *
 * The server half does two things the client cannot:
 *
 *  1. **It decides whether this id exists at all.** `getSourceWithClips` is
 *     org-scoped, so a source belonging to someone else is indistinguishable from
 *     one that was never created — both `notFound()`. Deriving that from the
 *     client snapshot instead would 404 on a real source that simply fell outside
 *     the snapshot's row cap.
 *
 *  2. **It mints the signed media links.** Clip media lives in a private bucket;
 *     every poster and every playable MP4 is a presigned URL with a one-hour life,
 *     so it has to be created per request and handed down. Everything else the page
 *     shows — the clip windows, the virality scores, the frame size, the claim —
 *     comes from the one `StudioData` read the (dashboard) layout already did.
 */
export default async function SourceDetailPage({ params }: RouteParams): Promise<React.ReactElement> {
  const supabase = createSupabaseServerClient()
  /* The (dashboard) layout is the auth gate and already resolved the org. */
  const orgId = await getOrgId(supabase)

  const data = await getSourceWithClips(orgId, params.id)
  if (!data) notFound()

  const media: Record<string, ClipMedia> = {}
  for (const clip of data.clips) {
    media[clip.id] = {
      thumbUrl: clip.thumb_url,
      previewUrl: clip.preview_url,
      postUrl: clip.post_url,
      postPlatform: clip.post_platform,
    }
  }

  // A source video has no poster of its own; its first clip's thumbnail is the cover.
  const cover = data.clips.find((c) => c.thumb_url !== null)?.thumb_url ?? null

  return <SourceDetail sourceId={params.id} cover={cover} media={media} />
}
