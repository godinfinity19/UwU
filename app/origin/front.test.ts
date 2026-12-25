import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import { openEnvelope } from '../src/lib/origin/envelope'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'

import { createFront } from './front'
import { KEY, listen, noteFor, readAll, stopAll } from './stand-in'

const PATIENCE_MS = 60
const HEARTBEAT_MS = 15

type App = (req: IncomingMessage, res: ServerResponse) => void

/** A front before an app of a few lines; `seen` is every request that reached the app. */
async function serve(app: App) {
  const seen: IncomingMessage[] = []
  const told: string[] = []
  const appPort = await listen(http.createServer((req, res) => (seen.push(req), app(req, res))))
  const front = createFront({
    key: await KEY,
    appPort,
    tell: (line) => told.push(line),
    patienceMs: PATIENCE_MS,
    heartbeatMs: HEARTBEAT_MS,
  })
  const url = `http://127.0.0.1:${await listen(front)}`
  return { url, seen, told }
}

/** `unwraps` is said only where an answer is late on purpose: a busy machine makes any answer late. */
type Asked = RequestInit & { readonly unwraps?: boolean; readonly now?: number }

/** A request as the Worker sends it: signed for its method and target. */
async function ask(
  url: string,
  target: string,
  { unwraps = false, now, ...init }: Asked = {},
): Promise<Response> {
  const note = await noteFor(target, { method: init.method, passage: { unwraps }, now })
  return fetch(`${url}${target}`, {
    redirect: 'manual',
    ...init,
    headers: { ...(init.headers as Record<string, string>), [PASSAGE_HEADER]: note },
  })
}

const markOf = (response: Response): string | null => response.headers.get(ORIGIN_HEADER)
const opened = async (response: Response) =>
  openEnvelope(response.body as ReadableStream<Uint8Array>, { silenceMs: 2_000 })
const until = async (isSo: () => boolean): Promise<void> => {
  while (!isSo()) await new Promise((resolve) => setTimeout(resolve, 5))
}

afterEach(stopAll)

describe('the front’s door', () => {
  it('lets in only what the Worker signed, for that method and address, within a minute', async () => {
    const { url, seen } = await serve((_, res) => res.end('in'))
    const note = await noteFor('/overview')
    const refusals: [string, RequestInit][] = [
      ['missing', {}],
      [
        'altered',
        { headers: { [PASSAGE_HEADER]: note.replace(/.$/, (last) => (last === 'A' ? 'E' : 'A')) } },
      ],
      ['altered', { headers: { [PASSAGE_HEADER]: await noteFor('/settings') } }],
      ['altered', { method: 'POST', body: 'x', headers: { [PASSAGE_HEADER]: note } }],
      [
        'stale',
        { headers: { [PASSAGE_HEADER]: await noteFor('/overview', { now: Date.now() - 61_000 }) } },
      ],
    ]
    for (const [why, init] of refusals) {
      const response = await fetch(`${url}/overview`, init)
      expect([response.status, markOf(response)]).toEqual([403, `${ORIGIN_MARK.refused}:${why}`])
      expect(await response.text()).toBe('Forbidden')
    }
    expect(seen).toHaveLength(0)
    expect(await (await ask(url, '/overview')).text()).toBe('in')
  })

  it('tells of refusals once a kind, without a word of who was refused', async () => {
    const { url, told } = await serve((_, res) => res.end())
    for (let i = 0; i < 3; i++) await fetch(`${url}/private/thing?token=abc`)
    expect(told).toEqual(['a request was refused at the door: missing'])
  })
})

