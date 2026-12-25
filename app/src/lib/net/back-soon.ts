/**
 * ── "Back in a few minutes", in the shape its asker can read ──
 *
 * What the Worker says instead of letting a request through: a calm page for a person, one sentence for a server
 * action, JSON for the rest. Whoever says it brings the reason: the pause while the data moves
 * (`lib/database/pause.ts`), and our own server out of reach (`lib/origin/away.ts`).
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { BACK_SOON, backSoonPage, type BackSoonLocale } from './back-soon-page'
import { createNonce } from './csp'

export interface BackSoon {
  /** Why, as a visitor reads it: a promise, never our machinery. */
  readonly reason: Readonly<Record<BackSoonLocale, string>>
  /** The name a program reads. */
  readonly error: string
  readonly status: 502 | 503
  readonly retryAfterSeconds: number
}

/** `LOCALE_COOKIE` of `lib/i18n.ts`, which would bring every message into the Worker's entry; a test holds the two. */
const ARABIC = 'rf_locale_v2=ar'

/** The security headers every page of ours leaves with (`next.config.mjs`), which this answer does not pass through. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
}

function localeOf(headers: Headers): BackSoonLocale {
  const cookies = (headers.get('cookie') ?? '').split(';').map((pair) => pair.trim())
  return cookies.includes(ARABIC) ? 'ar' : 'en'
}

const isPageLoad = ({ method, headers }: Request): boolean =>
  (method === 'GET' || method === 'HEAD') &&
  !headers.has('rsc') &&
  (headers.get('accept') ?? '').includes('text/html')

/** The answer's body and type, in the shape its asker can read. */
function sayTo(
  request: Request,
  locale: BackSoonLocale,
  { reason, error }: BackSoon,
): { body: string; type: string; policy: string } {
  const nothing = "default-src 'none'; frame-ancestors 'none'"
  const sentence = `${BACK_SOON[locale].title}. ${reason[locale]}`
  // Next's client takes a refused action's body as the words of its error, only under exactly this type
  if (request.headers.has('next-action'))
    return { body: sentence, type: 'text/plain', policy: nothing }
  if (!isPageLoad(request)) {
    const body = JSON.stringify({ error, message: sentence })
    return { body, type: 'application/json', policy: nothing }
  }
  const nonce = createNonce()
  const policy = `${nothing}; img-src 'self'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`
  const body = backSoonPage(locale, reason[locale], nonce)
  return { body, type: 'text/html; charset=utf-8', policy }
}

export function backSoonAnswer(request: Request, said: BackSoon): Response {
  const locale = localeOf(request.headers)
  const { body, type, policy } = sayTo(request, locale, said)
  return new Response(request.method === 'HEAD' ? null : body, {
    status: said.status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      'Content-Security-Policy': policy,
      'Content-Language': locale,
      'Cache-Control': 'no-store',
      'Retry-After': String(said.retryAfterSeconds),
    },
  })
}
