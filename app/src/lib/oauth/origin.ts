/**
 * Which origin an OAuth round-trip runs on — and the rule that it must be ONE.
 *
 * The `state` and PKCE cookies are set on the host that starts the flow and read
 * on the host that receives the callback; a cookie without `domain` is host-only,
 * so those two hosts have to be the same one, and `redirect_uri` has to name it.
 * Since the host split (2026-10-17) the connections UI lives on the dashboard
 * host while `APP_URL` names the apex, and `getPublicOrigin()` trusted `APP_URL`
 * first — so the start route minted a `redirect_uri` on `uwumat9.com`, the
 * platform sent the browser there, and the callback found no cookie
 * (`state_mismatch`). ISSUES `BUG-3`.
 *
 * Order, most specific first:
 *   1. `DASHBOARD_URL` — where the connections page is, and the host the owner
 *      registered in every platform console (`docs/OAUTH_REFERENCE`).
 *   2. `APP_URL` — a single-host deployment.
 *   3. the proxy's forwarded host, then the request's own origin — local dev.
 *
 * Pure: env arrives as a parameter so this is testable without `process.env`.
 */

export type OAuthOriginEnv = {
  readonly dashboardUrl?: string
  readonly appUrl?: string
}

const stripTrailingSlashes = (value: string): string => value.replace(/\/+$/, '')

/** Host the browser actually used, as the proxy or the request reports it. */
export function requestPublicHost(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const host = forwarded?.split(',')[0]?.trim() || new URL(request.url).host
  return host.toLowerCase()
}

export function resolveOAuthOrigin(request: Request, env: OAuthOriginEnv): string {
  const configured = env.dashboardUrl?.trim() || env.appUrl?.trim()
  if (configured) return stripTrailingSlashes(configured)

  const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '')
  return `${proto}://${requestPublicHost(request)}`
}

/**
 * True when the callback will land on the host that is setting the cookies.
 * When this is false the flow is doomed before it starts: the state cookie set
 * now can never be read where `redirect_uri` points. The start route refuses
 * loudly instead of letting the platform discover it ten seconds later.
 */
export function originMatchesRequest(origin: string, request: Request): boolean {
  try {
    return new URL(origin).host.toLowerCase() === requestPublicHost(request)
  } catch {
    return false
  }
}
