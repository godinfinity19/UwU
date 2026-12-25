/**
 * One admitted request handed to the app on this same machine, and its answer brought back. When either
 * side leaves, the other is let go: the app hears that nobody waits, and the asker that nothing comes.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http'

import type { Passage } from '../src/lib/origin/passage'

import { HEADERS_MAX, LOOPBACK } from './limits'
import { onwardHeaders } from './onward'
import { replyTo } from './reply'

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

/** The same asked of the app, on this same machine. */
function askApp(req: IncomingMessage, passage: Passage, appPort: number): http.ClientRequest {
  return http.request({
    host: LOOPBACK,
    port: appPort,
    method: req.method,
    path: req.url,
    headers: [...STAYS_OPEN, ...onwardHeaders(req.rawHeaders, passage)],
    agent: false,
    maxHeaderSize: HEADERS_MAX,
  })
}

/** The wait for the app's answer, which ends once: by the answer, by its failing, or by nobody asking any more. */
function waitForAnswer() {
  let patience: NodeJS.Timeout | undefined
  let isWaiting = true
  return {
    /** Calls `onOut` when the wait has lasted this long. */
    lose(patienceMs: number, onOut: () => void): void {
      if (isWaiting) patience = setTimeout(onOut, patienceMs)
    },
    /** Says whether it was still being waited for. */
    end(): boolean {
      clearTimeout(patience)
      const wasWaiting = isWaiting
      isWaiting = false
      return wasWaiting
    },
  }
}

export function handOn(
  req: IncomingMessage,
  res: ServerResponse,
  passage: Passage,
  { appPort, patienceMs, heartbeatMs, tell }: HandOnOptions,
): void {
  const onward = askApp(req, passage, appPort)
  const reply = replyTo(res, { heartbeatMs, onBroken: () => onward.destroy() })
  const wait = waitForAnswer()

  // counted from the request's end: until then Cloudflare is still sending, and waits for nothing
  if (passage.unwraps) req.once('end', () => wait.lose(patienceMs, reply.begin))
  onward.on('response', (answer) => {
    wait.end()
    reply.give(answer)
  })
  onward.on('error', (error) => {
    // an answer given before the whole body was read closes the body's way: the answer is what counts
    if (!wait.end()) return
    tell(`the app gave no answer: ${wordOf(error)}`)
    reply.giveUp()
  })
  res.on('close', () => {
    wait.end()
    onward.destroy()
    // what the app did not want of the body is let go, so the connection can carry the next request
    req.resume()
  })
  req.pipe(onward)
}
