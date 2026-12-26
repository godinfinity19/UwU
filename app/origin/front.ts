/**
 * The front door of the app on our own server, and the only listener anything outside its container can
 * reach. It lets in what the Worker signed for that method and address within the last minute
 * (`src/lib/origin/passage.ts`), and answers 403 to everything else without waking the app. Pages and large
 * bodies come in a few at a time (`way-in.ts`); everything else at once.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import { quietWindow } from '../src/lib/observability/quiet'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'
import { readPassage, type PassageReading } from '../src/lib/origin/passage'

import { HEADERS_MAX, REQUEST_MAX_MS } from './limits'
import { openPlaces } from './places'
import { replyTo } from './reply'
import { TIMES, type Times } from './times'
import { openWayIn } from './way-in'

/** Past the 90 seconds the tunnel keeps a quiet connection for, so it is never this side that closes one in use. */
const KEEP_ALIVE_MS = 120_000

/** Who listens for the end of one answer: eleven for a page, of which seven are Node's own pipeline and one the error
 * tracker. Node takes more than ten for a leak, and would say so in the log at every page. */
const LISTENERS_MOST = 16

export interface FrontOptions {
  /** Opens passages: `noteKey(secret, 'forward')`. */
  readonly key: CryptoKey
  readonly appPort: number
  readonly tell: (line: string) => void
  readonly times?: Partial<Times>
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

export function createFront({ key, appPort, ...options }: FrontOptions): http.Server {
  const isNews = quietWindow()
  const tell = (line: string): void => {
    if (isNews(line, Date.now()).tell) options.tell(line)
  }
  const times: Times = { ...TIMES, ...options.times }
  const comeIn = openWayIn({ places: openPlaces(), times, appPort, tell })

  async function admit(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reading = await passageOf(req, key)
    if (!reading.ok) {
      tell(`a request was refused at the door: ${reading.why}`)
      return refuse(res, reading.why)
    }
    // gone while it was read: nothing would ever give a place of theirs back
    if (res.destroyed) return
    const { passage } = reading
    const reply = replyTo(req, res, { ...times, unwraps: passage.unwraps })
    await comeIn({ req, res, passage, reply })
  }

  const limits = {
    maxHeaderSize: HEADERS_MAX,
    keepAliveTimeout: KEEP_ALIVE_MS,
    requestTimeout: REQUEST_MAX_MS,
  }
  const server = http.createServer(limits, (req, res) => {
    res.setMaxListeners(LISTENERS_MOST)
    // on its way out it answers what still comes on the connections it has, and asks for no more of it
    if (!server.listening) res.setHeader('connection', 'close')
    admit(req, res).catch((error: unknown) => {
      tell(`a request could not be judged: ${error instanceof Error ? error.name : 'unknown'}`)
      res.destroy()
    })
  })
  return server
}
