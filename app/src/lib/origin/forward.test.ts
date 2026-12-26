import { describe, expect, it } from 'vitest'

import { ALIVE, END, bodyFrames, headFrame } from './envelope'
import { askOrigin, type OriginAnswer } from './forward'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from './headers'
import { noteKey } from './note'
import { readPassage } from './passage'

const ADDRESS = 'https://origin.example.com'
const NOW = Date.UTC(2026, 11, 25, 9, 0, 0)
const KEY = noteKey(
  Uint8Array.from({ length: 32 }, (_, i) => i),
  'forward',
)

type Sent = { url: string; init: RequestInit; headers: Headers }

/** Our server as the Worker meets it: it keeps what it was sent and answers as told. */
function server(answer: Response | Error | 'never') {
  const sent: Sent[] = []
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, init, headers: new Headers(init.headers) })
    if (answer instanceof Error) throw answer
    if (answer !== 'never') return answer
    return new Promise((_, reject) =>
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
    )
  }
  return { sent, fetch }
}

const marked = (
  body: BodyInit | null,
  init: ResponseInit = {},
  mark: string = ORIGIN_MARK.app,
): Response => {
  const headers = new Headers(init.headers)
  headers.set(ORIGIN_HEADER, mark)
  return new Response(body, { ...init, headers })
}

/** The Host header names the host that was asked; the middleware routes by it, in both homes. */
const fromVisitor = (
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Request =>
  new Request(`https://worker.example${path}`, {
    ...init,
    headers: {
      host: 'dashboard.example.com',
      'cf-connecting-ip': '203.0.113.9',
      'cf-ipcountry': 'EG',
      ...init.headers,
    },
  })

async function ask(
  request: Request,
  answer: Parameters<typeof server>[0],
  target = '/overview?tab=runs',
) {
  const { sent, fetch } = server(answer)
  const reply = await askOrigin(request, target, {
    address: ADDRESS,
    key: await KEY,
    now: NOW,
    fetch,
    headWaitMs: 40,
    silenceMs: 40,
  })
  return { reply, sent: sent[0] as Sent }
}

const cameOf = (reply: OriginAnswer): Response => {
  if (!reply.came) throw new Error(`no answer: ${reply.why}`)
  return reply.response
}

const streamOf = (parts: readonly Uint8Array[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part)
      controller.close()
    },
  })

describe('a request on its way to our server', () => {
  it('is the visitor’s, at our server’s address, with a passage signed for it', async () => {
    const { sent } = await ask(
      fromVisitor('/overview?tab=runs', { headers: { cookie: 'a=1', 'x-uwu-live-user': 'u' } }),
      marked('ok'),
    )
    expect(sent.url).toBe(`${ADDRESS}/overview?tab=runs`)
    expect(sent.init).toMatchObject({ method: 'GET', redirect: 'manual', cache: 'no-store' })
    expect(sent.headers.get('cookie')).toBe('a=1')
    const reading = await readPassage(await KEY, sent.headers.get(PASSAGE_HEADER), {
      method: 'GET',
      target: '/overview?tab=runs',
      now: NOW,
    })
    const passage = {
      host: 'dashboard.example.com',
      scheme: 'https',
      address: '203.0.113.9',
      country: 'EG',
      unwraps: true,
    }
    expect(reading).toEqual({ ok: true, passage })
  })

  it('leaves behind every claim about who asked, and a passage the visitor wrote', async () => {
    const claims = {
      'x-forwarded-for': '10.0.0.1',
      'x-forwarded-host': 'evil.example',
      forwarded: 'for=1',
      [PASSAGE_HEADER]: 'v1.a.b.c',
    }
    const { sent } = await ask(fromVisitor('/overview?tab=runs', { headers: claims }), marked('ok'))
    for (const name of [
      'x-forwarded-for',
      'x-forwarded-host',
      'forwarded',
      'cf-connecting-ip',
      'cf-ipcountry',
      'host',
    ])
      expect(sent.headers.has(name)).toBe(false)
    expect(sent.headers.get(PASSAGE_HEADER)).not.toBe('v1.a.b.c')
  })

  it('asks for the plain bytes, so nothing on the way gathers a page to compress it', async () => {
    const { sent } = await ask(
      fromVisitor('/overview?tab=runs', { headers: { 'accept-encoding': 'gzip, br' } }),
      marked('ok'),
    )
    expect(sent.headers.get('accept-encoding')).toBe('identity')
  })

  it('takes its body along as a stream', async () => {
    const { sent } = await ask(
      fromVisitor('/overview?tab=runs', { method: 'POST', body: 'a=1' }),
      marked('ok'),
    )
    expect(sent.init.method).toBe('POST')
    expect(sent.init.body).toBeInstanceOf(ReadableStream)
    expect(await new Response(sent.init.body).text()).toBe('a=1')
  })

  it('says of HEAD that no envelope can come: its answer has no body to put one in', async () => {
    const { sent } = await ask(fromVisitor('/overview?tab=runs', { method: 'HEAD' }), marked(null))
    const reading = await readPassage(await KEY, sent.headers.get(PASSAGE_HEADER), {
      method: 'HEAD',
      target: '/overview?tab=runs',
      now: NOW,
    })
    expect(reading).toMatchObject({ ok: true, passage: { unwraps: false } })
  })
})

