import { describe, expect, it, vi } from 'vitest'

import { INTERNAL_PUBLISHING_PATH } from './internal'
import { dispatchPublishingMessages, dispatchPublishingPlan, isPublishMessage, splitQueued } from './publishing-dispatch'

/**
 * The Worker's half of the scheduler (ADR-117): the cron asks the app for the minute's plan and queues each due
 * publication; each queued one is handed back to the app to be started, and acknowledged only when the app
 * answered. The queue is the health check's own (ADR-095: one queue), so a delivery is split by whose each
 * message is before either half reads it.
 */

const ORIGIN = 'https://dashboard.uwumat9.com'
const PROOF = 'internal-call-proof'
const ID = 'b0000000-0000-4000-8000-000000000001'

function app(answer: (body: unknown) => Response) {
  const seen: Array<{ url: string; method: string; authorization: string | null; body: unknown }> = []
  const fetch = vi.fn(async (request: Request) => {
    const body: unknown = await request.json()
    seen.push({ url: request.url, method: request.method, authorization: request.headers.get('authorization'), body })
    return answer(body)
  })
  return { fetch, seen }
}

const message = (body: unknown) => ({ body, ack: vi.fn(), retry: vi.fn() })

describe('dispatchPublishingPlan', () => {
  it('asks the app for the minute’s plan and queues each due publication, at most a hundred a send', async () => {
    const due = Array.from({ length: 130 }, (_, i) => `b0000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const { fetch, seen } = app(() => Response.json({ asked: 3, due }))
    const queue = { sendBatch: vi.fn(async (_messages: Iterable<{ body: { kind: 'publish'; id: string } }>) => undefined) }

    await expect(dispatchPublishingPlan(fetch, queue, ORIGIN, PROOF)).resolves.toBe(130)

    expect(seen).toEqual([{ url: `${ORIGIN}${INTERNAL_PUBLISHING_PATH}`, method: 'POST', authorization: `Bearer ${PROOF}`, body: { op: 'plan' } }])
    const sent = queue.sendBatch.mock.calls.map(([messages]) => [...messages])
    expect(sent.map((messages) => messages.length)).toEqual([100, 30])
    expect(sent[0]?.[0]).toEqual({ body: { kind: 'publish', id: due[0] } })
  })

  it('queues nothing on a minute with nothing due', async () => {
    const { fetch } = app(() => Response.json({ asked: 0, due: [] }))
    const queue = { sendBatch: vi.fn() }

    await expect(dispatchPublishingPlan(fetch, queue, ORIGIN, PROOF)).resolves.toBe(0)
    expect(queue.sendBatch).not.toHaveBeenCalled()
  })

  it('throws when the app could not plan, or answered without its due list, so the minute is logged as failed', async () => {
    await expect(dispatchPublishingPlan(app(() => new Response(null, { status: 503 })).fetch, { sendBatch: vi.fn() }, ORIGIN, PROOF)).rejects.toThrow(/503/)
    await expect(dispatchPublishingPlan(app(() => Response.json({ due: [7] })).fetch, { sendBatch: vi.fn() }, ORIGIN, PROOF)).rejects.toThrow(/due/)
  })
})

describe('dispatchPublishingMessages', () => {
  it('acknowledges a publication the app started and retries one it could not', async () => {
    const { fetch, seen } = app((body) => (JSON.stringify(body).includes('retry-me') ? new Response(null, { status: 503 }) : Response.json({ status: 'processing' })))
    const done = message({ kind: 'publish', id: ID })
    const again = message({ kind: 'publish', id: 'retry-me' })

    await dispatchPublishingMessages(fetch, [done, again], ORIGIN, PROOF)

    expect(seen[0]?.body).toEqual({ op: 'start', id: ID })
    expect(done.ack).toHaveBeenCalled()
    expect(again.retry).toHaveBeenCalled()
    expect(again.ack).not.toHaveBeenCalled()
  })

  it('drops a message that names no publication without asking the app: a retry cannot mend it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { fetch } = app(() => Response.json({}))
    const broken = message({ kind: 'publish', id: 7 })

    await dispatchPublishingMessages(fetch, [broken], ORIGIN, PROOF)

    expect(fetch).not.toHaveBeenCalled()
    expect(broken.ack).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('retries a publication whose call failed outright', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing = vi.fn(async () => {
      throw new Error('internal call failed')
    })
    const queued = message({ kind: 'publish', id: ID })

    await dispatchPublishingMessages(failing, [queued], ORIGIN, PROOF)

    expect(queued.retry).toHaveBeenCalled()
    logged.mockRestore()
  })
})

describe('splitQueued', () => {
  it('hands the scheduler its messages and the health check every other, each in the order it came', () => {
    const first = message({ kind: 'publish', id: ID })
    const health = message({ ids: ['22222222-2222-4222-8222-222222222222'] })
    const second = message({ kind: 'publish', id: 'b0000000-0000-4000-8000-000000000002' })
    const odd = message('neither')

    expect(splitQueued([first, health, second, odd])).toEqual({ publishing: [first, second], rest: [health, odd] })
  })

  it('reads a publication message by its kind and its id, nothing else', () => {
    expect(isPublishMessage({ kind: 'publish', id: ID })).toBe(true)
    for (const body of [null, 'publish', { kind: 'publish' }, { kind: 'check', id: ID }, { ids: [ID] }]) {
      expect(isPublishMessage(body), JSON.stringify(body)).toBe(false)
    }
  })
})
