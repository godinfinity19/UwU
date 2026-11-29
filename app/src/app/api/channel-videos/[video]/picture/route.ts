import { z } from 'zod'

import { isFailure } from '@/lib/action-result'
import { channelVideoIdOf } from '@/lib/automation/channel-page'
import { fetchVideoPicture } from '@/lib/templates/content-repost/video-picture'

import { session } from '@/app/(dashboard)/engines/access'

/**
 * The picture of a video in a channel's list (the channel's videos tab), for a member of the organisation that keeps
 * the list. The page names a row of the list, never a video: the video's id is read from the row, in the person's
 * organisation, and its public picture is fetched here, so a visitor's browser never talks to the video's platform
 * and this origin cannot be asked for a picture of anyone's choosing. A row that is not the organisation's, or whose
 * picture is not a small JPEG, has none.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'
/** A video's picture seldom changes: the browser keeps it a day, for this person alone. */
const KEPT_A_DAY = 'private, max-age=86400'

const rowId = z.guid()

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

export async function GET(_request: Request, { params }: { params: Promise<{ video: string }> }): Promise<Response> {
  const { video } = await params

  const s = await session()
  if (isFailure(s)) return answer(s.key === 'err.signIn' ? 401 : 503)

  const row = rowId.safeParse(video)
  if (!row.success) return answer(404)
  const videoId = await channelVideoIdOf(s.orgId, row.data)
  if (videoId === null) return answer(404)
  // a string is never handed to `isFailure`, which reads a member of an object
  if (typeof videoId !== 'string') return answer(503)

  const picture = await fetchVideoPicture(videoId)
  if (!picture) return answer(404)

  return new Response(picture, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(picture.byteLength),
      'Cache-Control': KEPT_A_DAY,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
