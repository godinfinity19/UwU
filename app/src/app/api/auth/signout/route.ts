import { NextResponse, type NextRequest } from 'next/server'

import { DASHBOARD_COOKIE, TAKEN_BACK } from '@/lib/auth/dashboard-cookies'
import { ORG_COOKIE } from '@/lib/org/active'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { isSessionCookie } from '@/lib/supabase/session-cookie'
import { dashboardUrl } from '@/lib/urls'

/** Clears the session, its parts and the open organisation, whatever the database answered to the sign-out. */
function clearAuthCookies(response: NextResponse, request: NextRequest): void {
  for (const { name } of request.cookies.getAll()) {
    if (isSessionCookie(name) || name === ORG_COOKIE) response.cookies.set(name, '', { ...DASHBOARD_COOKIE, ...TAKEN_BACK })
  }
}

/**
 * A sign-out a link or a form on another site started signs nobody out (logout CSRF, ISSUES SEC-51): Supabase's
 * `signOut` ends the session on every device, and GET answers a plain link. The browser says where a request came
 * from in `Sec-Fetch-Site`; our own pages send `same-origin` (the dashboard) or `same-site` (the site), a typed
 * address `none`. A browser that sends no such header is let through, as before.
 */
function fromAnotherSite(request: NextRequest): boolean {
  return request.headers.get('sec-fetch-site') === 'cross-site'
}

export async function POST(request: NextRequest) {
  if (fromAnotherSite(request)) return NextResponse.json({ ok: false }, { status: 403 })
  try {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  } catch {
    // Ignore upstream signOut errors; cookie clearing below still terminates session
  }

  const target = `${dashboardUrl() || ''}/login`
  const response = NextResponse.json({ ok: true, redirectTo: target })
  clearAuthCookies(response, request)
  return response
}

export async function GET(request: NextRequest) {
  const base = dashboardUrl() || request.nextUrl.origin
  if (fromAnotherSite(request)) return NextResponse.redirect(new URL('/overview', base), 302)
  try {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  } catch {
    // Ignore upstream signOut errors
  }

  const response = NextResponse.redirect(new URL('/login', base), 302)
  clearAuthCookies(response, request)
  return response
}
