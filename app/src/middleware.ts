import { NextResponse, type NextRequest } from 'next/server'
import { isSupabaseConfigured } from '@/lib/env'
import { appUrl, dashboardUrl } from '@/lib/urls'
import { updateSession } from '@/lib/supabase/middleware'

/**
 * Two hosts, one app, one container.
 *
 * The apex serves the landing page, auth, and the ten legal/marketing pages.
 * `dashboard.` serves the dashboard. Anything asked of the wrong host is sent to
 * the right one, and the session cookie is widened (see lib/supabase/*) so the
 * hop keeps you signed in.
 *
 * Host is matched by the `dashboard.` PREFIX rather than a configured hostname:
 * `localhost` has to keep serving both halves for local work, and the apex is
 * only just moving onto this app, so there is no stable apex name to compare
 * against. "Is this the dashboard host?" answers correctly on every surface.
 */
const APEX_ALLOWED = new Set([
  '/',
  '/auth/callback',
  '/api/auth/signout',
  '/api/health',
  '/terms',
  '/privacy',
  /* Registered in the Meta app console. `/data-deletion` is the human page a
     reviewer opens; `/api/data-deletion/meta` is the callback Meta POSTs to when
     somebody removes the app. Both are quoted to a third party, so forwarding
     either to another host would break an integration we cannot fix from here. */
  '/data-deletion',
  '/api/data-deletion/meta',
  '/about',
  '/aup',
  '/careers',
  '/contact',
  '/faq',
  '/features',
  '/partners',
  '/pricing',
])

/**
 * Marketing and company pages that belong exclusively on the apex (`uwumat9.com`).
 * If requested on `dashboard.uwumat9.com`, redirect to the apex domain so the
 * dashboard subdomain stays strictly dedicated to authentication and studio work.
 */
const MARKETING_ONLY_PATHS = new Set([
  '/about',
  '/aup',
  '/careers',
  '/contact',
  '/faq',
  '/features',
  '/partners',
  '/pricing',
  '/terms',
  '/privacy',
  '/data-deletion',
])

function isDashboardHost(request: NextRequest): boolean {
  const host = request.headers.get('host')?.toLowerCase() ?? ''
  return host.startsWith('dashboard.')
}

/**
 * The five platform OAuth callbacks are registered in five external developer
 * consoles. Redirecting or rewriting one breaks live publishing on that platform
 * and needs re-approval to fix. They are exempt on EVERY host, checked before
 * anything else, and `/auth/callback` (Supabase's own, no platform segment) is
 * deliberately not caught by this — it is in APEX_ALLOWED instead.
 */
function isPlatformCallback(pathname: string): boolean {
  return /^\/auth\/[^/]+\/callback/.test(pathname)
}

/**
 * An invitation link is handed to somebody who is not in the workspace yet — and
 * is very often opened on whichever host the sender happened to copy. Forwarding
 * it between hosts is harmless (the session cookie is zone-wide) but it must not
 * be treated as a dashboard path that requires a membership to reach.
 */
function isInvite(pathname: string): boolean {
  return pathname.startsWith('/invite/')
}

async function refresh(request: NextRequest): Promise<NextResponse> {
  // Degrade gracefully: if Supabase isn't configured yet, let pages render so the
  // owner sees a clear setup message instead of a hard crash.
  if (!isSupabaseConfigured()) {
    return NextResponse.next()
  }
  try {
    return await updateSession(request)
  } catch {
    // Transient network/DNS blip talking to Supabase from the edge runtime.
    // Fail open — the (server-rendered) dashboard layout re-checks auth with the
    // resilient client, so unauthenticated users are still redirected there.
    return NextResponse.next()
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const host = request.headers.get('host')?.toLowerCase() ?? ''

  if (host.startsWith('www.')) {
    const bareHost = host.slice(4)
    return NextResponse.redirect(
      new URL(pathname + request.nextUrl.search, `https://${bareHost}`),
      301,
    )
  }

  if (isPlatformCallback(pathname)) return refresh(request)

  const onDashboard = isDashboardHost(request)

  if (onDashboard) {
    // The dashboard host has no landing page: its root is the overview. The
    // redirect grants nothing — (dashboard)/layout.tsx still gates on the
    // session, so a signed-out visitor carries on to /login from there.
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/overview', request.url), 302)
    }
    // Marketing/company pages belong on uwumat9.com, never on dashboard.uwumat9.com.
    if (MARKETING_ONLY_PATHS.has(pathname)) {
      const appHost = appUrl() || `https://${host.replace(/^dashboard\./, '')}`
      return NextResponse.redirect(
        new URL(pathname + request.nextUrl.search, appHost),
        302,
      )
    }
    return refresh(request)
  }

  /**
   * On the apex (`uwumat9.com`). Only the company/marketing paths in APEX_ALLOWED
   * belong here; auth routes (`/login`, `/signup`, `/forgot`) and all dashboard
   * paths are forwarded to `dashboard.uwumat9.com`.
   *
   * Guarded by `dashboardHost`: with no DASHBOARD_URL configured (e.g. localhost)
   * there is nowhere separate to forward to, so localhost continues serving both.
   */
  if (!APEX_ALLOWED.has(pathname) && !isInvite(pathname)) {
    const dashboardHost = dashboardUrl()
    if (dashboardHost) {
      const target = new URL(pathname + request.nextUrl.search, dashboardHost)
      return NextResponse.redirect(target, 302)
    }
  }

  return refresh(request)
}

export const config = {
  // Run on everything except static assets, loop videos, and image files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|uwu/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webm)$).*)'],
}
