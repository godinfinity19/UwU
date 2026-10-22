/**
 * Turn an untrusted "where to go next" value into a path on this origin — or `null`.
 *
 * Why this exists (ISSUES `SEC-30`): `/auth/done` used to hand `?redirect=` straight to
 * `new URL(redirect, window.location.origin)`. A URL constructor honours an absolute
 * URL, so `?redirect=https://evil.example` walked the visitor off our origin — from a
 * page that sits on an authentication path, which is exactly where a phishing link
 * borrows the most trust.
 *
 * Why a string check is not enough: `//evil.example` and `/\evil.example` are
 * host-relative, and the URL parser silently drops tabs and newlines, so
 * `/\t/evil.example` *becomes* `//evil.example`. Any rule written against the raw
 * text loses to the parser. So the value is PARSED against a sentinel origin and
 * accepted only when parsing kept that origin AND the resulting path sits under an
 * explicit allow-list. What is returned is rebuilt from the parsed URL, never the
 * input — so whatever the caller navigates to is what was checked.
 */

/** A reserved TLD (RFC 2606): it can never resolve, so it can never be a real target. */
const SENTINEL_ORIGIN = 'https://redirect.invalid'

/**
 * @param raw             the untrusted value (query parameter, message payload, …)
 * @param allowedPrefixes paths a redirect may land on, matched on whole segments:
 *                        `/connections` admits `/connections` and `/connections/x`,
 *                        never `/connections-evil`
 * @returns the normalised `path?query#hash`, or `null` when `raw` is missing, foreign,
 *          or outside the allow-list — the caller decides what "nowhere" means
 */
export function safeRedirectPath(
  raw: string | null | undefined,
  allowedPrefixes: readonly string[],
): string | null {
  if (!raw || !raw.startsWith('/')) return null

  let parsed: URL
  try {
    parsed = new URL(raw, SENTINEL_ORIGIN)
  } catch {
    return null
  }
  if (parsed.origin !== SENTINEL_ORIGIN) return null

  const { pathname } = parsed
  const isAllowed = allowedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
  if (!isAllowed) return null

  return `${pathname}${parsed.search}${parsed.hash}`
}
