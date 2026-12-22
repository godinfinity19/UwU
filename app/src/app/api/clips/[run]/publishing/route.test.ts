import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/**
 * Where a run's publishing is read and moved by its page (ADR-169). What the two answers say is tested with the
 * functions that give them (`publish-actions.test.ts`); here: each method asks its own, as JSON no cache keeps, and
 * the one that moves publications answers only a page of its own origin, as a server action would.
 */

const RUN = '77777777-7777-4777-8777-777777777777'
const doors = vi.hoisted(() => ({ readPublishing: vi.fn(), advancePublications: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/publish-actions', () => doors)

const { GET, POST } = await import('./route')

const params = { params: Promise.resolve({ run: RUN }) }
const request = (method: string, site?: string): Request =>
  new Request(`https://dashboard.shop.example.com/api/clips/${RUN}/publishing`, { method, headers: site ? { 'sec-fetch-site': site } : {} })

describe('a run’s publishing over HTTP', () => {
  beforeEach(() => {
    doors.readPublishing.mockReset().mockResolvedValue(ok({ accounts: [], publications: [], drafts: [] }))
    doors.advancePublications.mockReset().mockResolvedValue(ok({ publications: [] }))
  })

  it('reads on GET, and moves nothing', async () => {
    const res = await GET(request('GET', 'same-origin'), params)
    expect(doors.readPublishing).toHaveBeenCalledWith(RUN)
    expect(doors.advancePublications).not.toHaveBeenCalled()
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(ok({ accounts: [], publications: [], drafts: [] }))
  })

  it('moves what the platforms hold on POST, from the dashboard’s own page or a browser that does not say', async () => {
    for (const site of ['same-origin', undefined]) {
      const res = await POST(request('POST', site), params)
      expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
      expect(await res.json()).toEqual(ok({ publications: [] }))
    }
    expect(doors.advancePublications.mock.calls).toEqual([[RUN], [RUN]])
  })

  it('reads nothing for a page of another origin', async () => {
    expect((await GET(request('GET', 'same-site'), params)).status).toBe(403)
    expect(doors.readPublishing).not.toHaveBeenCalled()
  })

  it('moves nothing for a page of another origin, an engine on a name beside ours included', async () => {
    for (const site of ['same-site', 'cross-site', 'none']) {
      const res = await POST(request('POST', site), params)
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual(fail('err.forbidden'))
    }
    expect(doors.advancePublications).not.toHaveBeenCalled()
  })
})
