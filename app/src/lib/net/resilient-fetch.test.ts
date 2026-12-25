import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { INSIDE_ADDRESS_CODE } from './private-address'
import { resilientFetch } from './resilient-fetch'

/**
 * The retrying fetch, at its boundary: a fake `fetch` plays the network and the clock is faked, so each
 * assertion is how many times it tried and how long it kept its caller.
 */

const URL_ASKED = 'https://engine.example.com/api'

let tries: number

function network(answer: (attempt: number, init: RequestInit | undefined) => Response | Promise<Response>): void {
  vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
    tries += 1
    return Promise.resolve().then(() => answer(tries, init))
  })
}

/** The outcome of a call once every timer it waits on has run, and how long the faked clock moved. */
async function settle(call: Promise<Response>): Promise<{ outcome: Response | Error; waitedMs: number }> {
  const started = Date.now()
  const outcome = call.then(
    (response) => response,
    (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
  )
  await vi.runAllTimersAsync()
  return { outcome: await outcome, waitedMs: Date.now() - started }
}

const failedFetch = (): never => {
  throw new TypeError('fetch failed')
}

beforeEach(() => {
  tries = 0
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('resilientFetch', () => {
  it('hands back the first answer, whatever its status: only a failure to get one is tried again', async () => {
    network(() => new Response('no', { status: 503 }))
    const { outcome, waitedMs } = await settle(resilientFetch(URL_ASKED))
    expect(outcome).toBeInstanceOf(Response)
    expect([tries, waitedMs]).toEqual([1, 0])
  })

  it('tries again after a network failure, waiting longer each time, and answers once one try gets through', async () => {
    network((attempt) => (attempt < 3 ? failedFetch() : new Response('ok')))
    const { outcome, waitedMs } = await settle(resilientFetch(URL_ASKED))
    expect(outcome).toBeInstanceOf(Response)
    expect([tries, waitedMs]).toEqual([3, 250 + 500])
  })

  it('gives up after six tries with the last failure, and does not wait after the last one', async () => {
    network(failedFetch)
    const { outcome, waitedMs } = await settle(resilientFetch(URL_ASKED))
    expect(outcome).toMatchObject({ message: 'fetch failed' })
    expect([tries, waitedMs]).toEqual([6, 250 + 500 + 1000 + 2000 + 2000])
  })

  it('stops at once when the caller’s time limit has fired: no further try could be sent, and none is waited for', async () => {
    // what `AbortSignal.timeout` does, on the faked clock (its own timer is not one a test can move)
    const limit = new AbortController()
    setTimeout(() => limit.abort(new DOMException('The operation timed out.', 'TimeoutError')), 10_000)
    // a server that never answers: the try ends only when the caller's limit fires, as a real fetch does
    network(
      (_attempt, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        }),
    )
    const { outcome, waitedMs } = await settle(resilientFetch(URL_ASKED, { signal: limit.signal }))
    expect(outcome).toMatchObject({ name: 'TimeoutError' })
    expect([tries, waitedMs]).toEqual([1, 10_000])
  })

  it('stops at once when the caller left, and on an address that is not one', async () => {
    const leaving = new AbortController()
    network((_attempt, init) => {
      leaving.abort()
      throw init?.signal?.reason
    })
    const left = await settle(resilientFetch(URL_ASKED, { signal: leaving.signal }))
    expect(left.outcome).toMatchObject({ name: 'AbortError' })
    expect([tries, left.waitedMs]).toEqual([1, 0])

    tries = 0
    network(() => {
      throw Object.assign(new TypeError('Invalid URL'), { code: 'ERR_INVALID_URL' })
    })
    const bad = await settle(resilientFetch('not an address'))
    expect(bad.outcome).toMatchObject({ message: 'Invalid URL' })
    expect([tries, bad.waitedMs]).toEqual([1, 0])
  })

  it('stops at once on an address our own server does not open, which no second try changes', async () => {
    const cause = Object.assign(new Error('refused'), { code: INSIDE_ADDRESS_CODE })
    network(() => {
      throw new TypeError('fetch failed', { cause })
    })
    const refused = await settle(resilientFetch(URL_ASKED))
    expect(refused.outcome).toMatchObject({ message: 'fetch failed' })
    expect([tries, refused.waitedMs]).toEqual([1, 0])
  })
})
