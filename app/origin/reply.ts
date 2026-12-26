/**
 * The answer to one request at the front: the app's own as it is, or inside an envelope once the asker
 * has waited longer than Cloudflare lets them. Either way it is whole or visibly broken, never half of
 * one that looks whole.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline, Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'

import { awayAnswer } from '../src/lib/origin/away'
import { ENVELOPE_TYPE } from '../src/lib/origin/envelope'
import { ORIGIN_HEADER, ORIGIN_MARK } from '../src/lib/origin/headers'

import { EnvelopeStream } from './envelope-stream'
import { answerHeaders } from './onward'
import type { Times } from './times'

/** Nothing on the way may keep it, or gather it up before passing it on. */
const ENVELOPE_HEADERS = {
  'content-type': ENVELOPE_TYPE,
  'cache-control': 'no-store, no-transform',
  [ORIGIN_HEADER]: ORIGIN_MARK.envelope,
}

export interface Reply {
  /** Said once the request has come whole: from now on its asker waits, and past their patience the envelope begins. */
  awaited(): void
  /** The app's answer, passed on as it comes. */
  give(answer: IncomingMessage): void
  /** Says that no answer will come; once an envelope was begun, only the broken connection can say it. */
  giveUp(): void
  /** Says that there is no room for it now, and to come back. */
  turnAway(): void
}

export interface ReplyOptions extends Pick<Times, 'patienceMs' | 'heartbeatMs'> {
  /** Whether its asker can open an envelope (`Passage`). */
  readonly unwraps: boolean
}

/** What the Worker itself would say of a request that found no room, in the shape its asker reads (`away.ts`). */
function busyAnswer({ method, headers }: IncomingMessage): Response {
  const said = Object.entries(headers).map(([name, value]): [string, string] => [name, `${value}`])
  return awayAnswer(new Request('http://front', { method, headers: said }))
}

export function replyTo(
  req: IncomingMessage,
  res: ServerResponse,
  { patienceMs, heartbeatMs, unwraps }: ReplyOptions,
): Reply {
  let envelope: EnvelopeStream | null = null
  let patience: NodeJS.Timeout | undefined
  let isOver = false
  /** The wait ends once: with an answer, with none, or with an asker who has left. */
  const endWait = (): void => {
    isOver = true
    clearTimeout(patience)
  }
  res.once('close', endWait)

  function begin(): void {
    const begun = new EnvelopeStream()
    envelope = begun
    const beating = setInterval(() => begun.beat(), heartbeatMs)
    res.writeHead(200, ENVELOPE_HEADERS)
    pipeline(begun, res, () => clearInterval(beating))
    begun.beat()
  }

  return {
    awaited() {
      if (unwraps && !isOver) patience = setTimeout(begin, patienceMs)
    },
    give(answer) {
      endWait()
      const status = answer.statusCode as number
      const headers = answerHeaders(answer.rawHeaders)
      if (envelope) {
        envelope.head({ status, headers })
        // a break is told by the envelope's own pipeline, which it takes down with it
        pipeline(answer, envelope, () => undefined)
        return
      }
      res.writeHead(status, [...headers.flat(), ORIGIN_HEADER, ORIGIN_MARK.app])
      pipeline(answer, res, () => undefined)
    },
    giveUp() {
      endWait()
      if (res.headersSent) return void res.destroy()
      res.writeHead(502, { [ORIGIN_HEADER]: ORIGIN_MARK.appAway }).end()
    },
    turnAway() {
      endWait()
      if (!envelope) {
        // the Worker reads the mark, and gives a person the calm page and a program its JSON
        return void res
          .writeHead(503, { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:busy` })
          .end('Busy')
      }
      const { status, headers, body } = busyAnswer(req)
      envelope.head({ status, headers: [...headers] })
      pipeline(Readable.fromWeb(body as ReadableStream), envelope, () => undefined)
    },
  }
}
