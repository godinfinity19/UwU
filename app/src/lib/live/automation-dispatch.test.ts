import { describe, expect, it, vi } from 'vitest'

import { dispatchAutomationMessages, dispatchAutomationPlan, isAutomationMessage, splitAutomation } from './automation-dispatch'
import { INTERNAL_AUTOMATION_PATH } from './internal'

/**
 * The Worker's half of full automation (ADR-139): the plan's due jobs are queued, a hundred to a batch; each queued
 * job is handed back to the app and acknowledged when it answered, retried when it could not; and the automation's
 * messages are told apart from the scheduler's and the health check's that share the queue.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001'
const ORIGIN = 'https://dashboard.uwumat9.com'

function queued(body: unknown) {
  return { body, ack: vi.fn(), retry: vi.fn() }
}

describe('splitAutomation', () => {
  it('takes the automation’s messages out of a delivery, keeping each half in order', () => {
    const a = { body: { kind: 'automation', org: ORG, id: '1' } }
    const p = { body: { kind: 'publish', id: '2' } }
    const h = { body: { ids: ['3'] } }
    const b = { body: { kind: 'automation', org: ORG, id: '4' } }
    expect(splitAutomation([a, p, h, b])).toEqual({ automation: [a, b], rest: [p, h] })
    expect(isAutomationMessage({ kind: 'automation', id: '1' })).toBe(false)
  })
})

describe('dispatchAutomationPlan', () => {
  it('asks the app for the plan with the token and queues each due job, a hundred to a batch', async () => {
    const due = Array.from({ length: 150 }, (_, i) => ({ org: ORG, id: String(i) }))
    const seen: Request[] = []
    const app = vi.fn(async (request: Request) => {
      seen.push(request)
      return Response.json({ looked: 0, queued: 0, due })
    })
    const sendBatch = vi.fn(async () => undefined)
    expect(await dispatchAutomationPlan(app, { sendBatch }, ORIGIN, 'token')).toBe(150)
    const request = seen[0] as Request
    expect(new URL(request.url).pathname).toBe(INTERNAL_AUTOMATION_PATH)
    expect(request.headers.get('authorization')).toBe('Bearer token')
    expect(await request.json()).toEqual({ op: 'plan' })
    expect(sendBatch.mock.calls.map((call) => [...(call as unknown as [Iterable<unknown>])[0]].length)).toEqual([100, 50])
    expect([...(sendBatch.mock.calls[0] as unknown as [Iterable<{ body: unknown }>])[0]][0]).toEqual({ body: { kind: 'automation', org: ORG, id: '0' } })
  })

  it('fails loudly when the app answers badly or without its due jobs, queuing nothing', async () => {
    const sendBatch = vi.fn(async () => undefined)
    await expect(dispatchAutomationPlan(async () => new Response('no', { status: 503 }), { sendBatch }, ORIGIN, 't')).rejects.toThrow('503')
    await expect(dispatchAutomationPlan(async () => Response.json({ due: [{ id: '1' }] }), { sendBatch }, ORIGIN, 't')).rejects.toThrow('due jobs')
    expect(sendBatch).not.toHaveBeenCalled()
  })
})

describe('dispatchAutomationMessages', () => {
  it('hands each job to the app in its organisation, acknowledges what it answered and retries what it could not', async () => {
    const ok = queued({ kind: 'automation', org: ORG, id: '1' })
    const busy = queued({ kind: 'automation', org: ORG, id: '2' })
    const thrown = queued({ kind: 'automation', org: ORG, id: '3' })
    const bodies: unknown[] = []
    const app = vi.fn(async (request: Request) => {
      const body = (await request.json()) as { id: string }
      bodies.push(body)
      if (body.id === '3') throw new Error('down')
      return new Response(null, { status: body.id === '1' ? 200 : 503 })
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await dispatchAutomationMessages(app, [ok, busy, thrown], ORIGIN, 'token')
    expect(ok.ack).toHaveBeenCalled()
    expect(busy.retry).toHaveBeenCalled()
    expect(thrown.retry).toHaveBeenCalled()
    expect(bodies[0]).toEqual({ op: 'advance', org: ORG, id: '1' })
    log.mockRestore()
  })

  it('drops a message without a job, saying so', async () => {
    const bad = queued({ kind: 'automation', id: '1' })
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await dispatchAutomationMessages(vi.fn(), [bad], ORIGIN, 'token')
    expect(bad.ack).toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('without a job'))
    log.mockRestore()
  })
})
