import { checkClipsReady } from '@/app/(dashboard)/workflows/clips-actions'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * Whether clips can be made on one connection, as JSON that no cache keeps: what `checkClipsReady` answers. A page
 * asks it of every connection as it opens, and an engine that does not answer takes ten seconds to say so: asked here,
 * it holds nothing else of the page (ADR-169).
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  return answerOwnPage(request, () => checkClipsReady(id))
}
