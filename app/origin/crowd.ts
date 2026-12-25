/**
 * What waits for a place at the front, and who counts with whom there (`places.ts`). Every page is drawn on
 * the one thread the app runs on: past a few at a time none is ready sooner, and all of them weigh at once.
 */
import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'

import { ipv6Groups } from '../src/lib/net/private-address'
import type { Passage } from '../src/lib/origin/passage'

import type { Share } from './places'

type Room = Omit<Share, 'of'>

/** For everybody, for one address and for one session: each less than the one before, so nobody takes it all. */
interface Rooms {
  readonly all: Room
  readonly address: Room
  readonly session: Room
}

/** For the pages people ask for. */
const PAGES: Rooms = {
  all: { places: 8, line: 120 },
  address: { places: 6, line: 80 },
  session: { places: 3, line: 40 },
}
/** For the links of a page, which a browser fetches ahead of any press: apart, so no press waits behind them. */
const AHEAD: Rooms = {
  all: { places: 4, line: 60 },
  address: { places: 3, line: 40 },
  session: { places: 2, line: 20 },
}

/** What is no page and never waits: clips, uploads, sign-ins coming back, the Worker's own calls, plain files. */
const OWN_WAY = ['/api/', '/auth/', '/_next/static/']

/** Whether a page is asked for. A write is not, whatever its address: a publication goes out with one. */
export function isPage({ method, url = '' }: Pick<IncomingMessage, 'method' | 'url'>): boolean {
  const isRead = method === 'GET' || method === 'HEAD'
  return isRead && !OWN_WAY.some((path) => url.startsWith(path))
}

/** A piece of the session's cookie (`src/lib/supabase/session-cookie.ts`), which comes in several when it is long. */
const SESSION_PIECE = /^sb-[\w-]+-auth-token(\.\d+)?=./

/** One word for a session, the same on every tab. Only a claim until the app has read it, so an address counts beside it. */
function sessionOf(cookie = ''): string | null {
  const pieces = cookie.split('; ').filter((pair) => SESSION_PIECE.test(pair))
  return pieces.length > 0 ? createHash('sha256').update(pieces.join()).digest('base64url') : null
}

/** An IPv6 address by its network, since one home has as many of them as it likes. */
const networkOf = (address: string): string => ipv6Groups(address)?.slice(0, 4).join(':') ?? address

/** The shares a page's asker counts against. */
export function sharesOf(headers: IncomingHttpHeaders, { address }: Passage): readonly Share[] {
  const isAhead = headers['next-router-prefetch'] !== undefined
  const [kind, rooms] = isAhead ? (['ahead', AHEAD] as const) : (['page', PAGES] as const)
  const session = sessionOf(headers.cookie)
  return [
    { of: kind, ...rooms.all },
    { of: `${kind} at ${networkOf(address)}`, ...rooms.address },
    ...(session ? [{ of: `${kind} in ${session}`, ...rooms.session }] : []),
  ]
}
