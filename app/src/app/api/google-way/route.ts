import { readGoogleWay } from '@/app/(dashboard)/workflows/google-actions'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * What waits for Google, for a member of a workspace the way is open for (ADR-215): `readGoogleWay`'s answer as JSON
 * that no cache keeps. The page reads it again each minute while a video waits, so it is a route and never a server
 * action (ADR-169): Next sends a page's server actions one at a time, and one read that hung would hold every one.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  return answerOwnPage(request, readGoogleWay)
}
