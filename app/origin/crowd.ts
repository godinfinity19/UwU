/**
 * What waits for a place at the front, and who counts with whom there (`places.ts`, `rooms.ts`). A body weighs before
 * anybody has judged it: the app takes it into memory first, up to 10 MB of one from anywhere (Next's `body-streams.js`).
 */
import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'

import { ipv6Groups } from '../src/lib/net/private-address'
import type { Passage } from '../src/lib/origin/passage'

import type { Share } from './places'
import type { Drawn, Heavy, Rooms } from './rooms'

export type Kind = Drawn | Heavy

/** Read at once, however many ask: clips, sign-ins coming back, plain files. */
const READ_AT_ONCE = ['/api/', '/auth/', '/_next/static/']
/** The Worker's own calls, which nobody outside can send. */
const OWN_CALLS = '/api/internal/'
/** A body that says it is no larger never waits: a sign-in, a publication and a report are this small. */
const SMALL_BODY = 64 * 1024
/** Where a run's engine asks the model, and where a run's own file goes. */
const ENGINE_ASKS = /^\/api\/engine-model(\?|$)/
const FILE_OF_A_RUN = /^\/api\/clips\/[^/?]+\/source(\?|$)/

type Asked = Pick<IncomingMessage, 'method' | 'url' | 'headers'>

/** One that comes in parts may have any length; one that says neither has no body at all. */
const isSmall = ({
  'content-length': length = '0',
  'transfer-encoding': parts,
}: IncomingHttpHeaders): boolean => parts === undefined && Number(length) <= SMALL_BODY

/** What a request waits as, or null when it goes straight in. */
export function kindOf({ method, url = '', headers }: Asked): Kind | null {
  if (method !== 'GET' && method !== 'HEAD') {
    if (isSmall(headers) || url.startsWith(OWN_CALLS)) return null
    if (ENGINE_ASKS.test(url)) return 'sound'
    return FILE_OF_A_RUN.test(url) ? 'file' : 'write'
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

/** The shares whoever asks counts against in these rooms, which `name` tells apart from all others. */
export function sharesOf(
  name: string,
  { all, address: atOne, session: inOne, stranger }: Rooms,
  { cookie }: Pick<IncomingHttpHeaders, 'cookie'>,
  { address }: Passage,
): readonly Share[] {
  const session = sessionOf(cookie)
  const own = session ? inOne : stranger
  return [
    { of: name, ...all },
    { of: `${name}, from ${networkOf(address)}`, ...atOne },
    ...(own ? [{ of: `${name}, in ${session ?? 'no session'}`, ...own }] : []),
  ]
}
