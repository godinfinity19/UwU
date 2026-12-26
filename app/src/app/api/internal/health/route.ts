import { NextResponse } from 'next/server'
import { z } from 'zod'

import { getEncryptionKey } from '@/lib/env'
import { checkConnections, HEALTH_BATCH_SIZE, planHealthChecks } from '@/lib/live/health'
import { internalBody, isInternalCall } from '@/lib/live/internal'
import { reportServerTrouble } from '@/lib/observability/server'
import { settleOpenRuns } from '@/lib/runs/settle'

/**
 * The minute's health check, called by the Worker's own cron and queue handlers
 * in process (ADR-091 rule 5, `lib/live/health-dispatch.ts`). The Worker's
 * entry answers this path with a 404 from outside; the token is the second lock.
 * Once a batch is checked, the engines that answered are asked about the runs of
 * ours nobody watches (`lib/runs/settle.ts`).
 */
export const dynamic = 'force-dynamic'

const bodySchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('plan') }),
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  z.object({ op: z.literal('check'), ids: z.array(z.guid()).min(1).max(HEALTH_BATCH_SIZE) }),
])

/** The runs' part of a batch: null when they could not be read, which is told and leaves the check as it stands. */
async function settleRuns(ids: readonly string[]): Promise<Awaited<ReturnType<typeof settleOpenRuns>> | null> {
  try {
    return await settleOpenRuns(ids, Date.now())
  } catch (error) {
    reportServerTrouble('minute.failed', '[runs] the open runs could not be read', 'error', { lane: 'runs', op: 'settle' }, { cause: error })
    return null
  }
}

export async function POST(request: Request): Promise<Response> {
  // a 404, not a 401: from outside, this route does not exist
  if (!(await isInternalCall(request, new Uint8Array(getEncryptionKey())))) {
    return new Response('not found', { status: 404 })
  }
  const parsed = bodySchema.safeParse(await internalBody(request))
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 })

  try {
    if (parsed.data.op === 'plan') return NextResponse.json({ batches: await planHealthChecks() })
    const outcomes = await checkConnections(parsed.data.ids)
    return NextResponse.json({ outcomes, runs: await settleRuns(parsed.data.ids) })
  } catch (error) {
    const { op } = parsed.data
    reportServerTrouble('minute.failed', `[live] the health ${op} failed`, 'error', { lane: 'health', op }, { cause: error })
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
}
