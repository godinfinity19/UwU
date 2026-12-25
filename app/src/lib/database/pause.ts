/**
 * ── The pause while the data moves ──
 *
 * In the phase `moving` the Worker writes nothing anywhere: whatever could reach a database or a session is answered
 * 503 before the app is asked, and the public site, its files and the health answer go on. In `settling` people may
 * also sign in and look at their pages; whatever would keep something new still waits, so the first write our own
 * database gets, but for sign-in's own rows, comes after it has been checked. Framework-free: the Worker's entry calls
 * it.
 */

import { LIVE_SOCKET_PATH } from '../live/protocol'
import { createNonce } from '../net/csp'
import { CRAWLER_FILES, SITE_PAGES, isDashboardHostName } from '../site-paths'

import { PAUSE_WORDS, pausePage, type PauseLocale } from './pause-page'
import { readPhase, type DatabasePhase } from './phase'

export const RETRY_AFTER_SECONDS = 120

/** `LOCALE_COOKIE` of `lib/i18n.ts`, which would bring every message into the Worker's entry; a test holds the two. */
const LOCALE_COOKIE = 'rf_locale_v2'

const HEALTH_PATH = '/api/health'

/** Folders of static files (`public/` and Next's build), and its two files at the root. */
const ASSET_PREFIXES = ['/_next/', '/brand/', '/uwu/', '/agent/'] as const
const ASSET_FILES: ReadonlySet<string> = new Set(['/favicon.ico', '/icon.svg'])

const PUBLIC_PATHS: ReadonlySet<string> = new Set<string>([...SITE_PAGES, ...CRAWLER_FILES, HEALTH_PATH, ...ASSET_FILES])

/** Where a person signs in, and where a sign-in comes back to. */
const SIGN_IN_PATHS: ReadonlySet<string> = new Set(['/login', '/auth/callback', '/auth/verify'])
/** Behind these a read may keep something too: a run's place, a renewed platform sign-in, a connected account. */
const KEEPING_PREFIXES = ['/api/', '/auth/'] as const

/** The security headers every page of ours leaves with (`next.config.mjs`), which this answer does not pass through. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
}

const isRead = ({ method }: Request): boolean => method === 'GET' || method === 'HEAD'

/**
 * Only a read goes through. A server action is a POST that Next will run from whatever page it is sent to, a public one
 * included, so no write is let in by its path.
 */
function isOpenWhileMoving(request: Request): boolean {
  if (!isRead(request)) return false
  const { hostname, pathname } = new URL(request.url)
  if (pathname === LIVE_SOCKET_PATH) return false
  if (pathname === '/') return !isDashboardHostName(hostname)
  return PUBLIC_PATHS.has(pathname) || ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/** The sign-in is the one write let in by its path: nobody could look at a page without it. */
function isOpenWhileSettling(request: Request): boolean {
  const { pathname } = new URL(request.url)
  if (SIGN_IN_PATHS.has(pathname) || isOpenWhileMoving(request)) return true
  return isRead(request) && !KEEPING_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/** What each phase lets through; a phase that is not here holds nothing. */
const OPEN_IN: Partial<Record<DatabasePhase, (request: Request) => boolean>> = {
  moving: isOpenWhileMoving,
  settling: isOpenWhileSettling,
}

function localeOf(headers: Headers): PauseLocale {
  const chosen = (headers.get('cookie') ?? '').split(';').map((pair) => pair.trim())
  return chosen.includes(`${LOCALE_COOKIE}=ar`) ? 'ar' : 'en'
}

const isPageLoad = (request: Request): boolean =>
  isRead(request) && !request.headers.has('rsc') && (request.headers.get('accept') ?? '').includes('text/html')

/** The answer's body and type, in the shape its asker can read. */
function sayTo(request: Request): { body: string; type: string; policy: string } {
  const locale = localeOf(request.headers)
  const { title, body } = PAUSE_WORDS[locale]
  const sentence = `${title}. ${body}`
  const nothing = "default-src 'none'; frame-ancestors 'none'"
  // a server action's caller takes a plain-text answer as the words of the error it throws
  if (request.headers.has('next-action')) return { body: sentence, type: 'text/plain', policy: nothing }
  if (!isPageLoad(request)) {
    return { body: JSON.stringify({ error: 'paused', message: sentence }), type: 'application/json', policy: nothing }
  }
  const nonce = createNonce()
  const policy = `${nothing}; img-src 'self'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`
  return { body: pausePage(locale, nonce), type: 'text/html; charset=utf-8', policy }
}

/** The pause's answer to `request`, or null when the request goes on as usual. No session is read or renewed. */
export function pausedAnswer(request: Request, phase: DatabasePhase): Response | null {
  const isOpen = OPEN_IN[phase]
  if (!isOpen || isOpen(request)) return null
  const { body, type, policy } = sayTo(request)
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 503,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      'Content-Security-Policy': policy,
      'Content-Language': localeOf(request.headers),
      'Cache-Control': 'no-store',
      'Retry-After': String(RETRY_AFTER_SECONDS),
    },
  })
}

let toldOfUnreadable = false

/** The phase as the Worker's own env says it; a word it cannot read is told once in an isolate. */
export function workerPhase(env: object, tell: (line: string) => void): DatabasePhase {
  const word: unknown = Reflect.get(env, 'DATABASE_PHASE')
  return readPhase(typeof word === 'string' ? word : undefined, (line) => {
    if (toldOfUnreadable) return
    toldOfUnreadable = true
    tell(line)
  })
}

/**
 * The queue while paused. Its three kinds of message are each read from the database again by a later minute: a health
 * batch (every connection is planned again), a publication whose time has come (still `scheduled`, so named again) and
 * an automation job (still due, since nothing claimed it). So each is let go. A retry would only come back inside the
 * pause and spend the two tries the queue gives. A new kind of message that nothing would make again must not be let go
 * here.
 */
export function letGoWhilePaused(messages: readonly { ack(): void }[]): void {
  for (const message of messages) message.ack()
}
