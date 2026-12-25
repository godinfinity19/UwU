/**
 * Which headers travel between the Worker and our own server, in both directions, and the two of
 * this scheme's own. Both ends drop the same ones, so neither depends on the other having done it.
 *
 * Framework-free: the Worker's entry and our server's front bundle it.
 */

/** The signed passage of a forwarded request (`passage.ts`). */
export const PASSAGE_HEADER = 'x-uwu-passage'

/** What our server's front says an answer is; an answer without it never came from our server. */
export const ORIGIN_HEADER = 'x-uwu-origin'

/** The app's own answer; that answer inside an envelope; a refused passage; a front whose app is not up. */
export const ORIGIN_MARK = {
  app: 'app',
  envelope: 'envelope',
  refused: 'refused',
  appAway: 'app-away',
} as const

/** Said of one connection, not of the message (RFC 9110, 7.6.1). */
const CONNECTION: ReadonlySet<string> = new Set([
  'connection',
  'expect',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

/** Who asked, whom, and by which way: a claim anyone can write, so the signed passage carries it instead. */
const CLAIMS: ReadonlySet<string> = new Set(['forwarded', 'host', 'true-client-ip', 'x-real-ip'])

/** What Cloudflare writes on an answer it carries, and writes again on the Worker's own. */
const CARRIER: ReadonlySet<string> = new Set(['alt-svc', 'nel', 'report-to', 'server'])

const isOfTheScheme = (name: string): boolean => name === PASSAGE_HEADER || name === ORIGIN_HEADER

/** Whether a request's header is passed on to our server, and by its front to the app. */
export function travelsOn(header: string): boolean {
  const name = header.toLowerCase()
  const isClaim = name.startsWith('cf-') || name.startsWith('x-forwarded-') || CLAIMS.has(name)
  return !isClaim && !CONNECTION.has(name) && !isOfTheScheme(name)
}

/** Whether an answer's header is passed back to the visitor. */
export function travelsBack(header: string): boolean {
  const name = header.toLowerCase()
  return (
    !name.startsWith('cf-') && !CARRIER.has(name) && !CONNECTION.has(name) && !isOfTheScheme(name)
  )
}
