import { advancePublications, readPublishing } from '@/app/(dashboard)/workflows/publish-actions'
import { fail } from '@/lib/action-result'

/**
 * Where a run's clips went, read by its page, and moved on while a platform still holds one: what `readPublishing` and
 * `advancePublications` answer, as JSON that no cache keeps. Both were server actions, and a page's actions go one at
 * a time: one platform that did not answer held the next clip's publish behind it (ADR-169, ISSUES §3).
 */
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }

type Context = { params: Promise<{ run: string }> }

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const { run } = await params
  return Response.json(await readPublishing(run), { headers: HEADERS })
}

/**
 * Whether a page of the dashboard's own origin asked, as Next requires of a server action. `same-site` is refused:
 * a customer's engine may stand on a name beside ours, and the session's cookie goes with what its pages send.
 * A browser that does not say is let through, as at sign-out.
 */
function isFromOwnPage(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin'
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  if (!isFromOwnPage(request)) return Response.json(fail('err.forbidden'), { status: 403, headers: HEADERS })
  const { run } = await params
  return Response.json(await advancePublications(run), { headers: HEADERS })
}
