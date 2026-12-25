import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { INSIDE_ADDRESS_CODE } from '@/lib/net/private-address'

import { MAX_BODY_BYTES, requestEngine } from './http'

/**
 * The one request function every adapter uses, at the edge it guards: an
 * engine is an address a customer typed, so how much of its answer we hold is
 * decided here — by what actually arrives, not by what the answer claims.
 */

const req = { url: 'https://engine.example.com/api', headers: { authorization: 'Token t' } }

function respondWith(response: () => Response) {
  vi.stubGlobal('fetch', () => Promise.resolve(response()))
}

/** A body that streams `chunks` pieces of `size` bytes and never says how long it is. */
function streamed(chunks: number, size: number, status = 200): Response {
  let sent = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === chunks) return controller.close()
      sent += 1
      controller.enqueue(new Uint8Array(size).fill(0x20))
    },
  })
  return new Response(body, { status })
}

/** What `fetch` rejects with when our own server's way out refuses to open an inside address. */
const refusedInside = () =>
  new TypeError('fetch failed', { cause: Object.assign(new Error('inside'), { code: INSIDE_ADDRESS_CODE }) })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('requestEngine — a host that leads inside only once it is connected to', () => {
  it.each(['GET', 'POST'] as const)('reads as the address check does, for a %s: nothing was sent', async (method) => {
    const fetched = vi.fn(() => Promise.reject(refusedInside()))
    vi.stubGlobal('fetch', fetched)
    expect(await requestEngine({ ...req, method }, z.unknown())).toEqual({
      ok: false,
      error: { kind: 'refused', reason: 'resolvesPrivate' },
    })
    expect(fetched).toHaveBeenCalledOnce()
  })
})

describe('requestEngine — how much of an answer is read', () => {
  it('reads an ordinary answer and parses it', async () => {
    respondWith(() => new Response(JSON.stringify({ ok: 1 }), { headers: { 'content-type': 'application/json' } }))
    expect(await requestEngine(req, z.object({ ok: z.number() }))).toEqual({ ok: true, value: { ok: 1 } })
  })

  it('refuses an answer that declares more than the limit, without reading it', async () => {
    const cancel = vi.fn()
    respondWith(
      () =>
        new Response(new ReadableStream({ cancel }), {
          headers: { 'content-length': String(MAX_BODY_BYTES + 1) },
        }),
    )
    const res = await requestEngine(req, z.unknown())
    expect(res.ok === false && res.error.kind).toBe('malformed')
    expect(cancel).toHaveBeenCalled()
  })

  it('stops reading an answer that streams past the limit without saying its length', async () => {
    const chunk = 256 * 1024
    respondWith(() => streamed(MAX_BODY_BYTES / chunk + 4, chunk))
    const res = await requestEngine(req, z.unknown())
    expect(res).toEqual({ ok: false, error: { kind: 'malformed', detail: 'The engine answered with more than 4 MB.' } })
  })

  it('reports an answer cut off mid-way as unreachable, not as a success', async () => {
    let pulls = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        if (pulls === 1) controller.enqueue(new TextEncoder().encode('{"partial":'))
        else controller.error(new TypeError('connection reset'))
      },
    })
    respondWith(() => new Response(body))
    expect(await requestEngine(req, z.unknown())).toEqual({
      ok: false,
      error: { kind: 'unreachable', detail: 'The answer was cut off before it ended.' },
    })
  })

  it('keeps an error answer’s status when its body is too large to read', async () => {
    respondWith(() => streamed(MAX_BODY_BYTES / (512 * 1024) + 2, 512 * 1024, 500))
    expect(await requestEngine(req, z.unknown())).toEqual({ ok: false, error: { kind: 'rejected', status: 500, detail: '' } })
  })
})

describe('requestEngine — a request whose connection drops', () => {
  /** An engine whose connection drops on the first request, after it may have acted, and that answers after; returns how many were sent. */
  function droppingOnce(): () => number {
    let sent = 0
    vi.stubGlobal('fetch', () => {
      sent += 1
      return sent === 1 ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve(new Response('{}'))
    })
    return () => sent
  }

  /** The request's result once every wait between tries has passed. */
  async function settled<T>(pending: Promise<T>): Promise<T> {
    await vi.runAllTimersAsync()
    return pending
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends a write once: it may have been made before the connection dropped', async () => {
    vi.useFakeTimers()
    const sent = droppingOnce()
    expect(await settled(requestEngine({ ...req, method: 'POST', body: {} }, z.unknown()))).toEqual({
      ok: false,
      error: { kind: 'unreachable', detail: 'fetch failed' },
    })
    expect(sent()).toBe(1)
  })

  it('asks a question again', async () => {
    vi.useFakeTimers()
    const sent = droppingOnce()
    expect(await settled(requestEngine(req, z.unknown()))).toEqual({ ok: true, value: {} })
    expect(sent()).toBe(2)
  })

  it('sends again a write that says the same change twice is made once', async () => {
    vi.useFakeTimers()
    const sent = droppingOnce()
    expect(await settled(requestEngine({ ...req, method: 'POST', body: {}, idempotent: true }, z.unknown()))).toEqual({ ok: true, value: {} })
    expect(sent()).toBe(2)
  })
})
