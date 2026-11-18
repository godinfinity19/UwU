import { isFailure } from '@/lib/action-result'
import { fetchVideoPicture } from '@/lib/templates/content-repost/video-picture'

import { session } from '@/app/(dashboard)/engines/access'
import { findRunRequest } from '@/app/(dashboard)/workflows/clips-access'

/**
 * The picture of the video a run made clips from (ADR-114 #10), for a member of the run's organisation. The
 * page names a run, never a video: the video's id is read from what the run kept, and its public picture is
 * fetched here, so a visitor's browser never talks to the video's platform and this origin cannot be asked for
 * a picture of anyone's choosing. A run that kept no request, or whose picture is not a small JPEG, has none.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'
/** A video's picture seldom changes: the browser keeps it a day, for this person alone. */
const KEPT_A_DAY = 'private, max-age=86400'

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

export async function GET(_request: Request, { params }: { params: Promise<{ run: string }> }): Promise<Response> {
  const { run } = await params

  const s = await session()
  if (isFailure(s)) return answer(s.key === 'err.signIn' ? 401 : 503)

  const asked = await findRunRequest(s, run)
  if (asked === null) return answer(404)
  if (isFailure(asked)) return answer(503)

  const picture = await fetchVideoPicture(asked.videoId)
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
