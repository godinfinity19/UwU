import { findOwnVideo } from '@/app/(dashboard)/workflows/find-actions'
import { fail } from '@/lib/action-result'
import { readAsked } from '@/lib/net/asked-body'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * A step of the search for the video a file is (`{ file, cursor }`): what `findOwnVideo` answers. It waits on YouTube,
 * so as a server action it held every press after it (ADR-169). A `POST`, since a file's name is the person's and an
 * address is kept in logs.
 */
export const dynamic = 'force-dynamic'

/** Room for a file's name of 1,024 letters and two carried titles of 300, every letter written the long way. */
const ASK_MAX_BYTES = 16 * 1024

export async function POST(request: Request): Promise<Response> {
  return answerOwnPage(request, async () => {
    const asked = await readAsked(request, ASK_MAX_BYTES)
    return asked ? findOwnVideo(asked.file, asked.cursor) : fail('err.invalid')
  })
}
