import { readVideoLink } from '@/app/(dashboard)/workflows/find-actions'
import { fail } from '@/lib/action-result'
import { readAsked } from '@/lib/net/asked-body'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * Whose video a pasted link names (`{ link, fromGoogle }`): what `readVideoLink` answers. It waits on YouTube, so as a server
 * action it held every press after it (ADR-169). A `POST`, since a link a person pastes may carry who shared it, and an
 * address is kept in logs.
 */
export const dynamic = 'force-dynamic'

/** Room for the longest link a run takes, 300 characters, every one written the long way. */
const ASK_MAX_BYTES = 4 * 1024

export async function POST(request: Request): Promise<Response> {
  return answerOwnPage(request, async () => {
    const asked = await readAsked(request, ASK_MAX_BYTES)
    return asked ? readVideoLink(asked.link, asked.fromGoogle) : fail('err.invalid')
  })
}
