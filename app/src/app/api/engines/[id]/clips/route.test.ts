import { describe, expect, it, vi } from 'vitest'

import { ok } from '@/lib/action-result'

/** Where a page asks whether clips can be made on a connection (ADR-169): the connection its address names, answered as JSON no cache keeps. */

const doors = vi.hoisted(() => ({ checkClipsReady: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/clips-actions', () => doors)

const { GET } = await import('./route')

describe('whether clips can be made on a connection, over HTTP', () => {
  it('asks about the connection in the address, and answers what its engine said', async () => {
    doors.checkClipsReady.mockResolvedValue(ok({ ready: true }))
    const res = await GET(new Request('https://dashboard.shop.example.com/api/engines/c1/clips'), { params: Promise.resolve({ id: 'c1' }) })
    expect(doors.checkClipsReady).toHaveBeenCalledWith('c1')
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(ok({ ready: true }))
  })

  it('calls no engine for a page of another origin', async () => {
    doors.checkClipsReady.mockClear()
    const asked = new Request('https://dashboard.shop.example.com/api/engines/c1/clips', { headers: { 'sec-fetch-site': 'same-site' } })
    expect((await GET(asked, { params: Promise.resolve({ id: 'c1' }) })).status).toBe(403)
    expect(doors.checkClipsReady).not.toHaveBeenCalled()
  })
})
