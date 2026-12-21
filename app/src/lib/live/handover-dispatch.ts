import { INTERNAL_HANDOVER_PATH, internalRequest } from './internal'

/**
 * The Worker's half of a server's handover (ADR-199), framework-free like the scheduler's (`publishing-dispatch.ts`):
 * the minute's cron asks the app to do the product's part, which today is to report the intake of each server being
 * handed over as frozen. Nothing is queued: a report is one short question to the journal, and the next minute asks
 * again for a server still waiting.
 */
export async function dispatchHandoverPlan(app: (request: Request) => Promise<Response>, origin: string, token: string): Promise<void> {
  const response = await app(internalRequest(origin, token, INTERNAL_HANDOVER_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the handover plan answered ${response.status}`)
}
