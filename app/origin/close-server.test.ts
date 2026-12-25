import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

import { afterEach, describe, expect, it } from 'vitest'

import { closerOf } from './close-server'

const TAKES_MS = 150

let agent: http.Agent

/** A server whose answers take a while, and one connection to it that is kept between requests. */
async function serve() {
  agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  const server = http.createServer((_, res) => void setTimeout(() => res.end('whole'), TAKES_MS))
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

afterEach(() => agent.destroy())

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
