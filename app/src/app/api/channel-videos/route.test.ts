import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ok } from '@/lib/action-result'

/**
 * Where a page reads a channel's videos (ADR-139, ADR-169): the channel and the place in its list its address names,
 * null for what it leaves out, and only for the dashboard's own page, since a read may ask YouTube and keep what it said.
 */

const doors = vi.hoisted(() => ({ readChannelVideos: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/long-to-shorts/automation-actions', () => doors)

const { GET } = await import('./route')

const ask = (query: string, site = 'same-origin'): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/channel-videos${query}`, { headers: { 'sec-fetch-site': site } }))

describe('a channel’s videos over HTTP', () => {
  const page = ok({ channels: [], accountId: null, videos: [], cursor: null, more: false, watchedSince: null })
  beforeEach(() => doors.readChannelVideos.mockReset().mockResolvedValue(page))

  it('asks for the channel and the place its address names, and answers what was read', async () => {
    const res = await ask('?account=a1&after=2026-12-01T10%3A00%3A00.000Z%7CdQw4w9WgXcQ')
    expect(doors.readChannelVideos).toHaveBeenCalledWith({ accountId: 'a1', after: '2026-12-01T10:00:00.000Z|dQw4w9WgXcQ' })
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(page)
  })

  it('asks for the channel shown by default, from its top, when the address names neither', async () => {
    await ask('')
    expect(doors.readChannelVideos).toHaveBeenCalledWith({ accountId: null, after: null })
  })

  it('reads nothing for a page of another origin', async () => {
    expect((await ask('', 'same-site')).status).toBe(403)
    expect(doors.readChannelVideos).not.toHaveBeenCalled()
  })
})
