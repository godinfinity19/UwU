import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/** Where the field asks which video of a connected channel a file is (ADR-211, ADR-169). */

const doors = vi.hoisted(() => ({ findOwnVideo: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/find-actions', () => doors)

const { POST } = await import('./route')

const ask = (body: string, site = 'same-origin'): Promise<Response> =>
  POST(new Request('https://dashboard.shop.example.com/api/channel-videos/find', { method: 'POST', body, headers: { 'sec-fetch-site': site } }))

const FILE = { name: 'episode.mp4', sizeBytes: 734_003_200, durationMs: 1_200_000 }
const CURSOR = { channel: 1, after: null, studio: [], length: false }

describe('the search for a file’s video over HTTP', () => {
  beforeEach(() => doors.findOwnVideo.mockReset().mockResolvedValue(ok({ state: 'more', cursor: CURSOR })))

  it('hands the file’s facts and the cursor on, and answers what the search says, kept by no cache', async () => {
    const res = await ask(JSON.stringify({ file: FILE, cursor: CURSOR }))
    expect(doors.findOwnVideo).toHaveBeenCalledExactlyOnceWith(FILE, CURSOR)
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(ok({ state: 'more', cursor: CURSOR }))
  })

  it('takes the longest name a file may have, in any script', async () => {
    const file = { ...FILE, name: 'ح'.repeat(1024) }
    const studio = Array.from({ length: 2 }, () => ({ videoId: 'v0000000000', accountId: 'a'.repeat(36), title: 'ح'.repeat(300), picture: '/api/channel-videos/row/picture' }))
    await ask(JSON.stringify({ file, cursor: { ...CURSOR, studio } }))
    expect(doors.findOwnVideo).toHaveBeenCalledOnce()
  })

  it('searches nothing for what is not an ask, and nothing for a page of another origin', async () => {
    expect(await (await ask('[]')).json()).toEqual(fail('err.invalid'))
    expect((await ask(JSON.stringify({ file: FILE, cursor: null }), 'same-site')).status).toBe(403)
    expect(doors.findOwnVideo).not.toHaveBeenCalled()
  })
})
