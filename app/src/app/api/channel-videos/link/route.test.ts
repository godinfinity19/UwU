import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/** Where the field asks whose video a pasted link names (ADR-169). */

const doors = vi.hoisted(() => ({ readVideoLink: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/find-actions', () => doors)

const { POST } = await import('./route')

const ask = (body: string, site = 'same-origin'): Promise<Response> =>
  POST(new Request('https://dashboard.shop.example.com/api/channel-videos/link', { method: 'POST', body, headers: { 'sec-fetch-site': site } }))

const LINK = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123'
const REFUSED = ok({ state: 'refused', why: 'not-yours' })

describe('whose video a link names, over HTTP', () => {
  beforeEach(() => doors.readVideoLink.mockReset().mockResolvedValue(REFUSED))

  it('hands the link on with what the page offers, and answers what is said of it, kept by no cache', async () => {
    const res = await ask(JSON.stringify({ link: LINK, fromGoogle: true }))
    expect(doors.readVideoLink).toHaveBeenCalledExactlyOnceWith(LINK, true)
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(REFUSED)
  })

  it('asks nothing for what is not an ask, nor for a page of another origin', async () => {
    expect(await (await ask('[]')).json()).toEqual(fail('err.invalid'))
    expect(await (await ask(JSON.stringify({ link: 'a'.repeat(5000) }))).json()).toEqual(fail('err.invalid'))
    expect((await ask(JSON.stringify({ link: LINK }), 'same-site')).status).toBe(403)
    expect(doors.readVideoLink).not.toHaveBeenCalled()
  })
})
