import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/** Where the field asks whether a file is the video the person chose first (ADR-169). */

const doors = vi.hoisted(() => ({ checkOwnFile: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/find-actions', () => doors)

const { POST } = await import('./route')

const ask = (body: string, site = 'same-origin'): Promise<Response> =>
  POST(new Request('https://dashboard.shop.example.com/api/channel-videos/check', { method: 'POST', body, headers: { 'sec-fetch-site': site } }))

const VIDEO = { videoId: 'dQw4w9WgXcQ', accountId: '33333333-3333-4333-8333-333333333333' }
const FILE = { name: 'episode.mp4', sizeBytes: 734_003_200, durationMs: 1_200_000 }

describe('a file held to a chosen video, over HTTP', () => {
  beforeEach(() => doors.checkOwnFile.mockReset().mockResolvedValue(ok({ title: 'Episode' })))

  it('hands the video and the file’s facts on, and answers what is said of them, kept by no cache', async () => {
    const res = await ask(JSON.stringify({ video: VIDEO, file: FILE }))
    expect(doors.checkOwnFile).toHaveBeenCalledExactlyOnceWith(VIDEO, FILE)
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(ok({ title: 'Episode' }))
  })

  it('takes the longest name a file may have, in any script', async () => {
    await ask(JSON.stringify({ video: VIDEO, file: { ...FILE, name: 'ح'.repeat(1024) } }))
    expect(doors.checkOwnFile).toHaveBeenCalledOnce()
  })

  it('asks nothing for what is not an ask, nor for a page of another origin', async () => {
    expect(await (await ask('[]')).json()).toEqual(fail('err.invalid'))
    expect((await ask(JSON.stringify({ video: VIDEO, file: FILE }), 'same-site')).status).toBe(403)
    expect(doors.checkOwnFile).not.toHaveBeenCalled()
  })
})
