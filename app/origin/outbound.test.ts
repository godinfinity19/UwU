import { readdirSync, readFileSync } from 'node:fs'
import http, { type RequestListener } from 'node:http'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { namesAt } from './names'
import { outboundDispatcher, openOutbound, WAIT_MAX_MS, type OutboundOptions } from './outbound'
import { listen, stopAll } from './stand-in'
import { nameServer, type Told } from './stand-in-names'

const stops: (() => void)[] = []
afterEach(async () => {
  stops.splice(0).forEach((stop) => stop())
  await stopAll()
})

/** A server on this machine that counts who reached it. */
async function inside(answer: RequestListener = (_, res) => void res.end('inside')) {
  const seen: string[] = []
  const port = await listen(
    http.createServer((req, res) => {
      seen.push(req.headers.host ?? '')
      answer(req, res)
    }),
  )
  return { port, seen }
}

/** A request sent the way the app's are; its answer's words, or the code of what stopped it. */
async function send(
  url: string,
  options: OutboundOptions,
  signal = AbortSignal.timeout(3_000),
): Promise<string> {
  const init = { dispatcher: outboundDispatcher(options), signal }
  try {
    const response = await fetch(url, init as RequestInit)
    return await response.text()
  } catch (error) {
    const { cause, name } = error as Error & { cause?: { code?: string } }
    return cause?.code ?? name
  }
}

/** Names as one server says them, which may say another thing each time. */
async function namesFrom(tell: (name: string, times: number) => Told) {
  const { servers, asked, stop } = await nameServer(tell)
  stops.push(stop)
  return { addressesOf: namesAt({ servers }), asked }
}

describe('an address on the inside of a network', () => {
  it('is never opened, however it is written', async () => {
    const { port, seen } = await inside()
    const hosts = ['127.0.0.1', '[::1]', '[::ffff:127.0.0.1]', '2130706433', 'localhost']
    for (const host of hosts) {
      expect(await send(`http://${host}:${port}/`, { insideHosts: [] }), host).toBe(
        'ERR_INSIDE_ADDRESS',
      )
    }
    expect(seen).toEqual([])
  })

  it('is refused for a name as soon as one of its addresses is one, in either family', async () => {
    for (const addresses of [['93.184.216.34', '10.0.0.5'], ['fd00::5'], ['::ffff:10.0.0.5']]) {
      const { addressesOf } = await namesFrom(() => ({ addresses }))
      const answer = await send('http://rebind.example/', { insideHosts: [], addressesOf })
      expect(answer, addresses.join()).toBe('ERR_INSIDE_ADDRESS')
    }
  })

  it('is not opened for a name that says another thing next time: what was judged is what is opened', async () => {
    const { port, seen } = await inside()
    const first = { addresses: ['198.51.100.1'] }
    const { addressesOf, asked } = await namesFrom((_, times) =>
      times === 1 ? first : { addresses: ['127.0.0.1'] },
    )
    const options = { insideHosts: [], addressesOf }
    const signal = AbortSignal.timeout(300)
    await send(`http://rebind.example:${port}/`, options, signal)
    expect([seen, asked]).toEqual([[], ['rebind.example']])
    expect(await send(`http://rebind.example:${port}/`, options)).toBe('ERR_INSIDE_ADDRESS')
    expect(seen).toEqual([])
  })

  it('is opened for a host the installation names, and for that one alone', async () => {
    const { port } = await inside()
    const options = { insideHosts: ['localhost'] }
    expect(await send(`http://localhost:${port}/`, options)).toBe('inside')
    expect(await send(`http://127.0.0.1:${port}/`, options)).toBe('ERR_INSIDE_ADDRESS')
    expect(await send(`http://127.0.0.1:${port}/`, { insideHosts: ['127.0.0.1'] })).toBe('inside')
  })

  it('says so of a public one by trying it', async () => {
    const { addressesOf } = await namesFrom(() => ({ addresses: ['203.0.113.1'] }))
    const answer = await send('http://public.example/', { insideHosts: [], addressesOf })
    expect(answer).not.toBe('ERR_INSIDE_ADDRESS')
  })
})

