import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { servedBy } from '@/lib/served-by'

/**
 * What only Cloudflare holds, used from our own server: the app's own functions are called as its pages
 * and actions call them, and what they send goes straight into the Worker's half of the door.
 */

type Binding = Record<string, unknown>
const state = vi.hoisted(() => ({ worker: {} as Binding, told: [] as unknown[][] }))

vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (...args: unknown[]) => state.told.push(args),
}))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (servedBy() === 'ovh') throw new Error('not running on a Worker')
    return { env: state.worker }
  },
}))

const { withinAllowance } = await import('@/lib/guardrails/org-allowance')
const { AUTH_LIMITER, sharedLimiter } = await import('@/lib/guardrails/edge-limiter')
const { _clearRateLimits, withinLimits } = await import('@/lib/guardrails/rate-limit')
const { publishLive } = await import('@/lib/live/publish')
const { listen, LISTENER_MODEL } = await import('@/lib/transcription/workers-ai')
const { answerEdgeAsk } = await import('./door')

const ORG = '11111111-1111-4111-8111-111111111111'
const AT = new Date('2026-12-25T01:00:00.000Z')
const POLICY = { limit: 5, windowMs: 60_000 }
const SOUND = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0])

const asked: string[] = []

/** The request leaves our server and is answered by the door, which runs on the Worker. */
async function throughTheDoor(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  asked.push(String(url))
  vi.stubEnv('UWU_SERVED_BY', '')
  try {
    return await answerEdgeAsk(new Request(url, init))
  } finally {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
  }
}

function rooms(room: Record<string, unknown>): { named: string[]; namespace: object } {
  const named: string[] = []
  const idFromName = (name: string): string => {
    named.push(name)
    return name
  }
  return { named, namespace: { idFromName, get: () => room } }
}

beforeEach(() => {
  vi.stubEnv('UWU_SERVED_BY', 'ovh')
  vi.stubEnv('APP_URL', 'https://site.example')
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  vi.stubGlobal('fetch', throughTheDoor)
  state.worker = {}
  state.told = []
  asked.length = 0
  _clearRateLimits()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('an organisation’s room, from our own server', () => {
  it('hears what changed and when, through the one door on the site’s own address', async () => {
    const publish = vi.fn(async () => 2)
    const room = rooms({ publish })
    state.worker = { LIVE_ROOM: room.namespace }
    await publishLive(ORG, 'runs', AT)
    expect(asked).toEqual(['https://site.example/api/edge'])
    expect(room.named).toEqual([ORG])
    expect(publish).toHaveBeenCalledWith({ topic: 'runs', at: AT.toISOString() })
    expect(state.told).toEqual([])
  })

  it('counts an allowance once for the organisation, and its no is a no', async () => {
    const countAllowance = vi.fn(async () => false)
    state.worker = { LIVE_ROOM: rooms({ countAllowance }).namespace }
    expect(await withinAllowance(ORG, 'painting', POLICY, 3)).toBe(false)
    expect(countAllowance).toHaveBeenCalledWith('painting', POLICY, 3)
  })

  it('never fails the write that told it, whatever became of the telling', async () => {
    const broken = { publish: () => Promise.reject(new Error('a room that broke')) }
    state.worker = { LIVE_ROOM: rooms(broken).namespace }
    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))
    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    const causes = state.told.map((told) => String((told[4] as { cause: Error }).cause.message))
    expect(causes).toEqual([expect.stringContaining('a room that broke'), 'fetch failed'])
  })

  it('is not waited for beyond two seconds', async () => {
    vi.useFakeTimers()
    const silent = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', silent)
    const publishing = publishLive(ORG, 'runs', AT)
    // signing is done off this thread, in a time no fake clock moves
    await vi.waitFor(() => expect(silent).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(publishing).resolves.toBeUndefined()
    expect(state.told).toHaveLength(1)
  })
})

describe('a shared limiter, from our own server', () => {
  it('is asked by its name with the same key, and its no is a no', async () => {
    const limit = vi.fn(async () => ({ success: false }))
    state.worker = { [AUTH_LIMITER]: { limit } }
    expect(await withinLimits('login:a', POLICY, sharedLimiter(AUTH_LIMITER))).toBe(false)
    expect(limit).toHaveBeenCalledWith({ key: 'login:a' })
  })

  it('lets a person through when it cannot be asked, and says that it could not', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))
    expect(await withinLimits('login:b', POLICY, sharedLimiter(AUTH_LIMITER))).toBe(true)
    expect(state.told).toHaveLength(1)
  })
})

describe('hearing, from our own server', () => {
  it('sends the sound to the model the Worker holds and reads its words', async () => {
    const run = vi.fn(async () =>
      Response.json({
        text: 'hello',
        segments: [{ words: [{ word: ' hello', start: 0.5, end: 1 }] }],
      }),
    )
    state.worker = { AI: { run } }
    const heard = await listen(SOUND)
    expect(run).toHaveBeenCalledWith(
      LISTENER_MODEL,
      { audio: Buffer.from(SOUND).toString('base64') },
      { returnRawResponse: true },
    )
    expect(heard).toMatchObject({ ok: true })
  })

  it('keeps a refusal as the model gave it: its status, its words, its id and when to come back', async () => {
    const headers = { 'cf-ai-req-id': 'req-7', 'retry-after': '20' }
    const body = { internalCode: 3040, description: 'full' }
    state.worker = { AI: { run: async () => Response.json(body, { status: 429, headers }) } }
    expect(await listen(SOUND)).toMatchObject({
      ok: false,
      error: {
        kind: 'failed',
        passing: true,
        status: 429,
        code: 3040,
        request: 'req-7',
        retryAfterMs: expect.any(Number),
      },
    })
  })
})

describe('an answer that is not the door’s own', () => {
  it('is no answer: a page of protection on the way counts for nothing', async () => {
    const page = '<!DOCTYPE html><title>Just a moment...</title>'
    const headers = { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }
    vi.stubGlobal('fetch', async () => new Response(page, { status: 200, headers }))
    expect(await withinLimits('login:c', POLICY, sharedLimiter(AUTH_LIMITER))).toBe(true)
    const { cause } = state.told[0]?.[4] as { cause: Error }
    expect(cause.message).toContain('challenge')
  })
})
