import { viewEngineWorkflow } from '@/app/(dashboard)/engines/workflow-actions'
import { answerOwnPage } from '@/lib/net/own-page'

/** One workflow's steps and how they connect, read from its engine now: what `viewEngineWorkflow` answers (ADR-075, ADR-169). */
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; workflow: string }> }): Promise<Response> {
  const { id, workflow } = await params
  return answerOwnPage(request, () => viewEngineWorkflow(id, workflow))
}
