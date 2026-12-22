import { describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

import { askOnce, askOverHttp, NoAnswerError } from './ask-over-http'

/**
 * A page asking its own server over HTTP (ADR-169), where a server action would hold every later action of the page.
 * What is promised: the server's answer comes back as it said it, a refusal included; whatever is not an answer is
 * thrown, never read as one; and no cache stands between the page and what is true now.
 */

type Asked = { readonly url: string; readonly init: RequestInit | undefined }

function server(answer: () => Response): { fetcher: typeof fetch; asked: Asked[] } {
  const asked: Asked[] = []
  const fetcher = ((input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({ url: String(input), init })
    return Promise.resolve(answer())
  }) as typeof fetch
  return { fetcher, asked }
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const isCount = (value: unknown): value is { n: number } => typeof value === 'object' && value !== null && typeof Reflect.get(value, 'n') === 'number'

describe('a page asking its own server over HTTP', () => {
  it('asks the address it was given, uncached, with the method and the signal it was given', async () => {
    const { fetcher, asked } = server(() => json(ok({ n: 1 })))
    const { signal } = new AbortController()
    await askOverHttp(fetcher, '/api/count', { method: 'POST', signal }, isCount)
    expect(asked).toHaveLength(1)
    expect(asked[0]?.url).toBe('/api/count')
    expect(asked[0]?.init).toMatchObject({ method: 'POST', cache: 'no-store', signal })
  })

  it("hands back the server's value, and its refusal with what it says, as the server said them", async () => {
    expect(await askOverHttp(server(() => json(ok({ n: 1 }))).fetcher, '/', {}, isCount)).toEqual(ok({ n: 1 }))
    const refusal = fail('engine.err.rejected', { status: 500 })
    expect(await askOverHttp(server(() => json(refusal)).fetcher, '/', {}, isCount)).toEqual(refusal)
  })

  it('throws on what is not an answer: a gateway’s error, a page, a body cut off, or a value of another shape', async () => {
    const answers: (() => Response)[] = [
      () => new Response('<html>502 Bad gateway</html>', { status: 502 }),
      () => json(ok({ n: 1 }), 500),
      () => new Response('<html>sign in</html>', { status: 200 }),
      () => new Response('{"ok":true,"val', { status: 200 }),
      ...[null, [], 'ok', { ok: true }, { ok: true, value: { n: '1' } }, { ok: false }, { n: 1 }].map((body) => () => json(body)),
    ]
    for (const answer of answers) await expect(askOverHttp(server(answer).fetcher, '/', {}, isCount)).rejects.toBeInstanceOf(NoAnswerError)
  })

  it("lets the network's own failure through", async () => {
    const dropped = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch
    await expect(askOverHttp(dropped, '/', {}, isCount)).rejects.toBeInstanceOf(TypeError)
  })
})

describe('an ask a person waits on', () => {
  it('hands back what was answered, a refusal included, and tells nobody', async () => {
    const tell = vi.fn()
    for (const answer of [ok(1), fail('err.notFound')]) expect(await askOnce(50, async () => answer, tell)).toEqual(answer)
    expect(tell).not.toHaveBeenCalled()
  })

  it('ends in words when no answer came, and tells why', async () => {
    const tell = vi.fn()
    const lost = new TypeError('Failed to fetch')
    expect(await askOnce(50, () => Promise.reject(lost), tell)).toEqual(fail('err.unexpected'))
    expect(tell).toHaveBeenCalledExactlyOnceWith(lost)
  })

  it('gives up on an ask that says nothing in its time, and fires the signal it was handed', async () => {
    const tell = vi.fn()
    let limit: AbortSignal | undefined
    const silent = (signal: AbortSignal): Promise<never> => {
      limit = signal
      return new Promise(() => undefined)
    }
    expect(await askOnce(5, silent, tell)).toEqual(fail('err.unexpected'))
    expect(limit?.aborted).toBe(true)
    expect(tell.mock.calls[0]?.[0]).toMatchObject({ name: 'AbortError' })
  })
})
