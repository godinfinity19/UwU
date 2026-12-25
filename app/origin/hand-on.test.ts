import http from 'node:http'
import net, { type AddressInfo } from 'node:net'

import { afterEach, describe, expect, it } from 'vitest'

import { handOn } from './hand-on'
import type { Reply } from './reply'
import { listen, PASSAGE, stopAll } from './stand-in'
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
})
