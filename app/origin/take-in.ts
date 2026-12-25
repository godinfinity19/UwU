/**
 * A request's body taken whole into the front's own memory, once, before the app hears of it. One that comes
 * too slowly is given up: whoever sends a byte now and then would keep its room for as long as they like.
 */
import type { IncomingHttpHeaders } from 'node:http'
import type { Readable } from 'node:stream'

import type { Times } from './times'

/** The most of one body. No door of the app reads more, and Next drops what is past it (its `body-streams.js`). */
export const BODY_MOST = 10 * 1024 * 1024

/** What comes in every `paceMs` at the least, unless the body is whole by then: 16 KiB a second. */
const LEAST_A_PACE = 240 * 1024

/** A request as far as its body goes. */
export type Coming = Readable & { readonly headers: IncomingHttpHeaders }

export type TakenIn =
  | { readonly came: true; readonly body: Buffer }
  | { readonly came: false; readonly why: 'left' | 'slow' | 'large' }

/** How long a body says it is, or the most it may turn out to be when it does not say. */
export const lengthOf = ({ headers }: Pick<Coming, 'headers'>): number =>
  Number(headers['content-length'] ?? BODY_MOST)

export function takeIn(
  req: Coming,
  { bodyMs, paceMs }: Pick<Times, 'bodyMs' | 'paceMs'>,
): Promise<TakenIn> {
  const room = Buffer.allocUnsafeSlow(lengthOf(req))
  let filled = 0
  let atLastLook = 0

  return new Promise((resolve) => {
    const settle = (taken: TakenIn): void => {
      clearInterval(looking)
      clearTimeout(deadline)
      // the request lives until it is answered, and would keep the body as long
      req.off('data', take).off('end', end).off('close', leave)
      resolve(taken)
    }
    const giveUp = (why: 'left' | 'slow' | 'large'): void => settle({ came: false, why })
    const take = (piece: Buffer): void => {
      if (filled + piece.length > room.length) return giveUp('large')
      room.set(piece, filled)
      filled += piece.length
    }
    const end = (): void => settle({ came: true, body: room.subarray(0, filled) })
    const leave = (): void => giveUp('left')
    const look = (): void => {
      if (filled - atLastLook < LEAST_A_PACE) giveUp('slow')
      atLastLook = filled
    }
    const looking = setInterval(look, paceMs)
    const deadline = setTimeout(giveUp, bodyMs, 'slow')
    req.on('data', take).once('end', end).once('close', leave)
  })
}
