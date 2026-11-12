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

export async function POST(request: NextRequest) {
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
  try {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  } catch {
    // Ignore upstream signOut errors
  }

  const base = dashboardUrl() || request.nextUrl.origin
  const response = NextResponse.redirect(new URL('/login', base), 302)
  await clearAuthCookies(response, request)
  return response
}
