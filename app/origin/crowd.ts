/**
 * What waits for a place at the front, and who counts with whom there (`places.ts`). Every page is drawn on
 * the one thread the app runs on: past a few at a time none is ready sooner, and all of them weigh at once.
 * A write weighs before anybody has judged it: the app takes its whole body into memory first, up to 10 MB
 * of one from anywhere (Next's `body-streams.js`).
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

/** A page somebody asks for, a link of one that a browser fetches ahead of any press, or a body that may be large. */
export type Kind = 'page' | 'link' | 'write'

/** Rooms of its own for each, so no press waits behind links, and no publication behind pages. */
const ROOMS: Readonly<Record<Kind, Rooms>> = {
  page: {
    all: { places: 8, line: 120 },
    address: { places: 6, line: 80 },
    session: { places: 3, line: 40 },
  },
  link: {
    all: { places: 4, line: 60 },
    address: { places: 3, line: 40 },
    session: { places: 2, line: 20 },
  },
  // what the app's memory has room for (`infra/api/compose.yaml`): a stretch of a file stands there up to six times on
  // its way through. It is more than anybody needs: a tab sends its writes one at a time, a publish window up to three
  write: {
    all: { places: 16, line: 100 },
    address: { places: 8, line: 40 },
    session: { places: 4, line: 20 },
  },
}

/** Read at once, however many ask: clips, sign-ins coming back, plain files. */
const READ_AT_ONCE = ['/api/', '/auth/', '/_next/static/']
/** The Worker's own calls, which nobody outside can send. */
const OWN_CALLS = '/api/internal/'
/** A body that says it is no larger never waits: a sign-in, a publication and a report are this small. */
const SMALL_BODY = 64 * 1024
/** The most any door takes but the one for files: a sound to be heard (`src/lib/engine-model/gateway.ts`). */
const LARGEST_BUT_FILES = 4.5 * 1024 * 1024

type Asked = Pick<IncomingMessage, 'method' | 'url' | 'headers'>

/** Whether a body says it is no larger than this. One that does not say its length may have any. */
const isWithin = (bytes: number, headers: IncomingHttpHeaders): boolean =>
  Number(headers['content-length']) <= bytes

/**
 * Whether a write weighs until it is answered. The app holds a stretch of a file for as long as the engine it goes to
 * takes over it, and an engine may be anybody's. Little is left of an action once it runs, which may be for minutes; and
 * the sounds of a long video come all at once, each counted by its run's own pass, and may not wait for one another.
 */
export const isHeldToItsEnd = ({ headers }: Pick<Asked, 'headers'>): boolean =>
  !isWithin(LARGEST_BUT_FILES, headers)

/** What a request waits as, or null when it goes straight in. */
export function kindOf({ method, url = '', headers }: Asked): Kind | null {
  if (method !== 'GET' && method !== 'HEAD') {
    return isWithin(SMALL_BODY, headers) || url.startsWith(OWN_CALLS) ? null : 'write'
  }
  if (READ_AT_ONCE.some((path) => url.startsWith(path))) return null
  return headers['next-router-prefetch'] === undefined ? 'page' : 'link'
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

/** The shares whoever asks for one of these counts against. */
export function sharesOf(
  kind: Kind,
  { cookie }: Pick<IncomingHttpHeaders, 'cookie'>,
  { address }: Passage,
): readonly Share[] {
  const { all, address: atOne, session: inOne } = ROOMS[kind]
  const session = sessionOf(cookie)
  return [
    { of: kind, ...all },
    { of: `${kind} at ${networkOf(address)}`, ...atOne },
    ...(session ? [{ of: `${kind} in ${session}`, ...inOne }] : []),
  ]
}
