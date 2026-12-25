import http, { type RequestListener } from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

import { afterEach, describe, expect, it } from 'vitest'

import { closerOf } from './close-server'

const TAKES_MS = 150

let agent: http.Agent
/** What a test leaves open: a server nobody closed, a reader who reads no more. */
const opened: { destroy(): unknown }[] = []

const takesAWhile: RequestListener = (_, res) => void setTimeout(() => res.end('whole'), TAKES_MS)

/** A server whose answers take a while, and one connection to it that is kept between requests. */
async function serve(answer = takesAWhile) {
  agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  const server = http.createServer(answer)
  opened.push({ destroy: () => server.close(() => {}).closeAllConnections() })
  const close = closerOf(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const ask = (): Promise<string> =>
    new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, agent }, (res) => {
        let said = ''
        res.on('data', (piece: Buffer) => (said += piece.toString()))
        res.on('end', () => resolve(said))
      })
      req.on('error', () => resolve('cut'))
    })
  return { server, close, port, ask }
}

afterEach(() => {
  agent.destroy()
  for (const left of opened.splice(0)) left.destroy()
})

describe('a server that is asked to end', () => {
  it('ends at once when nobody is being answered, whatever connection is still open', async () => {
    const { close, ask } = await serve()
    await ask()
    const from = Date.now()
    expect(await close(5_000)).toBe(true)
    expect(Date.now() - from).toBeLessThan(TAKES_MS)
  })

  it('does not wait for a connection that was opened and never asked anything', async () => {
    const { close, port } = await serve()
    const spare = net.connect(port, '127.0.0.1')
    const isClosed = new Promise((resolve) => spare.once('close', resolve))
    await delay(20)
    const from = Date.now()
    expect(await close(5_000)).toBe(true)
    await isClosed
    expect(Date.now() - from).toBeLessThan(TAKES_MS)
  })

  it('answers whoever it had begun to answer, and takes nobody new', async () => {
    const { server, close, ask } = await serve()
    const running = ask()
    await delay(TAKES_MS / 3)
    const closing = close(5_000)
    expect(server.listening).toBe(false)
    expect(await running).toBe('whole')
    expect(await closing).toBe(true)
  })

  it('waits no longer than it was told, and says that somebody was cut', async () => {
    const { close, ask } = await serve()
    const running = ask()
    await delay(20)
    expect(await close(30)).toBe(false)
    expect(await running).toBe('cut')
  })
})

/** Asks, and reads nothing of the answer before `take`, which reads it to its end and says how much came. */
function slowReader(port: number) {
  const socket = net.connect(port, '127.0.0.1').pause()
  opened.push(socket)
  socket.write('GET / HTTP/1.1\r\nhost: a\r\n\r\n')
  return async function take(): Promise<number> {
    let taken = 0
    for await (const piece of socket) taken += (piece as Buffer).length
    return taken
  }
}

describe.runIf(process.platform === 'linux')('what the system still holds for a reader', () => {
  const LARGE = Buffer.alloc(512 * 1024, 1)

  /** A server that has given the whole of a large answer, and the reader who has not begun to take it. */
  async function answered(connection: string) {
    let onGiven = (): void => {}
    const isGiven = new Promise<void>((resolve) => (onGiven = resolve))
    const { close, port } = await serve((_, res) => {
      res.once('finish', onGiven).writeHead(200, { connection }).end(LARGE)
    })
    const take = slowReader(port)
    await isGiven
    return { close, take }
  }

  it.each(['keep-alive', 'close'])('is taken before the end (%s)', async (connection) => {
    const { close, take } = await answered(connection)
    const closing = close(5_000)
    expect(await Promise.race([closing, delay(200, 'not over')])).toBe('not over')
    expect(await take()).toBeGreaterThan(LARGE.length)
    expect(await closing).toBe(true)
  })

  it('is waited for by the server it comes from alone', async () => {
    await answered('keep-alive')
    const { close } = await serve()
    const from = Date.now()
    expect(await close(1_000)).toBe(true)
    expect(Date.now() - from).toBeLessThan(TAKES_MS)
  })

  it('is waited for no longer than it was told, and counts as cut', async () => {
    const { close } = await answered('keep-alive')
    const from = Date.now()
    expect(await close(100)).toBe(false)
    expect(Date.now() - from).toBeLessThan(400)
  })
})
