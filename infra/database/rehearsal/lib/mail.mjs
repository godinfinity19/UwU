// A mail server that keeps what it is handed, on this machine; the sign-in services reach it as `mail-sink`.
import { createServer } from 'node:net'

import { until } from './shell.mjs'

const decodeQuoted = (text) =>
  Buffer.from(text.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8')

/** The addresses a mail links to, in the order it shows them. */
function linksOf(raw) {
  const body = raw.slice(raw.indexOf('\r\n\r\n') + 4)
  const html = /content-transfer-encoding: quoted-printable/i.test(raw) ? decodeQuoted(body) : body
  return [...html.matchAll(/href="([^"]+)"/g)].map(([, link]) => link.replaceAll('&amp;', '&'))
}

export async function startMailSink(port) {
  const kept = []
  const server = createServer((socket) => {
    let buffer = ''
    let inData = false
    const say = (line) => socket.write(`${line}\r\n`)
    say('220 mail-sink')
    socket.on('data', (chunk) => {
      buffer += chunk
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n')
          if (end < 0) return
          kept.push(buffer.slice(0, end))
          buffer = buffer.slice(end + 5)
          inData = false
          say('250 kept')
          continue
        }
        const end = buffer.indexOf('\r\n')
        if (end < 0) return
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (/^DATA/i.test(line)) {
          inData = true
          say('354 go on')
        } else if (/^QUIT/i.test(line)) {
          say('221 bye')
          socket.end()
        } else say('250 mail-sink')
      }
    })
    socket.on('error', () => {})
  })
  await new Promise((done) => server.listen(port, '0.0.0.0', done))
  return {
    /** The first link of the next mail to `email`, which is then forgotten. */
    async linkTo(email) {
      const index = await until(`a mail for ${email}`, () => {
        const found = kept.findIndex((raw) => raw.includes(email))
        return found < 0 ? null : { found }
      })
      const [raw] = kept.splice(index.found, 1)
      return linksOf(raw)[0]
    },
    close: () => server.close(),
  }
}
