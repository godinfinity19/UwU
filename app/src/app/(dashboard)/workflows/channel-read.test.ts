import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

import { CHANNEL_READ_LIMIT_MS, readChannelOverHttp } from './channel-read'

/**
 * A page reading a channel's videos over HTTP (ADR-139, ADR-169). What is promised: the ask names the channel and the
 * place in its list, and leaves out what the page did not choose; a read that gets no answer ends in words and is told;
 * and one that is given up on is never cut, since the server may be keeping what YouTube has just said.
 */

const PAGE = ok({ channels: [], accountId: 'a1', videos: [], cursor: null, more: false, watchedSince: null })
const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

describe('reading a channel’s videos over HTTP', () => {
  it('names the channel and the place it goes on from, and neither when the page chose neither', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(PAGE))
    const tell = vi.fn()
    expect(await readChannelOverHttp(fetcher, { accountId: 'a1', after: '2026-12-01T10:00:00.000Z|dQw4w9WgXcQ' }, tell)).toEqual(PAGE)
    await readChannelOverHttp(fetcher, { accountId: null, after: null }, tell)
    const asked = fetcher.mock.calls.map(([address]) => new URL(String(address), 'https://x.example.com'))
    expect(asked.map((url) => [url.pathname, ...url.searchParams])).toEqual([
      ['/api/channel-videos', ['account', 'a1'], ['after', '2026-12-01T10:00:00.000Z|dQw4w9WgXcQ']],
      ['/api/channel-videos'],
    ])
    expect(tell).not.toHaveBeenCalled()
  })

  it('hands a refusal on, and ends in words when the request is lost or answers something else', async () => {
    const ask = { accountId: null, after: null }
    const tell = vi.fn()
    expect(await readChannelOverHttp(async () => json(fail('auto.err.noChannel')), ask, tell)).toEqual(fail('auto.err.noChannel'))
    expect(tell).not.toHaveBeenCalled()

    const lost = new TypeError('Failed to fetch')
    expect(await readChannelOverHttp(() => Promise.reject(lost), ask, tell)).toEqual(fail('err.unexpected'))
    expect(await readChannelOverHttp(async () => json(ok({ videos: [] })), ask, tell)).toEqual(fail('err.unexpected'))
    expect(tell.mock.calls).toEqual([[lost], [expect.objectContaining({ name: 'NoAnswerError' })]])
  })

  describe('a channel nobody answers for', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('is given up on at the limit, its request left to end by itself', async () => {
      const fetcher = vi.fn<typeof fetch>(() => new Promise(() => undefined))
      const tell = vi.fn()
      const answer = readChannelOverHttp(fetcher, { accountId: null, after: null }, tell)
      await vi.advanceTimersByTimeAsync(CHANNEL_READ_LIMIT_MS)
      expect(await answer).toEqual(fail('err.unexpected'))
      expect(fetcher.mock.calls[0]?.[1]?.signal).toBeUndefined()
      expect(tell).toHaveBeenCalledTimes(1)
    })
  })
})