describe('what the app behind the front is asked', () => {
  it('is the same request, with who asked as the passage says it', async () => {
    const { url, seen } = await serve((req, res) => void readAll(req).then((body) => res.end(body)))
    const body = JSON.stringify({ a: 'مرحبا' })
    const response = await ask(url, '/runs?tab=a%7Cb', {
      method: 'POST',
      body,
      headers: { cookie: 'a=1', 'x-forwarded-host': 'evil.example' },
    })
    expect(await response.text()).toBe(body)
    expect(seen[0]?.url).toBe('/runs?tab=a%7Cb')
    expect(seen[0]?.method).toBe('POST')
    expect(seen[0]?.headers).toMatchObject({
      host: 'dashboard.example.com',
      'x-forwarded-host': 'dashboard.example.com',
      'x-forwarded-for': '203.0.113.9',
      'cf-connecting-ip': '203.0.113.9',
      'content-length': String(Buffer.byteLength(body)),
      cookie: 'a=1',
    })
    expect(seen[0]?.headers).not.toHaveProperty(PASSAGE_HEADER)
  })

  it('takes a body of any size as it comes, one without a length too', async () => {
    const { url } = await serve(
      (req, res) =>
        void readAll(req).then((body) =>
          res.end(
            `${req.headers['transfer-encoding']} ${body.length} ${body.every((byte) => byte === 7)}`,
          ),
        ),
    )
    let left = 48
    const body = new ReadableStream<Uint8Array>({
      pull: (c) => (left-- > 0 ? c.enqueue(new Uint8Array(65_536).fill(7)) : c.close()),
    })
    const init: RequestInit & { duplex: 'half' } = { method: 'DELETE', body, duplex: 'half' }
    expect(await (await ask(url, '/upload', init)).text()).toBe(`chunked ${48 * 65_536} true`)
  })
})

describe('the app’s answer', () => {
  it('goes back as it was given and marked as ours: a redirect, an error, two cookies', async () => {
    const { url } = await serve((_, res) =>
      res
        .writeHead(303, [
          'Location',
          '/login',
          'Set-Cookie',
          'a=1',
          'Set-Cookie',
          'b=2',
          ORIGIN_HEADER,
          'x',
        ])
        .end('moved'),
    )
    const response = await ask(url, '/overview')
    expect([response.status, markOf(response), response.headers.get('location')]).toEqual([
      303,
      ORIGIN_MARK.app,
      '/login',
    ])
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(await response.text()).toBe('moved')
  })

  it('has no body for HEAD and for 304, and keeps what it says of one', async () => {
    const { url } = await serve((req, res) =>
      req.method === 'HEAD'
        ? res.writeHead(200, { 'content-length': '1234' }).end()
        : res.writeHead(304, { etag: '"1"' }).end(),
    )
    const head = await ask(url, '/file', { method: 'HEAD' })
    expect([head.status, head.headers.get('content-length'), await head.text()]).toEqual([
      200,
      '1234',
      '',
    ])
    const unchanged = await ask(url, '/file')
    expect([unchanged.status, unchanged.headers.get('etag'), await unchanged.text()]).toEqual([
      304,
      '"1"',
      '',
    ])
  })

  it('comes even when it was given before the whole body was read', async () => {
    const { url } = await serve((_, res) => res.writeHead(413).end('too much'))
    const response = await ask(url, '/upload', { method: 'POST', body: new Uint8Array(512 * 1024) })
    expect([response.status, await response.text()]).toEqual([413, 'too much'])
  })

  it('is never half of one: cut in the middle, the asker’s read fails', async () => {
    const { url } = await serve((_, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' }).write('half')
      setTimeout(() => res.destroy(), 10)
    })
    const response = await ask(url, '/file')
    expect(response.status).toBe(200)
    await expect(response.text()).rejects.toThrow()
  })

  it('is said to be missing when the app is not up', async () => {
    const gone = await listen(http.createServer())
    await stopAll()
    const url = `http://127.0.0.1:${await listen(createFront({ key: await KEY, appPort: gone, tell: () => {} }))}`
    const response = await ask(url, '/overview', { method: 'POST', body: 'x' })
    expect([response.status, markOf(response)]).toEqual([502, ORIGIN_MARK.appAway])
  })
})

