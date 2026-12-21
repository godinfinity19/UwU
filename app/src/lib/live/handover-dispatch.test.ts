import { describe, expect, it } from 'vitest'

import { dispatchHandoverPlan } from './handover-dispatch'
import { INTERNAL_HANDOVER_PATH } from './internal'

/**
 * The Worker's half of a server's handover (ADR-199): the minute's cron asks the app, in process and with the token,
 * to do the product's part; a minute the app could not answer fails out loud.
 */

const ORIGIN = 'https://dashboard.uwumat9.com'

describe('dispatchHandoverPlan', () => {
  it('asks the app for the minute with the token', async () => {
    const seen: Request[] = []
    await dispatchHandoverPlan(
      async (request) => {
        seen.push(request)
        return Response.json({ frozen: 1, starting: 0 })
      },
      ORIGIN,
      'token',
    )
    expect(seen).toHaveLength(1)
    const request = seen[0] as Request
    expect(new URL(request.url).pathname).toBe(INTERNAL_HANDOVER_PATH)
    expect(request.headers.get('authorization')).toBe('Bearer token')
    expect(await request.json()).toEqual({ op: 'plan' })
  })

  it('fails when the app could not do it, so the minute is logged as failed', async () => {
    await expect(dispatchHandoverPlan(async () => new Response('no', { status: 503 }), ORIGIN, 'token')).rejects.toThrow('503')
  })
})
