import http, {
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { Readable } from 'node:stream'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// @ts-expect-error -- a script that plain Node runs, with no types
import { edges, switchSetting } from '../scripts/switch-setting.mjs'
import * as health from '../src/app/api/health/route'
import { answerFromOrigin } from '../src/lib/origin/gate'
import { isDashboardHostName } from '../src/lib/site-paths'

import { LOOPBACK } from './limits'
import { listen, stopAll } from './stand-in'
import { serve } from './stand-in-front'

/**
 * The switch to our server from end to end on this machine: the script's own questions, through the Worker's gate and
 * our server's front, to the app's health answer. Cloudflare alone is a stand-in, and what its tunnel does to a request
 * on the way is what a test changes.
 */

// what else the health answer says has its own tests; here all of it is well
vi.mock('@/lib/database/answers', () => ({
  askDatabases: async () => ({ databaseAnswers: true, ownDatabaseAnswers: true }),
}))
vi.mock('@/lib/health/edge-answers', () => ({ edgeAnswers: async () => true }))
vi.mock('@/lib/health/sealed-opens', () => ({ sealedOpens: async () => true }))

/** The key `stand-in.ts` opens passages with. */
const VAULT_KEY = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => i)).toString('base64')
const WORKERS_BUILD = 'a'.repeat(40)
const OUR_BUILD = 'b'.repeat(40)

type Answer = (request: Request) => Promise<Response>
type Switched = { readonly ok: boolean; readonly lines: readonly string[] }

function requestOf(req: IncomingMessage, host = req.headers.host): Request {
  const headers = { ...(req.headers as Record<string, string>), host: host ?? '' }
  const init: RequestInit & { duplex: 'half' } = { method: req.method, headers, duplex: 'half' }
  if (req.method !== 'GET') init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>
  return new Request(`https://${host}${req.url}`, init)
}

/** What answers a request as a Worker and a route do, for a server of Node's. */
const answering =
  (answer: Answer, host?: string) =>
  async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const given = await answer(requestOf(req, host))
    res.writeHead(given.status, [...given.headers].flat())
    res.end(Buffer.from(await given.arrayBuffer()))
  }

/** As Next answers a method that a route has nothing for. */
const notAllowed = (): Response => new Response(null, { status: 405 })

type Route = Partial<Record<string, Answer>>
const routed =
  (route: Route): Answer =>
  (request) =>
    (route[request.method] ?? (async () => notAllowed()))(request)

const ofTheWorker = routed({
  GET: async () =>
    Response.json({ servedBy: 'worker', databasePhase: 'own', commit: WORKERS_BUILD }),
})

type Carry = (headers: IncomingHttpHeaders) => IncomingHttpHeaders
const asTheyAre: Carry = (headers) => headers
const withoutLength: Carry = ({ 'content-length': _, ...headers }) => headers

/** Cloudflare's tunnel to `front`; `carry` is what it makes of a request's headers. */
const tunnelTo = (front: string, carry: Carry): Promise<number> =>
  listen(
    http.createServer((req, res) => {
      const { method, headers } = req
      const onward = http.request(`${front}${req.url}`, { method, headers: carry(headers) })
      onward.once('response', (answer) => {
        res.writeHead(answer.statusCode as number, answer.headers)
        answer.pipe(res)
      })
      // an answer given before the whole body was read closes the body's way: the answer is what counts
      onward.on('error', () => res.headersSent || res.destroy())
      req.pipe(onward)
    }),
  )

const OF_THIS_BUILD: Route = { GET: health.GET, POST: health.POST }
const OF_ONE_BEFORE: Route = { GET: health.GET }

/** Both of the Worker's hosts, our server behind a tunnel, and the script that is to send the API there. */
async function stage({ carry = asTheyAre, route = OF_THIS_BUILD } = {}) {
  const ours = await serve((req, res) => void answering(routed(route))(req, res))
  const puts: string[][] = []
  const told: string[] = []
  const env: Record<string, string> = {
    API_HOME: 'worker',
    API_ORIGIN_URL: `http://${LOOPBACK}:${await tunnelTo(ours.url, carry)}`,
    TOKEN_ENCRYPTION_KEY: VAULT_KEY,
  }
  const gate = { env, tell: (line: string) => void told.push(line) }
  const worker: Answer = async (request) =>
    (await answerFromOrigin(request, gate)) ?? ofTheWorker(request)
  const ports = {
    site: await listen(http.createServer(answering(worker, 'example.com'))),
    dashboard: await listen(http.createServer(answering(worker, 'dashboard.example.com'))),
  }

  // whatever host is named, what is asked is on this machine
  const reach = fetch
  vi.stubGlobal('fetch', (address: string, init?: RequestInit) => {
    const { hostname, port, pathname, search } = new URL(address)
    const theirs = isDashboardHostName(hostname) ? ports.dashboard : ports.site
    const at = hostname === LOOPBACK ? port : theirs
    return reach(`http://${LOOPBACK}:${at}${pathname}${search}`, init)
  })

  let clock = 0
  const hand = {
    ...edges,
    put: async (setting: string, value: string) => {
      puts.push([setting, value])
      env[setting] = value
      return true
    },
    sleep: async (ms: number) => void (clock += ms),
    now: () => clock,
  }
  const turned = (): Promise<Switched> =>
    switchSetting({ setting: 'API_HOME', value: 'ovh', env: { GITHUB_ACTIONS: 'true' } }, hand)
  return { ours, puts, told, turned }
}

beforeEach(() => {
  vi.stubEnv('UWU_SERVED_BY', 'ovh')
  vi.stubEnv('DATABASE_PHASE', 'own')
  vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', OUR_BUILD)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await stopAll()
})

describe('the switch to our server', () => {
  it('is made once a large body has come there whole, five times from each host', async () => {
    const { ours, puts, turned } = await stage()
    const { ok, lines } = await turned()
    expect([ok, lines[0]]).toEqual([true, 'Both hosts say API_HOME=ovh.'])
    expect(puts).toEqual([['API_HOME', 'ovh']])
    const bodies = ours.seen.filter(({ method }) => method === 'POST')
    const from = (host: string) => bodies.filter(({ headers }) => headers.host === host).length
    expect([from('example.com'), from('dashboard.example.com')]).toEqual([5, 5])
  })

  /** The switch stopped, with `loss` for its reason. */
  const stoppedFor = (loss: string): Switched => ({
    ok: false,
    lines: [
      `Our server is not proven: a body sent to the site host ${loss}.`,
      'The Worker runs aaaaaaaa and our server bbbbbbbb: not the same build.',
      'Nothing was changed.',
    ],
  })

  it('is not made when the way there takes the length of a body off, and says so', async () => {
    const { ours, puts, turned } = await stage({ carry: withoutLength })
    expect(await turned()).toEqual(stoppedFor('reached our server without its length (411)'))
    expect(puts).toEqual([])
    // refused before a byte was taken: the app never heard of it
    expect(ours.told).toContain('a write was refused: it does not say how long it is')
    expect(ours.seen.map(({ method }) => method)).not.toContain('POST')
  })

  it('is not made while our server runs a build from before it was asked for a body', async () => {
    const { puts, turned } = await stage({ route: OF_ONE_BEFORE })
    expect(await turned()).toEqual(
      stoppedFor(
        'was not taken (405): the Worker or our server runs a build from before this question',
      ),
    )
    expect(puts).toEqual([])
  })
})
