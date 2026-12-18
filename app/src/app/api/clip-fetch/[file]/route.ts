import { answerClipFetch } from '@/lib/publishing/clip-fetch'

/**
 * The address a platform fetches a clip from itself (ADR-172): Meta, for a clip no request of ours may carry
 * (BUG-61). No session: the ticket in the query is the whole of the right to the clip (`lib/publishing/clip-fetch.ts`).
 */
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ file: string }> }

const fetchOf = async (method: 'GET' | 'HEAD', request: Request, { params }: Context): Promise<Response> => {
  const { file } = await params
  const ask = { userAgent: request.headers.get('user-agent'), range: request.headers.get('range') }
  return answerClipFetch(method, file, new URL(request.url).searchParams.get('t'), ask)
}

export async function GET(request: Request, context: Context): Promise<Response> {
  return fetchOf('GET', request, context)
}

export async function HEAD(request: Request, context: Context): Promise<Response> {
  return fetchOf('HEAD', request, context)
}
