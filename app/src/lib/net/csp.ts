/**
 * The Content Security Policy — one per request, with a nonce (ISSUES `SEC-7`).
 *
 * A script runs only if it carries this request's nonce, or was loaded by one
 * that does ('strict-dynamic'). An injected `<script>` or an inline event
 * handler has no nonce and does not run: 'unsafe-inline' is gone from
 * script-src. Next reads the nonce from the request's own CSP header and
 * stamps it on every script it writes; the root layout stamps its own two
 * inline scripts and the mascot's loader with the copy in `NONCE_HEADER`.
 *
 * Styles keep 'unsafe-inline': motion writes `style` attributes, and a nonce
 * in style-src would switch 'unsafe-inline' off for them.
 *
 * A nonce needs a page rendered per request. Every page on the Worker already
 * is (OpenNext's default "dummy" cache — ISSUES §3), and the root layout reads
 * the nonce, so `next build` lists none as static either.
 *
 * `img-src https:` is deliberate: an avatar is a URL a member types, and a list
 * of hosts would silently break every other one. The browser talks to its own
 * origin only — every Supabase call is server-side — so connect-src is 'self'.
 */

/** The request header that carries this request's nonce to the root layout. */
export const NONCE_HEADER = 'x-nonce'

const NONCE_BYTES = 16

/** 128 random bits in base64 — the shape Next's nonce reader accepts. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * The policy for one response. `isDev` adds 'unsafe-eval' (webpack's hot
 * reload evaluates strings; production Next does not) and leaves out
 * `upgrade-insecure-requests`, which would break http://localhost.
 */
export function contentSecurityPolicy({ nonce, isDev }: { nonce: string; isDev: boolean }): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob: https:",
    "media-src 'self'",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "connect-src 'self'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
}
