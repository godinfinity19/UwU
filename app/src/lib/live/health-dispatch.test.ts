import { describe, expect, it, vi } from 'vitest'

import { dispatchHealthMessages, dispatchHealthPlan } from './health-dispatch'
import { INTERNAL_HEALTH_PATH } from './internal'

/**
 * The Worker's half of the health check: the cron asks the app for the minute's
 * batches and queues them; each queued batch is handed back to the app, and
 * acknowledged only when the app checked it.
 */

const ORIGIN = 'https://dashboard.uwumat9.com'
const TOKEN = 'internal-token'
const ID = '22222222-2222-4222-8222-222222222222'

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

describe('dispatchHealthPlan', () => {
  it("asks the app for the minute's batches and queues them, at most a hundred a send", async () => {
    const batches = Array.from({ length: 250 }, () => [ID])
    const { fetch, seen } = app(() => Response.json({ batches }))
    const queue = { sendBatch: vi.fn(async (_messages: Iterable<{ body: { ids: string[] } }>) => undefined) }

    await expect(dispatchHealthPlan(fetch, queue, ORIGIN, TOKEN)).resolves.toBe(250)

    expect(seen).toEqual([{ url: `${ORIGIN}${INTERNAL_HEALTH_PATH}`, method: 'POST', authorization: `Bearer ${TOKEN}`, body: { op: 'plan' } }])
    const sent = queue.sendBatch.mock.calls.map(([messages]) => [...messages])
    expect(sent.map((messages) => messages.length)).toEqual([100, 100, 50])
    expect(sent[0]?.[0]).toEqual({ body: { ids: [ID] } })
  })

  it('throws when the app could not plan, so the failure is logged and the next minute tries again', async () => {
    const { fetch } = app(() => new Response(null, { status: 503 }))

    await expect(dispatchHealthPlan(fetch, { sendBatch: vi.fn() }, ORIGIN, TOKEN)).rejects.toThrow(/503/)
  })
})

describe('dispatchHealthMessages', () => {
  it('acknowledges a batch the app checked and retries one it could not', async () => {
    const { fetch, seen } = app((body) => (JSON.stringify(body).includes('retry-me') ? new Response(null, { status: 503 }) : Response.json({ outcomes: [] })))
    const done = message({ ids: [ID] })
    const again = message({ ids: ['retry-me'] })

    await dispatchHealthMessages(fetch, [done, again], ORIGIN, TOKEN)

    expect(seen[0]?.body).toEqual({ op: 'check', ids: [ID] })
    expect(done.ack).toHaveBeenCalled()
    expect(again.retry).toHaveBeenCalled()
    expect(again.ack).not.toHaveBeenCalled()
  })

  it('drops a malformed message without asking the app: a retry cannot mend it', async () => {
    const { fetch } = app(() => Response.json({}))
    const broken = message({ ids: 'not a list' })

    await dispatchHealthMessages(fetch, [broken], ORIGIN, TOKEN)

    expect(fetch).not.toHaveBeenCalled()
    expect(broken.ack).toHaveBeenCalled()
  })

  it('retries a batch whose call failed outright', async () => {
    const failing = vi.fn(async () => {
      throw new Error('internal call failed')
    })
    const queued = message({ ids: [ID] })

    await dispatchHealthMessages(failing, [queued], ORIGIN, TOKEN)

    expect(queued.retry).toHaveBeenCalled()
  })
})
