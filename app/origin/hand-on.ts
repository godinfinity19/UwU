/**
 * One admitted request handed to the app on this same machine, and its answer brought back.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import type { Passage } from '../src/lib/origin/passage'

import { HEADERS_MAX, LOOPBACK } from './limits'
import { onwardHeaders } from './onward'
import type { Reply } from './reply'

/** One request that came through the site's own front door, and its answer. */
export interface Admitted {
  readonly req: IncomingMessage
  readonly res: ServerResponse
  readonly passage: Passage
  readonly reply: Reply
}

export interface HandOnOptions {
  /** Where the app listens, on this machine's own address alone. */
  readonly appPort: number
  readonly tell: (line: string) => void
}

/**
 * Asked of the app for every request, though its connection is used once: told to close, the app closes on
 * an answer it gives before the whole body was read, and the next piece of that body then costs the answer.
 */
const STAYS_OPEN = ['connection', 'keep-alive']

const wordOf = (error: Error): string => (error as NodeJS.ErrnoException).code ?? error.name

/** The same asked of the app, whose answer goes to whoever waits for it. */
function askApp(
  { req, res, passage, reply }: Admitted,
  { appPort, tell }: HandOnOptions,
): http.ClientRequest {
  const onward = http.request({
    host: LOOPBACK,
    port: appPort,
    method: req.method,
    path: req.url,
    headers: [...STAYS_OPEN, ...onwardHeaders(req.rawHeaders, passage)],
    agent: false,
    maxHeaderSize: HEADERS_MAX,
  })
  let isAnswered = false
  onward.on('response', (answer) => {
    isAnswered = true
    reply.give(answer)
  })
  onward.on('error', (error) => {
    // an answer given before the whole body was read closes the body's way: the answer is what counts
    if (isAnswered || res.destroyed) return
    tell(`the app gave no answer: ${wordOf(error)}`)
    reply.giveUp()
  })
  // Node stops hearing a connection once its answer is over, and a last write may still come back from it as failed
  onward.on('socket', (socket) => socket.on('error', () => undefined))
  return onward
}

/** Hands a request on as it comes. When its asker leaves, the app hears that nobody waits. */
export function handOn(admitted: Admitted, options: HandOnOptions): void {
  const { req, res, reply } = admitted
  const onward = askApp(admitted, options)
  // counted from the request's end: until then Cloudflare is still sending, and waits for nothing
  req.once('end', reply.awaited)
  res.once('close', () => {
    onward.destroy()
    // what the app did not want of the body is let go, so the connection can carry the next request
    req.resume()
  })
  req.pipe(onward)
}

export interface HandedWhole {
  /** The body has gone over to the app, or will not. */
  readonly onSent: (then: () => void) => void
  /** The app is done with it: it has given its answer to the end, or broke off. */
  readonly onOver: (then: () => void) => void
}

/**
 * Hands on a request whose body was taken in whole. The app is heard out even when the asker leaves: it works on
 * to its end whether anybody waits or not, and until then it holds the body.
 */
export function handOnWhole(admitted: Admitted, body: Buffer, options: HandOnOptions): HandedWhole {
  const onward = askApp(admitted, options)
  onward.end(body)
  return {
    onSent: (then) => void onward.once('finish', then).once('close', then),
    onOver: (then) => void onward.once('close', then),
  }
}
