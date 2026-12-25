import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/**
 * Where a run is read by its page (ADR-169): the route answers what `readClips` answers (tested with it, in
 * `clips-actions.test.ts`), as JSON that no cache keeps. What is promised here: the run asked for is the run read,
 * a refusal is an answer like a view, and nothing of it is kept between two reads.
 */

const RUN = '77777777-7777-4777-8777-777777777777'

const reader = vi.hoisted(() => ({ readClips: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/clips-read-actions', () => reader)

const { GET } = await import('./route')

const ask = (run: string, site = 'same-origin'): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/clips/${run}`, { headers: { 'sec-fetch-site': site } }), { params: Promise.resolve({ run }) })

describe('the read of a run', () => {
  beforeEach(() => reader.readClips.mockReset())

  it('answers what the run read says, as JSON, for the run asked for, and never from a cache', async () => {
    const view = ok({ status: 'running', progress: null, error: null, clips: [], dropped: [], format: 'clips', madeAsAsked: true, hooks: null })
    reader.readClips.mockResolvedValue(view)
    const res = await ask(RUN)
    expect(reader.readClips).toHaveBeenCalledWith(RUN)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual(view)
  })

  it('answers a refusal the same way: the page reads why the run could not be read', async () => {
    reader.readClips.mockResolvedValue(fail('err.signIn'))
    const res = await ask(RUN)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual(fail('err.signIn'))
  })

  it('reads nothing for a page of another origin', async () => {
    expect((await ask(RUN, 'same-site')).status).toBe(403)
    expect(reader.readClips).not.toHaveBeenCalled()
  })
})
