import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/** Where the archive way reads the connected channels' videos a page at a time (ADR-218, ADR-169). */

const doors = vi.hoisted(() => ({ walkChannels: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/takeout-actions', () => doors)

const { POST } = await import('./route')

const ask = (body: string, site = 'same-origin'): Promise<Response> =>
  POST(new Request('https://dashboard.shop.example.com/api/channel-videos/walk', { method: 'POST', body, headers: { 'sec-fetch-site': site } }))

const CURSOR = { channel: 1, after: null }

describe('the walk of the connected channels over HTTP', () => {
  beforeEach(() => doors.walkChannels.mockReset().mockResolvedValue(ok({ videos: [], cursor: null })))

  it.each([null, CURSOR])('goes on from the cursor %j, and answers what the walk says, kept by no cache', async (cursor) => {
    const res = await ask(JSON.stringify({ cursor }))
    expect(doors.walkChannels).toHaveBeenCalledExactlyOnceWith(cursor)
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(ok({ videos: [], cursor: null }))
  })

  it('reads nothing for what is not an ask, and nothing for a page of another origin', async () => {
    expect(await (await ask('')).json()).toEqual(fail('err.invalid'))
    expect((await ask(JSON.stringify({ cursor: null }), 'cross-site')).status).toBe(403)
    expect(doors.walkChannels).not.toHaveBeenCalled()
  })
})
