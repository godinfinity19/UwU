/**
 * The answer to one request at the front: the app's own as it is, or inside an envelope once the asker
 * has waited longer than Cloudflare lets them. Either way it is whole or visibly broken, never half of
 * one that looks whole.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream'

import { ENVELOPE_TYPE } from '../src/lib/origin/envelope'
import { ORIGIN_HEADER, ORIGIN_MARK } from '../src/lib/origin/headers'

import { EnvelopeStream } from './envelope-stream'
import { answerHeaders } from './onward'

/** Nothing on the way may keep it, or gather it up before passing it on. */
const ENVELOPE_HEADERS = {
  'content-type': ENVELOPE_TYPE,
  'cache-control': 'no-store, no-transform',
  [ORIGIN_HEADER]: ORIGIN_MARK.envelope,
}

export interface Reply {
  /** Begins the envelope, which shows a sign of life every so often until the answer is there. */
  begin(): void
  /** The app's answer, passed on as it comes. */
  give(answer: IncomingMessage): void
  /** Says that no answer will come; once one was begun, only the broken connection can say it. */
  giveUp(): void
}

type ReplyOptions = {
  readonly heartbeatMs: number
  /** Called when an answer broke off before its end, whoever left. */
  readonly onBroken: () => void
}

export function replyTo(res: ServerResponse, { heartbeatMs, onBroken }: ReplyOptions): Reply {
  let envelope: EnvelopeStream | null = null
  const settled = (error: Error | null | undefined): void => {
    if (error) onBroken()
  }

  function begin(): void {
    const begun = new EnvelopeStream()
    envelope = begun
    const beating = setInterval(() => begun.beat(), heartbeatMs)
    res.writeHead(200, ENVELOPE_HEADERS)
    pipeline(begun, res, (error) => {
      clearInterval(beating)
      settled(error)
    })
    begun.beat()
  }

  function give(answer: IncomingMessage): void {
    const status = answer.statusCode as number
    const headers = answerHeaders(answer.rawHeaders)
    if (envelope) {
      envelope.head({ status, headers })
      // a break is told by the envelope's own pipeline, which it takes down with it
      pipeline(answer, envelope, () => undefined)
      return
    }
    res.writeHead(status, [...headers.flat(), ORIGIN_HEADER, ORIGIN_MARK.app])
    pipeline(answer, res, settled)
  }

  function giveUp(): void {
    if (res.headersSent) return void res.destroy()
    res.writeHead(502, { [ORIGIN_HEADER]: ORIGIN_MARK.appAway }).end()
  }

  return { begin, give, giveUp }
}
