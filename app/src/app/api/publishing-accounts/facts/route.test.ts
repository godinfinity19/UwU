import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/** Where a publish window reads its accounts (ADR-155, ADR-169): the ids its address names, answered as JSON no cache keeps. */

const doors = vi.hoisted(() => ({ readWindowFacts: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/publish-actions', () => doors)

const { GET } = await import('./route')

const ask = (query: string, site = 'same-origin'): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/publishing-accounts/facts${query}`, { headers: { 'sec-fetch-site': site } }))

describe('a window’s accounts over HTTP', () => {
  beforeEach(() => doors.readWindowFacts.mockReset())

  it('asks for every account the address names, in order, and answers what was read', async () => {
    const facts = ok({ a1: fail('pub.err.expired') })
    doors.readWindowFacts.mockResolvedValue(facts)
    const res = await ask('?account=a1&account=a2')
    expect(doors.readWindowFacts).toHaveBeenCalledWith(['a1', 'a2'])
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(facts)
  })

  it('hands an address that names none on as it is, for the read to refuse', async () => {
    doors.readWindowFacts.mockResolvedValue(fail('err.invalid'))
    expect(await (await ask('')).json()).toEqual(fail('err.invalid'))
    expect(doors.readWindowFacts).toHaveBeenCalledWith([])
  })

  it('asks no platform for a page of another origin', async () => {
    expect((await ask('?account=a1', 'same-site')).status).toBe(403)
    expect(doors.readWindowFacts).not.toHaveBeenCalled()
  })
})
