import { NextResponse, type NextRequest } from 'next/server'
import { isSupabaseConfigured } from '@/lib/env'
import { updateSession } from '@/lib/supabase/middleware'

/**
 * The dashboard host owns the dashboard; the apex owns the public landing page.
 *
 * Detection is by host PREFIX rather than an env var on purpose. The apex is not
 * served by this app yet — it is still Cloudflare Pages — so a rule keyed on a
 * configured apex hostname would have nothing to compare against today, and
 * `localhost` has to keep serving the landing page for local work. "Is this the
 * dashboard host?" is the one question that answers correctly on every surface
 * this app currently runs on, and it stays correct once the apex moves here.
 *
 * Only the ROOT path is redirected. Every other path is left exactly as it was —
 * in particular `/auth/<platform>/callback`, whose five URLs are registered in
 * five external developer consoles and must never be rewritten or redirected.
 */
function isDashboardHost(request: NextRequest): boolean {
  const host = request.headers.get('host')?.toLowerCase() ?? ''
  return host.startsWith('dashboard.')
}

export async function middleware(request: NextRequest) {
  // The dashboard host has no landing page: its root is the overview.
  // `(dashboard)/layout.tsx` still gates on the session, so a signed-out visitor
  // continues on to /login from there — this redirect does not grant anything.
  if (request.nextUrl.pathname === '/' && isDashboardHost(request)) {
    return NextResponse.redirect(new URL('/overview', request.url), 302)
  }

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

export const config = {
  // Run on everything except static assets and image files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
