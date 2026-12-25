/**
 * The front door of the app on our own server, and the only listener anything outside its container can
 * reach. It lets in what the Worker signed for that method and address within the last minute
 * (`src/lib/origin/passage.ts`), and answers 403 to everything else without waking the app. Pages and large
 * bodies come in a few at a time (`crowd.ts`); everything else at once.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import { quietWindow } from '../src/lib/observability/quiet'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'
import { readPassage, type Passage, type PassageReading } from '../src/lib/origin/passage'

import { kindOf, sharesOf, type Kind } from './crowd'
import { handOn, type HandOnOptions } from './hand-on'
import { HEADERS_MAX, REQUEST_MAX_MS } from './limits'
import { openPlaces, type Place, type Places } from './places'

/** Well inside the 125 seconds Cloudflare waits for an answer to begin. */
const PATIENCE_MS = 60_000
/** The Worker gives an envelope up after 45 seconds of silence (`src/lib/origin/forward.ts`). */
const HEARTBEAT_MS = 5_000
/** Past the 90 seconds the tunnel keeps a quiet connection for, so it is never this side that closes one in use. */
const KEEP_ALIVE_MS = 120_000
/** Nobody waits longer than this for a place: past it the calm page says more than a blank one. */
const WAIT_MS = 20_000
/** What still has its place after this gives it on: a slow database or reader holds it up, or it publishes. */
const KEEP_MS = 15_000
/** A body that has a place comes whole within this, or slow senders would keep everybody's: 8 MiB at 0.37 Mbit/s. */
const BODY_MS = 180_000

type Tell = (line: string) => void

export interface FrontOptions {
  /** Opens passages: `noteKey(secret, 'forward')`. */
  readonly key: CryptoKey
  readonly appPort: number
  readonly tell: Tell
  readonly patienceMs?: number
  readonly heartbeatMs?: number
  readonly waitMs?: number
  readonly keepMs?: number
  readonly bodyMs?: number
}

type Refusal = Extract<PassageReading, { readonly ok: false }>['why']

function refuse(res: ServerResponse, why: Refusal): void {
  // closed after it: a body nobody asked for is not read to its end
  res
    .writeHead(403, { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:${why}`, connection: 'close' })
    .end('Forbidden')
}

/** Said to the Worker, which gives a person the calm page and a program its JSON (`src/lib/origin/away.ts`). */
function turnAway(res: ServerResponse): void {
  res.writeHead(503, { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:busy` }).end('Busy')
}

/** Reads the passage of a request as it stands on the wire; a header sent twice is not ours. */
function passageOf(req: IncomingMessage, key: CryptoKey): Promise<PassageReading> {
  const note = req.headers[PASSAGE_HEADER]
  const asked = { method: req.method ?? '', target: req.url ?? '', now: Date.now() }
  return readPassage(key, typeof note === 'string' ? note : null, asked)
}

/** One request that came through the site's own front door, and where it is answered. */
interface Admitted {
  readonly req: IncomingMessage
  readonly res: ServerResponse
  readonly passage: Passage
}

interface Crowd {
  readonly places: Places
  readonly keepMs: number
  readonly bodyMs: number
  readonly tell: Tell
}

/** A write weighs by its body: its time begins once that has come whole, which may not take for ever. */
function timeWrite(place: Place, { req, res }: Admitted, { keepMs, bodyMs, tell }: Crowd): void {
  const late = setTimeout(() => {
    tell('a write was ended: its body took too long to come')
    res.destroy()
  }, bodyMs)
  res.once('close', () => clearTimeout(late))
  req.once('end', () => {
    clearTimeout(late)
    place.keepFor(keepMs)
  })
}

/** Waits for a place, given back once the answer is over. False when it was turned away, or its asker left. */
async function hasPlace(crowd: Crowd, kind: Kind, asked: Admitted): Promise<boolean> {
  const { req, res, passage } = asked
  // gone while the passage was read: nothing would ever give their place back
  if (res.destroyed) return false
  const place = crowd.places.ask(sharesOf(kind, req.headers, passage))
  res.once('close', place.leave)
  const isTheirs = await place.comes
  if (res.destroyed) return false
  if (!isTheirs) {
    crowd.tell(`a ${kind} was turned away: too many were asked for at once`)
    turnAway(res)
  } else if (kind === 'write') timeWrite(place, asked, crowd)
  else place.keepFor(crowd.keepMs)
  return isTheirs
}

export function createFront(options: FrontOptions): http.Server {
  const { key, appPort, patienceMs = PATIENCE_MS, heartbeatMs = HEARTBEAT_MS } = options
  const isNews = quietWindow()
  const tell: Tell = (line) => {
    if (isNews(line, Date.now()).tell) options.tell(line)
  }
  const onward: HandOnOptions = { appPort, patienceMs, heartbeatMs, tell }
  const { waitMs = WAIT_MS, keepMs = KEEP_MS, bodyMs = BODY_MS } = options
  const crowd: Crowd = { places: openPlaces({ waitMs }), keepMs, bodyMs, tell }

  async function admit(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reading = await passageOf(req, key)
    if (!reading.ok) {
      tell(`a request was refused at the door: ${reading.why}`)
      return refuse(res, reading.why)
    }
    const { passage } = reading
    const kind = kindOf(req)
    if (kind && !(await hasPlace(crowd, kind, { req, res, passage }))) return
    handOn(req, res, passage, onward)
  }

  const limits = {
    maxHeaderSize: HEADERS_MAX,
    keepAliveTimeout: KEEP_ALIVE_MS,
    requestTimeout: REQUEST_MAX_MS,
  }
  const server = http.createServer(limits, (req, res) => {
    // on its way out it answers what still comes on the connections it has, and asks for no more of it
    if (!server.listening) res.setHeader('connection', 'close')
    admit(req, res).catch((error: unknown) => {
      tell(`a request could not be judged: ${error instanceof Error ? error.name : 'unknown'}`)
      res.destroy()
    })
  })
  return server
}
