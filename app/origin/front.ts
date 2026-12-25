/**
 * The front door of the app on our own server, and the only listener anything outside its container can
 * reach. It lets in what the Worker signed for that method and address within the last minute
 * (`src/lib/origin/passage.ts`), and answers 403 to everything else without waking the app.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import { quietWindow } from '../src/lib/observability/quiet'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'
import { readPassage, type PassageReading } from '../src/lib/origin/passage'

import { handOn, type HandOnOptions } from './hand-on'
import { HEADERS_MAX, REQUEST_MAX_MS } from './limits'

/** Well inside the 125 seconds Cloudflare waits for an answer to begin. */
const PATIENCE_MS = 60_000
/** The Worker gives an envelope up after 45 seconds of silence (`src/lib/origin/forward.ts`). */
const HEARTBEAT_MS = 5_000
/** Past the 90 seconds the tunnel keeps a quiet connection for, so it is never this side that closes one in use. */
const KEEP_ALIVE_MS = 120_000

export interface FrontOptions {
  /** Opens passages: `noteKey(secret, 'forward')`. */
  readonly key: CryptoKey
  readonly appPort: number
  readonly tell: (line: string) => void
  readonly patienceMs?: number
  readonly heartbeatMs?: number
}

type Refusal = Extract<PassageReading, { readonly ok: false }>['why']

function refuse(res: ServerResponse, why: Refusal): void {
  // closed after it: a body nobody asked for is not read to its end
  res
    .writeHead(403, { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:${why}`, connection: 'close' })
    .end('Forbidden')
}

/** Reads the passage of a request as it stands on the wire; a header sent twice is not ours. */
function passageOf(req: IncomingMessage, key: CryptoKey): Promise<PassageReading> {
  const note = req.headers[PASSAGE_HEADER]
  const asked = { method: req.method ?? '', target: req.url ?? '', now: Date.now() }
  return readPassage(key, typeof note === 'string' ? note : null, asked)
}

export function createFront(options: FrontOptions): http.Server {
  const { key, appPort, patienceMs = PATIENCE_MS, heartbeatMs = HEARTBEAT_MS } = options
  const isNews = quietWindow()
  const tell = (line: string): void => {
    if (isNews(line, Date.now()).tell) options.tell(line)
  }
  const onward: HandOnOptions = { appPort, patienceMs, heartbeatMs, tell }

  async function admit(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reading = await passageOf(req, key)
    if (reading.ok) return handOn(req, res, reading.passage, onward)
    tell(`a request was refused at the door: ${reading.why}`)
    refuse(res, reading.why)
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
