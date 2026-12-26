import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { INTERNAL_HEALTH_PATH, internalToken } from '@/lib/live/internal'

/**
 * The health route at its boundary: it exists only for the Worker's token,
 * plans the sweep or checks one batch, and answers 503 so the queue retries
 * when the database cannot be read. After a batch's check, the runs nobody
 * watches on its engines are settled, and that failing costs the check nothing.
 */

const KEY = new Uint8Array(32).fill(6)
const IDS = ['22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000001']

const state = vi.hoisted(() => ({
  plan: vi.fn(async (): Promise<string[][]> => []),
  check: vi.fn(async (ids: readonly string[]) => ids.map((id) => ({ id, result: 'unchanged' }))),
  settle: vi.fn(async () => ({ ended: 0, open: 0, unheard: 0 })),
  order: [] as string[],
  told: [] as unknown[][],
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))

vi.mock('@/lib/live/health', () => ({
  HEALTH_BATCH_SIZE: 50,
  planHealthChecks: () => state.plan(),
  checkConnections: (ids: readonly string[]) => state.check(ids),
}))

vi.mock('@/lib/runs/settle', () => ({
  settleOpenRuns: (ids: readonly string[], nowMs: number) => (state.settle as (...args: unknown[]) => unknown)(ids, nowMs),
}))

const { POST } = await import('./route')

async function call(body: unknown, token?: string): Promise<Response> {
  return POST(
    new Request(`https://dashboard.uwumat9.com${INTERNAL_HEALTH_PATH}`, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

describe('POST /api/internal/health', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'))
    state.told = []
    state.plan.mockReset().mockResolvedValue([IDS])
    state.order = []
    state.check.mockReset().mockImplementation(async (ids) => {
      state.order.push('check')
      return ids.map((id) => ({ id, result: 'unchanged' }))
    })
    state.settle.mockReset().mockImplementation(async () => {
      state.order.push('settle')
      return { ended: 1, open: 0, unheard: 0 }
    })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('does not exist without the Worker’s token, and touches nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404)
    expect((await call({ op: 'plan' }, 'guess')).status).toBe(404)
    expect(state.plan).not.toHaveBeenCalled()
  })

  it('plans the sweep', async () => {
    const response = await call({ op: 'plan' }, await internalToken(KEY))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ batches: [IDS] })
  })

  it('checks one batch, any id Postgres accepts', async () => {
    const response = await call({ op: 'check', ids: IDS }, await internalToken(KEY))

    expect(response.status).toBe(200)
    expect(state.check).toHaveBeenCalledWith(IDS)
  })

  it('then settles the runs nobody watches on those engines, once their check says which answer', async () => {
    const response = await call({ op: 'check', ids: IDS }, await internalToken(KEY))

    expect(state.settle).toHaveBeenCalledWith(IDS, expect.any(Number))
    expect(state.order).toEqual(['check', 'settle'])
    expect(await response.json()).toMatchObject({ runs: { ended: 1, open: 0, unheard: 0 } })
  })

  it('keeps the check when the runs cannot be read, so the queue does not check the batch again, and tells of it', async () => {
    const broke = new Error('database unreachable')
    state.settle.mockRejectedValue(broke)

    const response = await call({ op: 'check', ids: IDS }, await internalToken(KEY))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcomes: IDS.map((id) => ({ id, result: 'unchanged' })), runs: null })
    expect(state.told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'runs', op: 'settle' }, { cause: broke }]])
  })

  it('refuses a malformed body or a batch over fifty', async () => {
    const token = await internalToken(KEY)
    const tooMany = Array.from({ length: 51 }, () => IDS[0])

    for (const body of ['{', { op: 'drop' }, { op: 'check', ids: [] }, { op: 'check', ids: ['x'] }, { op: 'check', ids: tooMany }]) {
      expect((await call(body, token)).status).toBe(400)
    }
    expect(state.check).not.toHaveBeenCalled()
  })

  it('answers 503 when the database cannot be read, so the queue retries, and tells what broke by its lane', async () => {
    const broke = new Error('database unreachable')
    state.check.mockRejectedValue(broke)

    expect((await call({ op: 'check', ids: IDS }, await internalToken(KEY))).status).toBe(503)
    expect(state.settle).not.toHaveBeenCalled()
    expect(state.told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'health', op: 'check' }, { cause: broke }]])
  })
})
