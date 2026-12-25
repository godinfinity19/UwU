import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { noteKey, NOTE_TOLERANCE_MS, writeNote, type NotePurpose } from '@/lib/origin/note'

import { EDGE_BOUND, EDGE_NOTE_HEADER, EDGE_STATUS_HEADER, digestOf } from './names'

/** The Worker's half of the door, knocked on by anyone: it opens for our own server alone, one exact ask at a time. */

const state = vi.hoisted(() => ({ limit: undefined as unknown }))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: () => undefined }))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { AUTH_RATE_LIMITER: { limit: state.limit } } }),
}))

const { answerEdgeAsk } = await import('./door')

const SECRET = Buffer.alloc(32, 7)
const ASK = JSON.stringify({ operation: 'limit', limiter: 'AUTH_RATE_LIMITER', key: 'login:a' })
const limit = vi.fn(async () => ({ success: true }))

type Knock = {
  readonly body?: string
  /** What the note says was sent, when that is not what is sent. */
  readonly noted?: string
  readonly purpose?: NotePurpose
  readonly at?: number
  readonly note?: string | null
}

async function knock({
  body = ASK,
  noted = body,
  purpose = 'edge',
  at = Date.now(),
  note,
}: Knock = {}): Promise<Request> {
  const claims = await digestOf(new TextEncoder().encode(noted))
  const key = await noteKey(new Uint8Array(SECRET), purpose)
  const written =
    note === undefined ? await writeNote(key, { claims, bound: EDGE_BOUND, now: at }) : note
  const headers = new Headers({ 'content-type': 'application/json' })
  if (written !== null) headers.set(EDGE_NOTE_HEADER, written)
  return new Request('https://site.example/api/edge', { method: 'POST', headers, body })
}

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', SECRET.toString('base64'))
  vi.stubEnv('UWU_SERVED_BY', '')
  limit.mockClear()
  state.limit = limit
})
afterEach(() => vi.unstubAllEnvs())

describe('the door on the Worker', () => {
  it('carries out an ask our server signed, and marks the answer as an operation’s', async () => {
    const answer = await answerEdgeAsk(await knock())
    expect([answer.status, answer.headers.get(EDGE_STATUS_HEADER)]).toEqual([200, '200'])
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(await answer.json()).toEqual({ success: true })
  })

  it.each([
    ['no note', { note: null }],
    ['a note that is none', { note: 'v1.a.b.c' }],
    ['a note of the other door', { purpose: 'forward' }],
  ] as const)(
    'says nothing to a caller with %s, and does not read what it sent',
    async (_, asking) => {
      const request = await knock(asking)
      const answer = await answerEdgeAsk(request)
      expect([answer.status, await answer.text()]).toEqual([404, ''])
      expect(request.bodyUsed).toBe(false)
      expect(limit).not.toHaveBeenCalled()
    },
  )

  it('tells our own server that a note is stale, since its clock may be the reason', async () => {
    const answer = await answerEdgeAsk(await knock({ at: Date.now() - NOTE_TOLERANCE_MS - 1_000 }))
    expect([answer.status, answer.headers.get(EDGE_STATUS_HEADER)]).toEqual([403, null])
    expect(await answer.text()).toContain('stale')
    expect(limit).not.toHaveBeenCalled()
  })

  it('refuses a body that is not the one the note was written for', async () => {
    const answer = await answerEdgeAsk(await knock({ noted: ASK.replace('login:a', 'login:b') }))
    expect(answer.status).toBe(400)
    expect(limit).not.toHaveBeenCalled()
  })

  it.each([
    ['another operation', { operation: 'erase', org: 'x' }],
    [
      'a member no operation has',
      { operation: 'limit', limiter: 'AUTH_RATE_LIMITER', key: 'a', more: 1 },
    ],
    [
      'a binding that is no limiter',
      { operation: 'limit', limiter: 'TOKEN_ENCRYPTION_KEY', key: 'a' },
    ],
  ])('refuses %s', async (_, ask) => {
    const answer = await answerEdgeAsk(await knock({ body: JSON.stringify(ask) }))
    expect(answer.status).toBe(400)
    expect(limit).not.toHaveBeenCalled()
  })

  it('refuses a body larger than its largest ask', async () => {
    const answer = await answerEdgeAsk(await knock({ body: 'x'.repeat(6 * 1024 * 1024) }))
    expect(answer.status).toBe(413)
  })

  it('says what broke, and that the binding is missing when it is', async () => {
    limit.mockRejectedValueOnce(new Error('the counters are away'))
    const broke = await answerEdgeAsk(await knock())
    expect([broke.status, broke.headers.get(EDGE_STATUS_HEADER)]).toEqual([502, null])
    expect(await broke.text()).toContain('the counters are away')
    state.limit = undefined
    const missing = await answerEdgeAsk(await knock())
    expect([missing.status, await missing.text()]).toEqual([
      503,
      expect.stringContaining('missing'),
    ])
  })

  it('is shut on our own server, which would only ask itself', async () => {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    expect((await answerEdgeAsk(await knock())).status).toBe(404)
  })
})
