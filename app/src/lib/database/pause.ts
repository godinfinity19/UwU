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
import { backSoonAnswer } from '../net/back-soon'
import { CRAWLER_FILES, SITE_PAGES, isDashboardHostName } from '../site-paths'

import { readPhase, type DatabasePhase } from './phase'

export const RETRY_AFTER_SECONDS = 120

const HEALTH_PATH = '/api/health'

/** Folders of static files (`public/` and Next's build), and its two files at the root. */
const ASSET_PREFIXES = ['/_next/', '/brand/', '/uwu/', '/agent/'] as const
const ASSET_FILES: ReadonlySet<string> = new Set(['/favicon.ico', '/icon.svg'])

const PUBLIC_PATHS: ReadonlySet<string> = new Set<string>([...SITE_PAGES, ...CRAWLER_FILES, HEALTH_PATH, ...ASSET_FILES])

/** Where a person signs in, and where a sign-in comes back to. */
const SIGN_IN_PATHS: ReadonlySet<string> = new Set(['/login', '/auth/callback', '/auth/verify'])
/** Behind these a read may keep something too: a run's place, a renewed platform sign-in, a connected account. */
const KEEPING_PREFIXES = ['/api/', '/auth/'] as const

/** What a paused visitor reads (`lib/net/back-soon.ts`). It promises and never explains our machinery. */
const REASON = {
  en: 'We are improving the service and your work is safe. This page opens by itself when we are done.',
  ar: 'نحسّن الخدمة الآن، وعملك محفوظ. تُفتح هذه الصفحة من نفسها حين ننتهي.',
} as const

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

/** The pause's answer to `request`, or null when the request goes on as usual. No session is read or renewed. */
export function pausedAnswer(request: Request, phase: DatabasePhase): Response | null {
  const isOpen = OPEN_IN[phase]
  if (!isOpen || isOpen(request)) return null
  return backSoonAnswer(request, { reason: REASON, error: 'paused', status: 503, retryAfterSeconds: RETRY_AFTER_SECONDS })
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
