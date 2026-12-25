/**
 * One admitted request handed to the app on this same machine, and its answer brought back. When either
 * side leaves, the other is let go: the app hears that nobody waits, and the asker that nothing comes.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import type { Passage } from '../src/lib/origin/passage'

import { onwardHeaders } from './onward'
import { replyTo } from './reply'

/** The most the headers of one message may weigh, both ways: a session's cookies alone can pass Node's 16 KiB. */
export const HEADERS_MAX = 64 * 1024

export interface HandOnOptions {
  /** Where the app listens, on this machine's own address alone. */
  readonly appPort: number
  /** How long a request that has been sent whole waits for its answer before the envelope is begun. */
  readonly patienceMs: number
  /** How often the envelope shows a sign of life. */
  readonly heartbeatMs: number
  readonly tell: (line: string) => void
}

/**
 * Asked of the app for every request, though its connection is used once: told to close, the app closes on
 * an answer it gives before the whole body was read, and the next piece of that body then costs the answer.
 */
const STAYS_OPEN = ['connection', 'keep-alive']

const wordOf = (error: Error): string => (error as NodeJS.ErrnoException).code ?? error.name

export function handOn(
  req: IncomingMessage,
  res: ServerResponse,
  passage: Passage,
  options: HandOnOptions,
): void {
  const { appPort, patienceMs, heartbeatMs, tell } = options
  const headers = [...STAYS_OPEN, ...onwardHeaders(req.rawHeaders, passage)]
  const { method, url: path } = req
  const onward = http.request({
    host: '127.0.0.1',
    port: appPort,
    method,
    path,
    headers,
    agent: false,
    maxHeaderSize: HEADERS_MAX,
  })
  const reply = replyTo(res, { heartbeatMs, onBroken: () => onward.destroy() })

  let patience: NodeJS.Timeout | undefined
  let isWaiting = true
  const stopWaiting = (): boolean => {
    clearTimeout(patience)
    const wasWaiting = isWaiting
    isWaiting = false
    return wasWaiting
  }

  // counted from the request's end: until then Cloudflare is still sending, and waits for nothing
  req.once('end', () => {
    if (passage.unwraps && isWaiting) patience = setTimeout(reply.begin, patienceMs)
  })
  onward.on('response', (answer) => {
    stopWaiting()
    reply.give(answer)
  })
  onward.on('error', (error) => {
    // an answer given before the whole body was read closes the body's way: the answer is what counts
    if (!stopWaiting()) return
    tell(`the app gave no answer: ${wordOf(error)}`)
    reply.giveUp()
  })
  res.on('close', () => {
    stopWaiting()
    onward.destroy()
    // what the app did not want of the body is let go, so the connection can carry the next request
    req.resume()
  })
  req.pipe(onward)
}