describe('the answer of our server', () => {
  it('is passed back as the app gave it, a redirect and an error too, every cookie apart', async () => {
    for (const status of [200, 206, 302, 404, 500, 503]) {
      const answer = marked('said', {
        status,
        headers: [
          ['set-cookie', 'a=1; Path=/'],
          ['set-cookie', 'b=2; Path=/'],
          ['location', '/x'],
          ['cf-ray', '1'],
          ['server', 'cloudflare'],
        ],
      })
      const response = cameOf((await ask(fromVisitor('/overview?tab=runs'), answer)).reply)
      expect(response.status).toBe(status)
      expect(response.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
      expect(response.headers.get('location')).toBe('/x')
      for (const name of [ORIGIN_HEADER, 'cf-ray', 'server'])
        expect(response.headers.has(name)).toBe(false)
      expect(await response.text()).toBe('said')
    }
  })

  it('has no body where a status has none', async () => {
    for (const status of [204, 304]) {
      const response = cameOf(
        (
          await ask(
            fromVisitor('/overview?tab=runs'),
            marked(null, { status, headers: { etag: '"1"' } }),
          )
        ).reply,
      )
      expect(response.status).toBe(status)
      expect(response.body).toBeNull()
      expect(response.headers.get('etag')).toBe('"1"')
    }
  })

  it('comes out of its envelope, without the length its head named: the asker reads it to its end', async () => {
    const head = headFrame({
      status: 422,
      headers: [
        ['Content-Type', 'text/plain'],
        ['Content-Length', '4'],
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
        [ORIGIN_HEADER, 'app'],
      ],
    })
    const envelope = streamOf([ALIVE, head, ...bodyFrames(new TextEncoder().encode('late')), END])
    const response = cameOf(
      (await ask(fromVisitor('/overview?tab=runs'), marked(envelope, {}, ORIGIN_MARK.envelope)))
        .reply,
    )
    expect(response.status).toBe(422)
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(response.headers.has('content-length')).toBe(false)
    expect(response.headers.has(ORIGIN_HEADER)).toBe(false)
    expect(await response.text()).toBe('late')
  })

  it('may be an enveloped one without a body', async () => {
    const envelope = streamOf([headFrame({ status: 204, headers: [] }), END])
    const response = cameOf(
      (await ask(fromVisitor('/overview?tab=runs'), marked(envelope, {}, ORIGIN_MARK.envelope)))
        .reply,
    )
    expect(response.status).toBe(204)
    expect(response.body).toBeNull()
  })
})

describe('when no answer of our server came', () => {
  it('says so for a connection that failed', async () => {
    const { reply } = await ask(
      fromVisitor('/overview?tab=runs'),
      new TypeError('Network connection lost'),
    )
    expect(reply).toEqual({
      came: false,
      status: 503,
      why: 'our server could not be reached: Network connection lost',
    })
  })

  it('takes no word for our server’s that lacks its mark: a proxy’s error page, a challenge, a stranger’s 200', async () => {
    for (const status of [200, 403, 502, 504, 521, 530]) {
      const { reply } = await ask(
        fromVisitor('/overview?tab=runs'),
        new Response('<html>cloudflare</html>', { status }),
      )
      expect(reply).toEqual({
        came: false,
        status: 503,
        why: `our server did not answer: a ${status} that is not its own`,
      })
    }
  })

  it('says which refusal a signed request met, and when the app behind the front is not up', async () => {
    const refused = await ask(
      fromVisitor('/overview?tab=runs'),
      marked('', { status: 403 }, `${ORIGIN_MARK.refused}:stale`),
    )
    expect(refused.reply).toEqual({
      came: false,
      status: 503,
      why: 'our server refused a request the Worker signed: stale',
      refused: 'stale',
    })
    const down = await ask(
      fromVisitor('/overview?tab=runs'),
      marked('', { status: 502 }, ORIGIN_MARK.appAway),
    )
    expect(down.reply).toEqual({
      came: false,
      status: 503,
      why: 'our server is up and the app on it is not',
    })
  })

  it('waits only so long for the head of an answer to a request without a body', async () => {
    const { reply } = await ask(fromVisitor('/overview?tab=runs'), 'never')
    expect(reply).toEqual({
      came: false,
      status: 503,
      why: 'our server could not be reached: no answer in 0.04 s',
    })
  })

  it('waits no longer than its caller says for the answer to a request with a body, too', async () => {
    const { reply } = await ask(
      fromVisitor('/overview?tab=runs', { method: 'POST', body: 'a=1' }),
      'never',
    )
    expect(reply).toMatchObject({
      came: false,
      why: expect.stringContaining('no answer in 0.04 s'),
    })
  })

  it('is a 502 when an envelope broke before the answer was in it', async () => {
    const broken = marked(streamOf([ALIVE]), {}, ORIGIN_MARK.envelope)
    const { reply } = await ask(fromVisitor('/overview?tab=runs'), broken)
    expect(reply).toEqual({
      came: false,
      status: 502,
      why: 'our server’s answer was cut on its way: the envelope ended before it was whole',
    })
  })
})
