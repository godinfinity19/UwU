import { answerClipFetch } from '@/lib/publishing/clip-fetch'
import { answerCoverFetch } from '@/lib/publishing/cover-fetch'
import { COVER_FILE_NAME } from '@/lib/publishing/cover-ticket'

/**
 * The address a platform fetches from itself (ADR-172): Meta, for a clip no request of ours may carry (BUG-61), and
 * for a Reel's kept cover where storage cannot hand out an address of its own. No session: the ticket in the query is
 * the whole of the right to it (`lib/publishing/clip-fetch.ts`, `cover-fetch.ts`), and each kind opens only its own.
 */
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ file: string }> }

const fetchOf = async (method: 'GET' | 'HEAD', request: Request, { params }: Context): Promise<Response> => {
  const { file } = await params
  const ask = { userAgent: request.headers.get('user-agent'), range: request.headers.get('range') }
  const ticket = new URL(request.url).searchParams.get('t')
  if (file === COVER_FILE_NAME) return answerCoverFetch(method, ticket, ask)
  return answerClipFetch(method, file, ticket, ask)
}

export async function GET(request: Request, context: Context): Promise<Response> {
  return fetchOf('GET', request, context)
}

export async function HEAD(request: Request, context: Context): Promise<Response> {
  return fetchOf('HEAD', request, context)
}
