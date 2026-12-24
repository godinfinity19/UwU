import { walkChannels } from '@/app/(dashboard)/workflows/takeout-actions'
import { fail } from '@/lib/action-result'
import { readAsked } from '@/lib/net/asked-body'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * A step of the archive way's walk of the connected channels (`{ cursor }`): what `walkChannels` answers. It waits on
 * YouTube, so as a server action it held every press after it (ADR-169).
 */
export const dynamic = 'force-dynamic'

/** The largest ask: a cursor. */
const ASK_MAX_BYTES = 1024

export async function POST(request: Request): Promise<Response> {
  return answerOwnPage(request, async () => {
    const asked = await readAsked(request, ASK_MAX_BYTES)
    return asked ? walkChannels(asked.cursor) : fail('err.invalid')
  })
}
