import { paintCover, pickCoverMoment, writeHook, writeWords } from '@/app/(dashboard)/workflows/editor-actions'
import { fail, type ActionResult } from '@/lib/action-result'
import { COVER_FRAME_MAX_BYTES } from '@/lib/editor/cover'
import { readCappedBytes, readCappedText } from '@/lib/net/capped-body'
import { isFromOwnPage } from '@/lib/net/own-page'

/**
 * Where a page asks the editor for something of one clip: its words, its hook line, the moment its cover is painted
 * from, and the cover (ADR-137, ADR-151). Each answers what its function answers, as JSON that no cache keeps. They
 * were server actions, and a page's actions go one at a time: the publish pressed while a model worked waited for it
 * (ADR-169, ISSUES §3).
 */
export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' }
/** The largest ask that is not a picture: a clip's number, the platforms named and a language. */
const ASK_MAX_BYTES = 4 * 1024

type Asked = Readonly<Record<string, unknown>>
type Answering = (run: string, request: Request) => Promise<ActionResult<unknown>>

/** What the page sent, as an object whose members each function reads for itself; null for anything else. */
async function readAsked(request: Request): Promise<Asked | null> {
  const body = await readCappedText(request, ASK_MAX_BYTES)
  if (!body.ok) return null
  try {
    const asked: unknown = JSON.parse(body.text)
    return typeof asked === 'object' && asked !== null && !Array.isArray(asked) ? (asked as Asked) : null
  } catch {
    return null
  }
}

const asking =
  (ask: (run: string, asked: Asked) => Promise<ActionResult<unknown>>): Answering =>
  async (run, request) => {
    const asked = await readAsked(request)
    return asked ? ask(run, asked) : fail('err.invalid')
  }

const ASKS: ReadonlyMap<string, Answering> = new Map([
  ['words', asking((run, { clip, platforms, language }) => writeWords(run, clip, platforms, language))],
  ['hook', asking((run, { clip }) => writeHook(run, clip))],
  ['moment', asking((run, { clip }) => pickCoverMoment(run, clip))],
  // a cover's frame is the whole body: a picture, not words
  ['cover', async (run, request) => paintCover(run, await readCappedBytes(request, COVER_FRAME_MAX_BYTES))],
])

export async function POST(request: Request, { params }: { params: Promise<{ run: string; ask: string }> }): Promise<Response> {
  if (!isFromOwnPage(request)) return Response.json(fail('err.forbidden'), { status: 403, headers: HEADERS })
  const { run, ask } = await params
  const answering = ASKS.get(ask)
  if (!answering) return new Response(null, { status: 404, headers: HEADERS })
  return Response.json(await answering(run, request), { headers: HEADERS })
}
