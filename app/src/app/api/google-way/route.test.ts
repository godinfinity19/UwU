import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/**
 * Where the page reads what waits for Google (ADR-215, ADR-169): the route answers what `readGoogleWay` answers, which
 * checks the session and the lock itself (`start-from-channel.test.ts`), as JSON that no cache keeps.
 */

const reader = vi.hoisted(() => ({ readGoogleWay: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/google-actions', () => reader)

const { GET } = await import('./route')
const { readGoogleWayOverHttp } = await import('@/app/(dashboard)/workflows/google-read')

const ask = (site = 'same-origin'): Promise<Response> =>
  GET(new Request('https://dashboard.shop.example.com/api/google-way', { headers: { 'sec-fetch-site': site } }))

describe('the read of what waits for Google', () => {
  beforeEach(() => reader.readGoogleWay.mockReset())

  it.each([ok({ grants: [], waits: [] }), fail('google.why.closed')])('answers what the read says, a refusal like a view, and never from a cache', async (answer) => {
    reader.readGoogleWay.mockResolvedValue(answer)
    const res = await ask()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual(answer)
  })

  it('reads nothing for a page of another origin', async () => {
    expect((await ask('same-site')).status).toBe(403)
    expect(reader.readGoogleWay).not.toHaveBeenCalled()
  })
})

describe('the page’s reader of it', () => {
  const answering = (response: Response): typeof fetch => vi.fn(async () => response)

  it('asks the route and nothing kept, with the signal it was handed, and hands on what the route said', async () => {
    reader.readGoogleWay.mockResolvedValue(ok({ grants: [], waits: [] }))
    const signal = new AbortController().signal
    const fetcher = answering(await ask())
    expect(await readGoogleWayOverHttp(fetcher, signal)).toEqual(ok({ grants: [], waits: [] }))
    expect(fetcher).toHaveBeenCalledWith('/api/google-way', expect.objectContaining({ signal, cache: 'no-store' }))
  })

  it.each([
    ['a gateway’s page', () => new Response('<html>', { status: 502 })],
    ['a page that is not one', () => new Response('<html>')],
    ['another shape', () => Response.json({ ok: true, value: {} })],
  ])('takes %s for no answer', async (_what, response) => {
    await expect(readGoogleWayOverHttp(answering(response()))).rejects.toThrow('no answer')
  })
})
