import { readChannelVideos } from '@/app/(dashboard)/workflows/long-to-shorts/automation-actions'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * A page of a channel's videos (`?account=…&after=…`): what `readChannelVideos` answers. It may ask YouTube, and keeps
 * what YouTube said so nobody asks again: a sync, not a change anyone asked for, so a `GET` may do it. Asked here, it
 * holds nothing else of the page (ADR-169).
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  const asked = new URL(request.url).searchParams
  return answerOwnPage(request, () => readChannelVideos({ accountId: asked.get('account'), after: asked.get('after') }))
}
