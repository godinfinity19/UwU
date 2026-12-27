import { checkOwnFile } from '@/app/(dashboard)/workflows/find-actions'
import { fail } from '@/lib/action-result'
import { readAsked } from '@/lib/net/asked-body'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * Whether a file is the video a person chose first (`{ video, file }`): what `checkOwnFile` answers. It waits on
 * YouTube, so as a server action it held every press after it (ADR-169). A `POST`, since a file's name is the person's
 * and an address is kept in logs.
 */
export const dynamic = 'force-dynamic'

/** Room for a file's name of 1,024 letters, every one written the long way, beside the video's two ids. */
const ASK_MAX_BYTES = 8 * 1024

export async function POST(request: Request): Promise<Response> {
  return answerOwnPage(request, async () => {
    const asked = await readAsked(request, ASK_MAX_BYTES)
    return asked ? checkOwnFile(asked.video, asked.file) : fail('err.invalid')
  })
}