describe('an answer that takes its time', () => {
  it('comes in an envelope that shows a sign of life until it is there, and says what the app said', async () => {
    const { url } = await serve(
      (req, res) =>
        void readAll(req).then(() =>
          setTimeout(
            () =>
              res
                .writeHead(422, [
                  'Set-Cookie',
                  'a=1',
                  'Set-Cookie',
                  'b=2',
                  'Content-Type',
                  'text/plain',
                ])
                .end('late'),
            PATIENCE_MS * 4,
          ),
        ),
    )
    const response = await ask(url, '/slow', { method: 'POST', body: 'x', unwraps: true })
    expect([response.status, markOf(response), response.headers.get('content-type')]).toEqual([
      200,
      ORIGIN_MARK.envelope,
      'text/event-stream',
    ])
    expect(response.headers.get('cache-control')).toContain('no-transform')
    const answer = await opened(response)
    expect(answer.status).toBe(422)
    expect(answer.headers).toEqual(
      expect.arrayContaining([
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
        ['Content-Type', 'text/plain'],
      ]),
    )
    expect(await new Response(answer.body).text()).toBe('late')
  })

  it('keeps showing one while its body is quiet', async () => {
    const { url } = await serve((_, res) => {
      setTimeout(() => res.writeHead(200).write('one '), PATIENCE_MS * 2)
      setTimeout(() => res.end('two'), PATIENCE_MS * 5)
    })
    const response = await ask(url, '/slow', { unwraps: true })
    const answer = await openEnvelope(response.body as ReadableStream<Uint8Array>, {
      silenceMs: HEARTBEAT_MS * 5,
    })
    expect(await new Response(answer.body).text()).toBe('one two')
  })

  it('comes plain to an asker that cannot open one, however long it takes', async () => {
    const { url } = await serve((_, res) => void setTimeout(() => res.end('late'), PATIENCE_MS * 3))
    const response = await ask(url, '/slow')
    expect([markOf(response), await response.text()]).toEqual([ORIGIN_MARK.app, 'late'])
  })

  it('is broken, never whole, when the app dies before it, or in the middle of it', async () => {
    const { url } = await serve((req, res) => {
      if (req.url === '/middle') setTimeout(() => res.writeHead(200).write('half'), PATIENCE_MS * 2)
      setTimeout(() => res.destroy(), PATIENCE_MS * 3)
    })
    await expect(opened(await ask(url, '/before', { unwraps: true }))).rejects.toThrow()
    const answer = await opened(await ask(url, '/middle', { unwraps: true }))
    await expect(new Response(answer.body).text()).rejects.toThrow()
  })
})

describe('an asker who leaves', () => {
  it('takes the app’s request with them, before an answer and in the middle of one', async () => {
    const closed: string[] = []
    const { url, seen } = await serve((req, res) => {
      res.on('close', () => closed.push(`${req.url} ${res.writableFinished}`))
      if (req.url === '/middle') res.writeHead(200).write('first')
    })
    const early = new AbortController()
    const waiting = ask(url, '/before', { signal: early.signal }).catch(() => 'left')
    await until(() => seen.length === 1)
    early.abort()
    expect(await waiting).toBe('left')
    const middle = new AbortController()
    const response = await ask(url, '/middle', { signal: middle.signal })
    expect(response.status).toBe(200)
    middle.abort()
    await until(() => closed.length === 2)
    expect(closed).toEqual(['/before false', '/middle false'])
  })
})

describe('a front on its way out', () => {
  it('answers whoever still asks on a connection it has, and says that connection is over', async () => {
    const appPort = await listen(
      http.createServer((_, res) => void setTimeout(() => res.end('answered'), 50)),
    )
    const front = createFront({ key: await KEY, appPort, tell: () => {} })
    const port = await listen(front)
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    const headers = { [PASSAGE_HEADER]: await noteFor('/') }
    const connectionAfterAsking = async (): Promise<string | undefined> => {
      const answer = await new Promise<IncomingMessage>((resolve) =>
        http.get({ host: '127.0.0.1', port, agent, headers }, resolve),
      )
      expect((await readAll(answer)).toString()).toBe('answered')
      return answer.headers.connection
    }
    const both = [connectionAfterAsking(), connectionAfterAsking()]
    await new Promise((resolve) => setTimeout(resolve, 20))
    front.close()
    expect(await Promise.all(both)).toEqual(['keep-alive', 'close'])
    agent.destroy()
  })
})

describe('a large answer to a slow reader', () => {
  it('waits at the app instead of filling this server’s memory', async () => {
    const total = 64 * 1024 * 1024
    const piece = Buffer.alloc(65_536, 1)
    let given = 0
    const { url } = await serve((_, res) => {
      res.writeHead(200, { 'content-length': String(total) })
      const more = (): void => {
        while (given < total) {
          given += piece.length
          if (!res.write(piece)) return void res.once('drain', more)
        }
        res.end()
      }
      more()
    })
    const response = await ask(url, '/clip.mp4')
    const reader = (response.body as ReadableStream<Uint8Array>).getReader()
    await reader.read()
    await new Promise((resolve) => setTimeout(resolve, 300))
    const ahead = given
    expect(ahead).toBeLessThan(16 * 1024 * 1024)
    let read = 0
    for (let part = await reader.read(); !part.done; part = await reader.read())
      read += part.value.length
    expect(given).toBe(total)
    expect(read).toBeGreaterThan(total - 1024 * 1024)
  })
})
