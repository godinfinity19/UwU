/** For the front's tests: one before an app of a few lines, and somebody who asks it the way the Worker does. */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import { ORIGIN_HEADER, PASSAGE_HEADER } from '../src/lib/origin/headers'

import { createFront } from './front'
import { KEY, listen, noteFor, PASSAGE } from './stand-in'
import type { Times } from './times'

export const PATIENCE_MS = 60
export const HEARTBEAT_MS = 15

type App = (req: IncomingMessage, res: ServerResponse) => void

/** A front before an app of a few lines; `seen` is every request that reached the app. */
export async function serve(app: App, times: Partial<Times> = {}) {
  const seen: IncomingMessage[] = []
  const told: string[] = []
  const appPort = await listen(http.createServer((req, res) => (seen.push(req), app(req, res))))
  const front = createFront({
    key: await KEY,
    appPort,
    tell: (line) => told.push(line),
    times: { patienceMs: PATIENCE_MS, heartbeatMs: HEARTBEAT_MS, ...times },
  })
  const url = `http://127.0.0.1:${await listen(front)}`
  return { url, seen, told }
}

/** `unwraps` is said only where an answer is late on purpose: a busy machine makes any answer late. */
type Asked = RequestInit & {
  readonly unwraps?: boolean
  /** Where they ask from, as Cloudflare says it. */
  readonly address?: string
  readonly now?: number
  /** Node's `fetch` asks for it beside a body that is still being written. */
  readonly duplex?: 'half'
}

/** A request as the Worker sends it: signed for its method and target. */
export async function ask(
  url: string,
  target: string,
  { unwraps = false, address = PASSAGE.address, now, ...init }: Asked = {},
): Promise<Response> {
  const passage = { unwraps, address }
  const note = await noteFor(target, { method: init.method, passage, now })
  return fetch(`${url}${target}`, {
    redirect: 'manual',
    ...init,
    headers: { ...(init.headers as Record<string, string>), [PASSAGE_HEADER]: note },
  })
}

/** What the front says of its own answer, which only the Worker reads. */
export const markOf = (response: Response): string | null => response.headers.get(ORIGIN_HEADER)

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export const until = async (isSo: () => boolean): Promise<void> => {
  while (!isSo()) await new Promise((resolve) => setTimeout(resolve, 5))
}
