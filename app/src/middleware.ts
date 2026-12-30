import { NextResponse, type NextRequest } from 'next/server'
import { retireZoneCookies } from '@/lib/auth/retired-cookies'
import { databasePhase, isProduction, isSupabaseConfigured } from '@/lib/env'
import { contentSecurityPolicy, createNonce, NONCE_HEADER } from '@/lib/net/csp'
import { continueWith, type ForwardedHeaders } from '@/lib/net/forward'
import { UNINDEXED, isUnindexed } from '@/lib/seo/crawlers'
import { APEX_ALLOWED, MARKETING_ONLY_PATHS, isDashboardHostName } from '@/lib/site-paths'
import { appUrl, dashboardUrl } from '@/lib/urls'
import { updateSession } from '@/lib/supabase/middleware'

/**
 * Two hosts, one app, one container.
 *
 * The apex serves the public site, the landing and the company and legal pages,
 * and its crawler files. `dashboard.` serves the dashboard and everything a
 * session is opened, read or ended with: the sign-in pages, the link in a mail,
 * an invitation, sign-out. The session's cookie belongs to that host alone
 * (`lib/supabase/session-cookie.ts`), so the apex neither reads nor renews one,
 * and what is asked of the wrong host is sent to the right one.
 *
 * Host is matched by the `dashboard.` PREFIX (`isDashboardHostName`) rather
 * than a configured hostname: `localhost` has to keep serving both halves for
 * local work.
 *
 * Which paths belong to which host is data, kept in `lib/site-paths.ts` and
 * tested against the `app/(site)/` folder.
 */

/**
 * Every OAuth callback under `/auth/<name>/callback` is registered in an
 * external developer console: the publishing platforms' and Google's sign-in
 * (`/auth/google/callback`, which a signed-out visitor reaches, INF-30).
 * Redirecting or rewriting one breaks live publishing or signing in, and needs
 * re-approval to fix. They are exempt on EVERY host, checked before anything
 * else, and `/auth/callback` (Supabase's own, no platform segment) is
 * deliberately not caught by this: it opens a session, so it is the
 * dashboard's.
 */
function isPlatformCallback(pathname: string): boolean {
  return /^\/auth\/[^/]+\/callback/.test(pathname)
}

async function refresh(request: NextRequest, forwarded: ForwardedHeaders): Promise<NextResponse> {
  // Degrade gracefully: if Supabase isn't configured yet, let pages render so the
  // owner sees a clear setup message instead of a hard crash.
  // While the data moves (`lib/database/pause.ts`) no session is renewed: the
  // new token would be written where the last copy no longer looks.
  if (!isSupabaseConfigured() || databasePhase() === 'moving') {
    return continueWith(request, forwarded)
  }
  try {
    return await updateSession(request, forwarded)
  } catch {
    // Transient network/DNS blip talking to Supabase from the edge runtime, or no answer in the time a page waits.
    // Fail open — the (server-rendered) dashboard layout re-checks auth with the
    // resilient client, so unauthenticated users are still redirected there.
    return continueWith(request, forwarded)
  }
}

/**
 * Every response leaves with this request's Content Security Policy; the page
 * behind it learns the nonce from the same policy on its request (ISSUES
 * `SEC-7`, `lib/net/csp.ts`). A response no index should keep — any host that
 * is not the site's own, an invitation — says so in a header
 * (`lib/seo/crawlers.ts`).
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const nonce = createNonce()
  const policy = contentSecurityPolicy({ nonce, isDev: !isProduction() })
  const response = await route(request, { [NONCE_HEADER]: nonce, 'content-security-policy': policy })
  response.headers.set('Content-Security-Policy', policy)
  if (isUnindexed(request.headers.get('host') ?? '', request.nextUrl.pathname)) {
    response.headers.set('X-Robots-Tag', UNINDEXED)
  }
  retireZoneCookies(request, response)
  return response
}

async function route(request: NextRequest, forwarded: ForwardedHeaders): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  const host = request.headers.get('host')?.toLowerCase() ?? ''

  if (host.startsWith('www.')) {
    const bareHost = host.slice(4)
    return NextResponse.redirect(
      new URL(pathname + request.nextUrl.search, `https://${bareHost}`),
      301,
    )
  }

  if (isPlatformCallback(pathname)) return refresh(request, forwarded)

  const onDashboard = isDashboardHostName(host)

  if (onDashboard) {
    // The dashboard host has no landing page: its root is the overview. The
    // redirect grants nothing — (dashboard)/layout.tsx still gates on the
    // session, so a signed-out visitor carries on to /login from there.
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/overview', request.url), 302)
    }
    // Marketing/company pages (and the sitemap that lists them) belong on uwumat9.com, never on dashboard.uwumat9.com.
    if (MARKETING_ONLY_PATHS.has(pathname)) {
      const appHost = appUrl() || `https://${host.replace(/^dashboard\./, '')}`
      return NextResponse.redirect(
        new URL(pathname + request.nextUrl.search, appHost),
        302,
      )
    }
    return refresh(request, forwarded)
  }

  // With no DASHBOARD_URL (localhost, the development environment) one host serves both halves.
  const dashboardHost = dashboardUrl()
  if (!dashboardHost) return refresh(request, forwarded)

  // On the apex: its own paths are answered here, and every other one is the dashboard's.
  if (APEX_ALLOWED.has(pathname)) return continueWith(request, forwarded)
  return NextResponse.redirect(new URL(pathname + request.nextUrl.search, dashboardHost), 302)
}

export const config = {
  // Run on everything except static assets, loop videos, and image files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|uwu/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webm)$).*)'],
}
