import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { cookieDomain, isProduction } from '@/lib/env'
import { ORG_COOKIE } from '@/lib/org/active'
import { dashboardUrl } from '@/lib/urls'

async function clearAuthCookies(response: NextResponse, request: NextRequest): Promise<void> {
  const cookieStore = await cookies()
  const allCookies = cookieStore.getAll()
  const host = request.headers.get('host')?.toLowerCase() ?? ''
  const isLocal = host.includes('localhost') || host.startsWith('127.0.0.1')
  // Only a configured zone: on one host (the development environment) a Domain of production's zone would be
  // refused by the browser, and it would replace the host-only clear above, which is kept by name (ADR-101).
  const zoneDomain = !isLocal ? cookieDomain() : undefined
  const secure = isProduction() && !isLocal

  for (const c of allCookies) {
    if (c.name.startsWith('sb-') || c.name === ORG_COOKIE) {
      // Clear host-only cookie
      response.cookies.set(c.name, '', {
        path: '/',
        maxAge: 0,
        expires: new Date(0),
        sameSite: 'lax',
        secure,
      })
      // Also clear zone-wide cookie if applicable
      if (zoneDomain) {
        response.cookies.set(c.name, '', {
          path: '/',
          domain: zoneDomain,
          maxAge: 0,
          expires: new Date(0),
          sameSite: 'lax',
          secure,
        })
      }
    }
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
  await clearAuthCookies(response, request)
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
  await clearAuthCookies(response, request)
  return response
}
