import http from 'node:http'
import net, { type AddressInfo } from 'node:net'

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { handOn, handOnWhole, type Admitted } from './hand-on'
import type { Reply } from './reply'
import { listen, PASSAGE, readAll, stopAll } from './stand-in'
import { pause, until } from './stand-in-front'

/** An app that says this much of an answer to whoever connects, and a while later breaks the connection. */
async function appThatBreaks(says: string) {
  const app = net.createServer((socket) => {
    socket.on('error', () => undefined).resume()
    socket.write(says)
    setTimeout(() => socket.resetAndDestroy(), 30)
  })
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
  return { port: (app.address() as AddressInfo).port, stop: () => app.close() }
}

/** What becomes of a request handed on to it, as its reply hears of it. The answer itself is left unread. */
async function handedOnTo(says: string) {
  const app = await appThatBreaks(says)
  const heard: string[] = []
  const reply: Reply = {
    awaited: () => undefined,
    give: (answer) => {
      answer.on('error', () => undefined)
      heard.push(`answer ${answer.statusCode}`)
    },
    giveUp: () => heard.push('no answer'),
    turnAway: () => heard.push('turned away'),
  }
  const options = { appPort: app.port, tell: (line: string) => heard.push(line) }
  const front = http.createServer((req, res) =>
    handOn({ req, res, passage: PASSAGE, reply }, options),
  )
  fetch(`http://127.0.0.1:${await listen(front)}/`).catch(() => undefined)
  await until(() => heard.length > 0)
  await pause(100)
  app.stop()
  return heard
}

/** An app that answers at once, reads nothing of the body it is sent, and closes its connection. */
const appThatReadsNothing = (): Promise<number> =>
  listen(
    http.createServer((req, res) => {
      const { socket } = req.pause()
      res.end('ok', () => {
        socket.end()
        setTimeout(() => socket.destroy(), 5)
      })
    }),
  )

/** The two ways a body goes over: as it comes, and once it is whole. */
const WAYS = {
  'as it comes': handOn,
  whole: (admitted: Admitted, options: { appPort: number; tell: (line: string) => void }) =>
    void readAll(admitted.req).then((body) => handOnWhole(admitted, body, options)),
}

/** What nobody was there to hear, which ends a process. */
const unheard: Error[] = []
const takeNote = (error: Error): unknown => unheard.push(error)

beforeAll(() => void process.on('uncaughtException', takeNote))
afterAll(() => void process.off('uncaughtException', takeNote))
afterEach(stopAll)

describe('a request handed on to the app', () => {
  it('has its answer once one was given, whatever becomes of its connection after', async () => {
    expect(await handedOnTo('HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok')).toEqual([
      'answer 200',
    ])
  })

  it('has none when the connection breaks before one, which is told by the kind of break', async () => {
    expect(await handedOnTo('')).toEqual(['the app gave no answer: ECONNRESET', 'no answer'])
  })

  it.each(Object.entries(WAYS))(
    'is heard to the end of its connection, though its answer was over first: a body %s',
    async (_, hand) => {
      const appPort = await appThatReadsNothing()
      const told: string[] = []
      const over: number[] = []
      const front = http.createServer((req, res) => {
        const reply: Reply = {
          awaited: () => undefined,
          give: (answer) =>
            void answer.resume().once('end', () => over.push(answer.statusCode ?? 0)),
          giveUp: () => told.push('no answer'),
          turnAway: () => told.push('turned away'),
        }
        hand({ req, res, passage: PASSAGE, reply }, { appPort, tell: (line) => told.push(line) })
      })
      const body = Buffer.alloc(8 * 1024 * 1024)
      const url = `http://127.0.0.1:${await listen(front)}/`
      fetch(url, { method: 'POST', body }).catch(() => undefined)
      await until(() => over.length > 0)
      await pause(100)
      expect([over, told, unheard]).toEqual([[200], [], []])
    },
  )
})
