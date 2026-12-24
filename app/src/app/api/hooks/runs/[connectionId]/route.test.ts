import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import { RUN_SIGNATURE_HEADER, RUN_TIMESTAMP_HEADER } from '@/lib/live/run-signature'

/**
 * The run endpoint at its boundary: a body past 16 kB is refused before it is
 * read, each outcome of the ingest has its own answer, a flood from one
 * connection is slowed, and a database failure asks the sender to try again.
 */

const CONN = '22222222-2222-4222-8222-222222222222'

const state = vi.hoisted(() => ({
  ingest: vi.fn(async (_delivery: unknown): Promise<string> => 'stored'),
  told: [] as unknown[][],
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@/lib/live/run-ingest', () => ({
  RUN_EVENT_MAX_BYTES: 16 * 1024,
  ingestRunEvent: (delivery: unknown) => state.ingest(delivery),
}))

const { POST } = await import('./route')

const send = (body: string, connectionId = CONN): Promise<Response> =>
  POST(
    new Request(`https://dashboard.uwumat9.com/api/hooks/runs/${connectionId}`, {
      method: 'POST',
      headers: { [RUN_TIMESTAMP_HEADER]: '1793020000', [RUN_SIGNATURE_HEADER]: 'v1=abc' },
      body,
    }),
    { params: Promise.resolve({ connectionId }) },
  )

describe('POST /api/hooks/runs/[connectionId]', () => {
  beforeEach(() => {
    _clearRateLimits()
    state.told = []
    state.ingest.mockReset().mockResolvedValue('stored')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('hands the ingest the connection, both headers and the body as sent', async () => {
    expect((await send('{"runId":"r-1"}')).status).toBe(204)
    expect(state.ingest).toHaveBeenCalledWith({ connectionId: CONN, timestamp: '1793020000', signature: 'v1=abc', body: '{"runId":"r-1"}' })
  })

  it('answers each outcome in its own way', async () => {
    const answers: Record<string, number> = { stored: 204, ignored: 204, 'not-found': 404, unsigned: 401, stale: 401, invalid: 400 }
    for (const [outcome, status] of Object.entries(answers)) {
      state.ingest.mockResolvedValueOnce(outcome)
      expect((await send('{}')).status).toBe(status)
    }
  })

  it('refuses a body past 16 kB without handing it on, even when it does not say its length', async () => {
    expect((await send('x'.repeat(16 * 1024 + 1))).status).toBe(413)
    expect(state.ingest).not.toHaveBeenCalled()
  })

  it('slows a flood from one connection', async () => {
    let last = 0
    for (let i = 0; i < 601; i += 1) last = (await send('{}')).status
    expect(last).toBe(429)
  })

  it('asks the sender to try again, and tells why, when the run cannot be stored', async () => {
    const broke = new Error('database unreachable')
    state.ingest.mockRejectedValueOnce(broke)

    expect((await send('{}')).status).toBe(503)
    expect(state.told).toEqual([['run.unstored', expect.any(String), 'error', {}, { cause: broke }]])
  })
})
