// Everything a rehearsal needs of the world outside our server, in one container (rehearse.sh), over TLS as the product
// asks of every address it is given:
//   the engine       a customer's n8n, as far as the product asks it, with one clip of 199 MiB
//   the tracker      where the error tracker's envelopes arrive; what came is read back from the engine, at /came
//   the resolver     what the app asks of a name before it goes there (DNS over HTTPS); told each answer at /names
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { isIPv4, isIPv6 } from 'node:net'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'

import { CLIP_BYTES, ENGINE_PORT, TRACKER_PORT, clipPieces } from './scene.mjs'

const RESOLVER_PORT = 443

const readAll = async (stream) => {
  const pieces = []
  for await (const piece of stream) pieces.push(piece)
  return Buffer.concat(pieces)
}

const sayJson = (res, said) => {
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(said))
}

const came = []
/** Each name's addresses, as the resolver is told to give them. */
const names = new Map()

const engineDoors = {
  // a key it takes and no workflow in it: enough to be connected
  '/api/v1/workflows/uwuContentRepost': (_req, res) => res.writeHead(404).end(),
  '/api/v1': (_req, res) => sayJson(res, { data: [], nextCursor: null }),
  // n8n 2.x hands a file out without saying its length (ISSUES BUG-30)
  '/webhook/uwu/content-repost/clip': async (_req, res, body) => {
    const isPicture = JSON.parse(body).name.endsWith('.jpg')
    res.writeHead(200, { 'content-type': isPicture ? 'image/jpeg' : 'video/mp4' })
    if (isPicture) return res.end(Buffer.alloc(40_000, 7))
    Readable.from(clipPieces(CLIP_BYTES)).on('error', () => res.destroy()).pipe(res)
  },
  // an answer that begins late, for the waits of our own (`/late/<seconds>`)
  '/late': async (req, res) => {
    await delay(Number(req.url.split('/')[2]) * 1000)
    res.end('at last')
  },
  // an engine whose every door sends its caller on, to where only our own server could go
  '/moved': (_req, res) => res.writeHead(302, { location: 'http://gateway:8000/led-here' }).end(),
  '/names': (_req, res, body) => {
    for (const [name, addresses] of Object.entries(JSON.parse(body))) names.set(name, addresses)
    sayJson(res, {})
  },
  '/came': (_req, res) => sayJson(res, came),
}

const pair = { cert: readFileSync('/certs/site.pem'), key: readFileSync('/certs/site.key') }
const serve = (port, answer) => createServer(pair, async (req, res) => answer(req, res, await readAll(req))).listen(port)

serve(ENGINE_PORT, (req, res, body) => {
  const { pathname } = new URL(req.url, 'https://engine')
  const door = Object.entries(engineDoors).find(([path]) => pathname === path || pathname.startsWith(`${path}/`))
  if (!door) return res.writeHead(404).end()
  return door[1](req, res, body)
})

serve(TRACKER_PORT, (req, res, body) => {
  came.push({ headers: req.headers, url: req.url, body: body.toString('utf8') })
  sayJson(res, {})
})

const RECORDS = { A: { type: 1, of: isIPv4 }, AAAA: { type: 28, of: isIPv6 } }
serve(RESOLVER_PORT, (req, res) => {
  const asked = new URL(req.url, 'https://resolver').searchParams
  const record = RECORDS[asked.get('type')]
  // an engine kept under a name without a port is asked here too
  if (!record) return res.writeHead(404).end()
  const { type, of } = record
  const addresses = (names.get(asked.get('name')) ?? []).filter(of)
  sayJson(res, { Status: addresses.length ? 0 : 3, Answer: addresses.map((data) => ({ name: asked.get('name'), type, TTL: 1, data })) })
})
