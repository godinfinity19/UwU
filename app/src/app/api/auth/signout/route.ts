import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'

function clearAuthCookies(response: NextResponse, request: NextRequest) {
  const cookieStore = cookies()
  const allCookies = cookieStore.getAll()
  const host = request.headers.get('host')?.toLowerCase() ?? ''
  const isLocal = host.includes('localhost') || host.startsWith('127.0.0.1')
  const configuredDomain = process.env.COOKIE_DOMAIN?.trim()
  const zoneDomain = !isLocal ? configuredDomain || '.uwumat9.com' : undefined
  const secure = process.env.NODE_ENV === 'production' && !isLocal

  for (const c of allCookies) {
    if (c.name.startsWith('sb-') || c.name === 'uwu_active_org') {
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
    const supabase = createSupabaseServerClient()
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
  try {
    const supabase = createSupabaseServerClient()
    await supabase.auth.signOut()
  } catch {
    // Ignore upstream signOut errors
  }

  const base = dashboardUrl() || request.nextUrl.origin
  const response = NextResponse.redirect(new URL('/login', base), 302)
  clearAuthCookies(response, request)
  return response
}
