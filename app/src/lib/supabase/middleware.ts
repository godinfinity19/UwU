import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getClientEnv } from '@/lib/env'
import type { Database } from '@/types/db'

/**
 * Refreshes the Supabase auth session cookie on every request.
 *
 * It intentionally does NOT redirect. Routing/auth enforcement lives in the
 * server-rendered layouts (dashboard → /login when signed out; /login →
 * /overview when signed in), which use the resilient client. Deciding routes
 * here from a possibly-flaky `getUser()` caused redirect loops under intermittent
 * DNS, so the middleware is refresh-only and loop-proof.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request })

  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getClientEnv()

  const supabase = createServerClient<Database>(
    NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      /**
       * Widen the session cookie to the whole zone so a login on the apex is
       * readable on dashboard.uwumat9.com. Without a Domain the cookie is
       * host-only and the split dead-ends every signup.
       *
       * COOKIE_DOMAIN MUST be unset in local dev: a '.uwumat9.com' cookie is not
       * settable from localhost, and every local login would fail silently.
       *
       * These options are duplicated verbatim in the other supabase client. They
       * have to agree — if the middleware writes a cookie under a different
       * Domain than the server client reads, the session refreshes into a cookie
       * nobody can see.
       */
      cookieOptions: {
        domain: process.env.COOKIE_DOMAIN?.trim() || undefined,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
      },
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  // Touch the session so an expired access token gets refreshed into the cookie.
  await supabase.auth.getUser()

  return response
}
