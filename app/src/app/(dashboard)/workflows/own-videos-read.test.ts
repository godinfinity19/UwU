import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

import { CHANNEL_READ_LIMIT_MS } from './channel-read'
import { checkOverHttp, findOverHttp, linkOverHttp, walkOverHttp } from './own-videos-read'

/**
 * The two reads of the workspace's own videos that go on a page at a time (ADR-169). What is promised: each step is a
 * request of its own beside the page's actions, a refusal is handed on, and a step that got no answer throws, since the
 * search and the walk each end in words of their own and tell us once.
 */

const FILE = { name: 'episode.mp4', sizeBytes: 5, durationMs: null }
const CURSOR = { channel: 0, after: null, studio: [], length: false }
const json = (body: unknown): Response => Response.json(body)

describe('a step of the search, and of the walk', () => {
  it('is a request that names what it goes on from', async () => {
    const fetcher = vi.fn<typeof fetch>(async (address) => json(ok(String(address).endsWith('/find') ? { state: 'more', cursor: CURSOR } : { videos: [], cursor: null })))
    expect(await findOverHttp(fetcher)(FILE, CURSOR)).toEqual(ok({ state: 'more', cursor: CURSOR }))
    expect(await walkOverHttp(fetcher)(null)).toEqual(ok({ videos: [], cursor: null }))

    const asked = await Promise.all(fetcher.mock.calls.map(async ([address, init]) => [address, init?.method, JSON.parse(await (init?.body as Blob).text())]))
    expect(asked).toEqual([
      ['/api/channel-videos/find', 'POST', { file: FILE, cursor: CURSOR }],
      ['/api/channel-videos/walk', 'POST', { cursor: null }],
    ])
  })

  it('hands a refusal on', async () => {
    expect(await findOverHttp(async () => json(fail('eng.err.tooMany')))(FILE, CURSOR)).toEqual(fail('eng.err.tooMany'))
    expect(await walkOverHttp(async () => json(fail('err.forbidden')))(null)).toEqual(fail('err.forbidden'))
  })

  it.each([
    ['a gateway’s page', () => new Response('<html>', { status: 502 })],
    ['a state nobody knows', () => json(ok({ state: 'lost' }))],
    ['a search that goes on from nowhere', () => json(ok({ state: 'more' }))],
    ['a value that is not one', () => json(ok(null))],
  ])('takes %s for no answer', async (_what, response) => {
    await expect(findOverHttp(async () => response())(FILE, CURSOR)).rejects.toMatchObject({ name: 'NoAnswerError' })
    await expect(walkOverHttp(async () => response())(null)).rejects.toMatchObject({ name: 'NoAnswerError' })
  })

  describe('a channel nobody answers for', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('is given up on at the limit, its request left to end by itself', async () => {
      const fetcher = vi.fn<typeof fetch>(() => new Promise(() => undefined))
      const step = expect(walkOverHttp(fetcher)(null)).rejects.toThrow()
      await vi.advanceTimersByTimeAsync(CHANNEL_READ_LIMIT_MS)
      await step
      expect(fetcher.mock.calls[0]?.[1]?.signal).toBeUndefined()
    })
  })
})

describe('whose video a link names, and whether a file is a chosen video', () => {
  const VIDEO = { videoId: 'v0000000000', accountId: 'a1', title: 'Episode', picture: null, seconds: 1200 }

  it('are each one request, naming the link or the video and never both', async () => {
    const fetcher = vi.fn<typeof fetch>(async (address) => json(ok(String(address).endsWith('/link') ? { state: 'yours', video: VIDEO } : { title: 'Episode' })))
    expect(await linkOverHttp(fetcher)('https://youtu.be/v0000000000', true)).toEqual(ok({ state: 'yours', video: VIDEO }))
    expect(await checkOverHttp(fetcher)(VIDEO, FILE)).toEqual(ok({ title: 'Episode' }))

    const asked = await Promise.all(fetcher.mock.calls.map(async ([address, init]) => [address, init?.method, JSON.parse(await (init?.body as Blob).text())]))
    expect(asked).toEqual([
      ['/api/channel-videos/link', 'POST', { link: 'https://youtu.be/v0000000000', fromGoogle: true }],
      ['/api/channel-videos/check', 'POST', { video: { videoId: VIDEO.videoId, accountId: VIDEO.accountId }, file: FILE }],
    ])
  })

  it('hand a refusal on', async () => {
    expect(await linkOverHttp(async () => json(ok({ state: 'refused', why: 'not-yours' })))('x', false)).toEqual(ok({ state: 'refused', why: 'not-yours' }))
    expect(await checkOverHttp(async () => json(fail('clips.err.fileMismatch')))(VIDEO, FILE)).toEqual(fail('clips.err.fileMismatch'))
  })

  it.each([
    ['a gateway’s page', () => new Response('<html>', { status: 502 })],
    ['a state nobody knows', () => json(ok({ state: 'lost' }))],
    ['a video that is not there', () => json(ok({ state: 'yours' }))],
    ['a value that is not one', () => json(ok(null))],
  ])('take %s for no answer', async (_what, response) => {
    await expect(linkOverHttp(async () => response())('x', false)).rejects.toMatchObject({ name: 'NoAnswerError' })
    await expect(checkOverHttp(async () => response())(VIDEO, FILE)).rejects.toMatchObject({ name: 'NoAnswerError' })
  })
})
