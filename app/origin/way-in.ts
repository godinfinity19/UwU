/**
 * How an admitted request comes to the app: at once, or when there is a place for it (`crowd.ts`, `rooms.ts`).
 *
 * A body that may be large is taken in whole by the front first (`take-in.ts`). The app keeps such a body several
 * times over, for as long as it comes and for as long as it works on it: a few slow senders would fill it. Here it
 * stands once, and the app is given only what is whole, when it has room for what that weighs.
 */
import { isTypeTooLong } from '../src/lib/net/content-type'
import { ORIGIN_HEADER, ORIGIN_MARK } from '../src/lib/origin/headers'

import { kindOf, sharesOf, type Kind } from './crowd'
import { handOn, handOnWhole, type Admitted, type HandOnOptions } from './hand-on'
import { REQUEST_MAX_MS } from './limits'
import type { AskOptions, Place, Places } from './places'
import { AT_DOOR, DRAWN, IN_APP, LARGEST, type Drawn, type Heavy, type Rooms } from './rooms'
import { takeIn } from './take-in'
import type { Times } from './times'

export interface WayInOptions extends HandOnOptions {
  readonly places: Places
  readonly times: Times
}

type Wanted = AskOptions & { readonly kind: Kind; readonly name: string; readonly rooms: Rooms }

/** Said before a byte of a body is taken in. */
const REFUSALS = {
  400: 'its type is longer than any we take',
  411: 'it does not say how long it is',
  413: 'it is too large',
}

const isDrawn = (kind: Kind): kind is Drawn => kind === 'page' || kind === 'link'

export function openWayIn({ places, times, ...onward }: WayInOptions) {
  /** A place, given back when its asker leaves; or null, when none came for them and they were told so. */
  async function placeFor(admitted: Admitted, wanted: Wanted): Promise<Place | null> {
    const { req, res, passage, reply } = admitted
    const { kind, name, rooms, ...options } = wanted
    const place = places.ask(sharesOf(name, rooms, req.headers, passage), options)
    res.once('close', place.leave)
    const isTheirs = await place.comes
    if (res.destroyed) return null
    if (isTheirs) return place
    onward.tell(`a ${kind} was turned away: too many were asked for at once`)
    reply.turnAway()
    return null
  }

  async function draw(admitted: Admitted, kind: Drawn): Promise<void> {
    const wanted = { kind, name: kind, rooms: DRAWN[kind], waitMs: times.waitMs }
    const place = await placeFor(admitted, wanted)
    if (!place) return
    place.keepFor(times.keepMs)
    handOn(admitted, onward)
  }

  function refuse(
    { res }: Admitted,
    what: Heavy | 'request',
    status: keyof typeof REFUSALS,
  ): void {
    onward.tell(`a ${what} was refused: ${REFUSALS[status]}`)
    res.writeHead(status, { [ORIGIN_HEADER]: ORIGIN_MARK.app, connection: 'close' }).end()
  }

  /** A body taken in whole, or null when it did not come: what there was to say of it has been said. */
  async function bodyOf(
    { req, res }: Admitted,
    kind: Heavy,
    length: number,
  ): Promise<Buffer | null> {
    const taken = await takeIn(req, length, times)
    if (taken.came) return taken.body
    if (taken.why === 'slow') {
      onward.tell(`a ${kind} was ended: its body took too long to come`)
      res.destroy()
    }
    return null
  }

  async function bringIn(admitted: Admitted, kind: Heavy): Promise<void> {
    const { req, res, reply } = admitted
    // a body that does not say how long it is would have to be counted as the largest there may be
    const said = req.headers['content-length']
    if (said === undefined) return refuse(admitted, kind, 411)
    const length = Number(said)
    if (length > LARGEST[kind]) return refuse(admitted, kind, 413)
    const door = { rooms: AT_DOOR[kind], waitMs: times.waitMs, weight: length }
    const atDoor = await placeFor(admitted, { kind, name: `${kind} at the door`, ...door })
    if (!atDoor) return
    const body = await bodyOf(admitted, kind, length)
    if (!body) return
    reply.awaited()
    const app = { rooms: IN_APP[kind], waitMs: times.bodyWaitMs, weight: body.length }
    const inApp = await placeFor(admitted, { kind, name: `${kind} in the app`, ...app })
    if (!inApp) return

    const { onSent, onOver } = handOnWhole(admitted, body, onward)
    onSent(atDoor.leave)
    // the app's place is given back by the app from here on: it has the body whether its asker stays or not
    res.off('close', inApp.leave)
    onOver(inApp.leave)
    // little is left of an action's body once it runs, which may be for minutes
    inApp.keepFor(kind === 'write' ? times.keepMs : REQUEST_MAX_MS)
  }

  return async (admitted: Admitted): Promise<void> => {
    if (isTypeTooLong(admitted.req.headers['content-type']))
      return refuse(admitted, 'request', 400)
    const kind = kindOf(admitted.req)
    if (kind === null) return handOn(admitted, onward)
    return isDrawn(kind) ? draw(admitted, kind) : bringIn(admitted, kind)
  }
}
