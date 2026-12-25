/**
 * The app itself: Next's own server, started from a release's folder inside this process the way the
 * folder's generated `server.js` starts it. It differs in what a second home of the app needs:
 *
 *  - it listens on this machine's own address alone, since `front.ts` is the door;
 *  - it believes the Host it is given, which the front wrote from the signed passage, so a route and the
 *    middleware see the address the visitor asked, as they do on the Worker;
 *  - it leaves compressing to Cloudflare, and writes nothing into its folder, which is read-only;
 *  - its work is counted, so an end waits for what still runs after its asker has left (`serve`).
 *
 * `getRequestHandlers` is Next's own and no promise of its: `next-app.test.ts` holds the file it is in.
 */
import { readFileSync } from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { closerOf } from './close-server'
import { HEADERS_MAX, LOOPBACK, REQUEST_MAX_MS } from './limits'

type NextStart = typeof import('next/dist/server/lib/start-server')

/**
 * What Next is told of its own port. With one it writes `https://localhost:<port>` as every request's
 * address, whatever its Host said, and the middleware's redirects would send a visitor there.
 */
const NO_ADDRESS = 0

export interface NextAppOptions {
  /** The release's folder: `server.js` of the standalone build is at its root. */
  readonly releaseDir: string
  readonly port: number
  readonly tell: (line: string) => void
}

export interface RunningApp {
  /** Ends it once what it works on is done, at most `withinMs` later. Says whether all of it was done. */
  close(withinMs: number): Promise<boolean>
}

/** What the build settled about the app, but for the four things that differ here. */
function configOf(releaseDir: string): object {
  const file = path.join(releaseDir, '.next/required-server-files.json')
  const { config } = JSON.parse(readFileSync(file, 'utf8')) as { config: { experimental?: object } }
  return {
    ...config,
    compress: false,
    skipMiddlewareUrlNormalize: true,
    experimental: { ...config.experimental, trustHostHeader: true, isrFlushToDisk: false },
  }
}

/** Next reads these from the environment, some of them while it is being loaded. */
function prepare({ releaseDir, port }: NextAppOptions): void {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    PORT: String(port),
    __NEXT_PRIVATE_ORIGIN: `http://${LOOPBACK}:${port}`,
    __NEXT_PRIVATE_STANDALONE_CONFIG: JSON.stringify(configOf(releaseDir)),
  })
  process.chdir(releaseDir)
}

/** Waits until nothing runs, what began meanwhile included, or until the time is up. */
async function finished(running: ReadonlySet<Promise<void>>, withinMs: number): Promise<boolean> {
  const timeIsUp = delay(withinMs, true, { ref: false })
  while (running.size > 0) {
    if (await Promise.race([timeIsUp, ...running])) return false
  }
  return true
}

type Handle = (req: IncomingMessage, res: ServerResponse) => Promise<void>

/** A request the app sends itself carries fetch's own Host; the one the visitor asked is beside it. */
function restoreHost(req: IncomingMessage): void {
  const asked = req.headers['x-forwarded-host']
  if (typeof asked === 'string') req.headers.host = asked
}

/**
 * Settles when an answer that had begun loses its asker, since its handler may never settle: Next waits
 * for ever to write one more piece to whoever left while it waited (`pipe-readable.js` of 15.5.29). An
 * asker who left before the answer began is another matter: what they asked for is still being done.
 */
function leftMidway(res: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    res.once('close', () => {
      if (res.headersSent && !res.writableFinished) resolve()
    })
  })
}

function serve(
  handle: Handle,
  running: Set<Promise<void>>,
  tell: NextAppOptions['tell'],
): http.Server {
  const limits = { maxHeaderSize: HEADERS_MAX, requestTimeout: REQUEST_MAX_MS }
  return http.createServer(limits, (req, res) => {
    restoreHost(req)
    const answered = handle(req, res).catch((error: unknown) => {
      tell(`the app failed on a request: ${error instanceof Error ? error.name : 'unknown'}`)
      if (res.headersSent) return void res.destroy()
      res.writeHead(500).end('Internal Server Error')
    })
    const work = Promise.race([answered, leftMidway(res)]).finally(() => running.delete(work))
    running.add(work)
  })
}

export async function startNextApp(options: NextAppOptions): Promise<RunningApp> {
  const { releaseDir, port, tell } = options
  prepare(options)
  const fromRelease = createRequire(path.join(releaseDir, 'server.js'))
  const { getRequestHandlers } = fromRelease('next/dist/server/lib/start-server') as NextStart
  const start = { dir: releaseDir, port: NO_ADDRESS, isDev: false, onDevServerCleanup: undefined }
  const next = await getRequestHandlers(start)

  const running = new Set<Promise<void>>()
  const server = serve(next.requestHandler, running, tell)
  const closeServer = closerOf(server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(port, LOOPBACK, resolve)
  })
  return {
    async close(withinMs) {
      const isDone = await finished(running, withinMs)
      const isAnswered = await closeServer(isDone ? withinMs : 0)
      await next.server.close()
      return isDone && isAnswered
    },
  }
}
