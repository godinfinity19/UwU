import { rateLimit } from '@/lib/guardrails/rate-limit'
import { ingestRunEvent, RUN_EVENT_MAX_BYTES, type RunIngestResult } from '@/lib/live/run-ingest'
import { RUN_SIGNATURE_HEADER, RUN_TIMESTAMP_HEADER } from '@/lib/live/run-signature'
import { readCappedText } from '@/lib/net/capped-body'
import { reportServerTrouble } from '@/lib/observability/server'

/**
 * Where the workflows we install report their runs (ADR-091 rule 6, the
 * contract in `docs/api.md`): one signed event per POST, answered with a bare
 * status. The signature and the organisation are the ingest's (`lib/live/run-ingest.ts`).
 */
export const dynamic = 'force-dynamic'

/**
 * Far above what one workflow reports, low enough that a flood of forged events
 * costs this isolate a database read only this often. Per isolate, approximate.
 */
const EVENTS_PER_CONNECTION = { limit: 600, windowMs: 60_000 } as const

const ANSWER: Readonly<Record<RunIngestResult, number>> = {
  stored: 204,
  ignored: 204,
  'not-found': 404,
  unsigned: 401,
  stale: 401,
  invalid: 400,
}

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request, { params }: { params: Promise<{ connectionId: string }> }): Promise<Response> {
  const { connectionId } = await params
  if (!rateLimit(`run-events:${connectionId}`, EVENTS_PER_CONNECTION.limit, EVENTS_PER_CONNECTION.windowMs).allowed) {
    return answer(429)
  }
  const body = await readCappedText(request, RUN_EVENT_MAX_BYTES)
  if (!body.ok) return answer(body.reason === 'tooLarge' ? 413 : 400)

  try {
    const outcome = await ingestRunEvent({
      connectionId,
      timestamp: request.headers.get(RUN_TIMESTAMP_HEADER),
      signature: request.headers.get(RUN_SIGNATURE_HEADER),
      body: body.text,
    })
    return answer(ANSWER[outcome])
  } catch (error) {
    reportServerTrouble('run.unstored', '[live] a run event could not be stored', 'error', {}, { cause: error })
    return answer(503)
  }
}