describe('names whose server stays silent', () => {
  it('hold up nobody else, however many there are: the database is reached at once', async () => {
    const { port } = await inside()
    const { addressesOf } = await namesFrom((name) =>
      name === 'gateway' ? { addresses: ['127.0.0.1'] } : 'silence',
    )
    const options = { insideHosts: ['gateway'], addressesOf }
    const leaving = new AbortController()
    const silent = Array.from({ length: 40 }, (_, i) =>
      send(`http://engine-${i}.example/`, options, leaving.signal),
    )
    await new Promise((resolve) => setTimeout(resolve, 100))
    const started = performance.now()
    expect(await send(`http://gateway:${port}/`, options)).toBe('inside')
    // one silence costs its own asker 4.5 seconds at the least
    expect(performance.now() - started).toBeLessThan(3_000)
    leaving.abort()
    await Promise.all(silent)
  })
})

describe('how long an answer is waited for', () => {
  const insideHosts = ['127.0.0.1']

  it('is what it is given, for its head and between two pieces of its body', async () => {
    // past the second in which Node's own timer, which ticks twice a second, finds a short limit passed
    const lateMs = 1_600
    const lateHead = await inside((_, res) => void setTimeout(() => res.end('late'), lateMs))
    const lateBody = await inside((_, res) => {
      res.write('one ')
      setTimeout(() => res.end('two'), lateMs)
    })
    const ask = ({ port }: { port: number }, waitMaxMs: number) =>
      send(`http://127.0.0.1:${port}/`, { insideHosts, waitMaxMs })
    const answers = [
      ask(lateHead, 100),
      ask(lateBody, 100),
      ask(lateHead, 9_000),
      ask(lateBody, 9_000),
    ]
    expect(await Promise.all(answers)).toEqual([
      'UND_ERR_HEADERS_TIMEOUT',
      'UND_ERR_BODY_TIMEOUT',
      'late',
      'one two',
    ])
  })

  it('is longer than the longest wait the app sets itself, so the app’s own limit decides', () => {
    const lib = path.resolve(__dirname, '../src/lib')
    const files = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    const sources = files.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    const waits = sources.flatMap((file) =>
      [
        ...readFileSync(path.join(lib, file), 'utf8').matchAll(/_TIMEOUT_MS = (\d+) \* 60_000/g),
      ].map(([, minutes]) => Number(minutes) * 60_000),
    )
    expect(Math.max(...waits)).toBeGreaterThanOrEqual(10 * 60_000)
    expect(Math.max(...waits)).toBeLessThan(WAIT_MAX_MS)
  })
})

describe('the way out', () => {
  it('says why a request failed: the reason’s code, which names no address, or else its words', async () => {
    const { port } = await inside()
    const close = openOutbound({ insideHosts: ['localhost'] })
    try {
      const refused = fetch(`http://127.0.0.1:${port}/`)
      await expect(refused).rejects.toThrow(new TypeError('fetch failed (ERR_INSIDE_ADDRESS)'))
      const cut = new ReadableStream({ pull: () => Promise.reject(new Error('It ended early.')) })
      const init = { method: 'POST', body: cut, duplex: 'half' } as RequestInit
      await expect(fetch(`http://localhost:${port}/`, init)).rejects.toThrow(
        new TypeError('fetch failed (It ended early.)'),
      )
    } finally {
      close()
    }
  })

  it('hands a caller’s own limit on as it is', async () => {
    const { port } = await inside(() => undefined)
    const close = openOutbound({ insideHosts: ['127.0.0.1'] })
    try {
      const asked = fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(20) })
      await expect(asked).rejects.toMatchObject({ name: 'TimeoutError' })
    } finally {
      close()
    }
  })

  it('takes an answer whose headers are longer than Node takes by itself', async () => {
    const { port } = await inside((_, res) =>
      res.setHeader('x-long', 'a'.repeat(40_000)).end('long'),
    )
    expect(await send(`http://127.0.0.1:${port}/`, { insideHosts: ['127.0.0.1'] })).toBe('long')
  })

  it('is every fetch’s once it is opened', async () => {
    const { port } = await inside()
    const close = openOutbound({ insideHosts: [] })
    try {
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({
        cause: { code: 'ERR_INSIDE_ADDRESS' },
      })
    } finally {
      close()
    }
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('inside')
  })
})
