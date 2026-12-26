import { INTERNAL_HANDOVER_PATH, internalRequest } from './internal'

/**
 * The Worker's half of a server's handover (ADR-199), framework-free like the scheduler's (`publishing-dispatch.ts`):
 * the minute's cron asks the app to do the product's parts, which today are to report the intake of each server being
 * handed over as frozen, to drain the ones frozen before (ADR-200), and to tell a person of an agent that never came in,
 * that stopped asking, or that never ended its release (ADR-206). Nothing is queued: each part is a few short questions
 * about at most a hundred servers, and the next minute asks again for a server still waiting.
 */
export async function dispatchHandoverPlan(app: (request: Request) => Promise<Response>, origin: string, token: string): Promise<void> {
  const response = await app(internalRequest(origin, token, INTERNAL_HANDOVER_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the handover plan answered ${response.status}`)
}
