/**
 * What an asker reads while the API lives on our own server and that server does not answer: a calm page for
 * a person, one sentence for a server action, JSON for the rest, and never Cloudflare's own error page. Every
 * answer of this kind leaves through `awayAnswer`.
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { createNonce } from '../net/csp'

export const RETRY_AFTER_SECONDS = 60
const RELOAD_SECONDS = 30

/** `LOCALE_COOKIE` of `lib/i18n.ts`, which would bring every message into the Worker's entry; a test holds the two. */
const ARABIC = 'rf_locale_v2=ar'

const WORDS = {
  en: {
    dir: 'ltr',
    title: 'Back in a few minutes',
    body: 'The dashboard cannot be reached right now, and your work is safe. This page opens by itself when it can.',
  },
  ar: {
    dir: 'rtl',
    title: 'نعود بعد دقائق قليلة',
    body: 'لا يمكن الوصول إلى لوحة التحكم الآن، وعملك محفوظ. تُفتح هذه الصفحة من نفسها حين يعود الوصول.',
  },
} as const

type Locale = keyof typeof WORDS

/** The security headers every page of ours leaves with (`next.config.mjs`), which this answer does not pass through. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
}

const page = (locale: Locale, nonce: string): string => `<!doctype html>
<html lang="${locale}" dir="${WORDS[locale].dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="${RELOAD_SECONDS}">
<title>${WORDS[locale].title}</title>
<style nonce="${nonce}">
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;
background:#f7f8fc;color:#121115;font:16px/1.7 system-ui,sans-serif;text-align:center}
main{max-width:26rem}
h1{font-size:24px;line-height:1.35;margin:0 0 8px}
p{margin:0;color:#424049}
</style>
</head>
<body><main><h1>${WORDS[locale].title}</h1><p>${WORDS[locale].body}</p></main></body>
</html>
`

function localeOf(headers: Headers): Locale {
  const cookies = (headers.get('cookie') ?? '').split(';').map((pair) => pair.trim())
  return cookies.includes(ARABIC) ? 'ar' : 'en'
}

const isPageLoad = ({ method, headers }: Request): boolean =>
  (method === 'GET' || method === 'HEAD') &&
  !headers.has('rsc') &&
  (headers.get('accept') ?? '').includes('text/html')

/** The answer in the shape its asker can read. */
function sayTo(request: Request, locale: Locale): { body: string; type: string; policy: string } {
  const nothing = "default-src 'none'; frame-ancestors 'none'"
  const sentence = `${WORDS[locale].title}. ${WORDS[locale].body}`
  // a server action's caller takes a plain-text answer as the words of the error it throws
  if (request.headers.has('next-action'))
    return { body: sentence, type: 'text/plain; charset=utf-8', policy: nothing }
  if (!isPageLoad(request)) {
    return {
      body: JSON.stringify({ error: 'away', message: sentence }),
      type: 'application/json',
      policy: nothing,
    }
  }
  const nonce = createNonce()
  const policy = `${nothing}; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`
  return { body: page(locale, nonce), type: 'text/html; charset=utf-8', policy }
}

/** 503 while our server cannot be reached; 502 when it answered and the answer was cut on its way. */
export function awayAnswer(request: Request, status: 502 | 503 = 503): Response {
  const locale = localeOf(request.headers)
  const { body, type, policy } = sayTo(request, locale)
  return new Response(request.method === 'HEAD' ? null : body, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      'Content-Security-Policy': policy,
      'Content-Language': locale,
      'Cache-Control': 'no-store',
      'Retry-After': String(RETRY_AFTER_SECONDS),
    },
  })
}
