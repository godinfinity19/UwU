/**
 * A request's body taken whole into the front's own memory, once, before the app hears of it. One that comes
 * too slowly is given up: whoever sends a byte now and then would keep its room for as long as they like.
 */
import type { Readable } from 'node:stream'

import type { Times } from './times'

/** What comes in every `paceMs` at the least, unless the body is whole by then: 16 KiB a second. */
const LEAST_A_PACE = 240 * 1024

export type TakenIn =
  | { readonly came: true; readonly body: Buffer }
  | { readonly came: false; readonly why: 'left' | 'slow' }

/** Takes in a body of the length its request says. Node hands on no more of it than that. */
export function takeIn(
  req: Readable,
  length: number,
  { bodyMs, paceMs }: Pick<Times, 'bodyMs' | 'paceMs'>,
): Promise<TakenIn> {
  const room = Buffer.allocUnsafeSlow(length)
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
    const giveUp = (why: 'left' | 'slow'): void => settle({ came: false, why })
    const take = (piece: Buffer): void => void (filled += piece.copy(room, filled))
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
