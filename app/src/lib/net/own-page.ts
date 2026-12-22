import { fail } from '@/lib/action-result'

const HEADERS = { 'Cache-Control': 'private, no-store' }

/**
 * What a route answers the dashboard's own page (ADR-169): what `ask` answers, a refusal included, as JSON that no
 * cache keeps. A page of any other origin is refused before anything is asked, as Next refuses a server action it did
 * not send. That holds for a read too: one of these may spend an engine's calls or a platform's quota.
 */
export async function answerOwnPage(request: Request, ask: () => Promise<unknown>): Promise<Response> {
  if (!isFromOwnPage(request)) return Response.json(fail('err.forbidden'), { status: 403, headers: HEADERS })
  return Response.json(await ask(), { headers: HEADERS })
}

/**
 * Whether a page of the dashboard's own origin asked. `same-site` is refused: a customer's engine may stand on a name
 * beside ours, and the session's cookie goes with what its pages send. A browser that does not say is let through, as
 * at sign-out.
 */
function isFromOwnPage(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin'
}
