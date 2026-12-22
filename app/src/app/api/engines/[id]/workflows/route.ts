import { listEngineWorkflows } from '@/app/(dashboard)/engines/workflow-actions'
import { answerOwnPage } from '@/lib/net/own-page'

/**
 * The workflows on one connection's engine, read now: what `listEngineWorkflows` answers. An engine that does not
 * answer takes ten seconds to say so: asked here, it holds nothing else of the page (ADR-169).
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  return answerOwnPage(request, () => listEngineWorkflows(id))
}
