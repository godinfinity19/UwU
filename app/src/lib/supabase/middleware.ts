import { createServerClient } from '@supabase/ssr'
import type { NextRequest, NextResponse } from 'next/server'
import { databaseFetch, doorHeaders } from '@/lib/database/door'
import { databaseHome } from '@/lib/env'
import { continueWith, type ForwardedHeaders } from '@/lib/net/forward'
import { within } from '@/lib/net/within'
import type { Database } from '@/types/db'

import { sessionCookieOptions } from './session-cookie'

/**
 * How long a page waits here for Auth, the library's own tries included. The page behind asks Auth again, with longer
 * to answer (`fetch.ts`), so this is only the wait before it. Cutting a renewal ends no session: Supabase takes a
 * refresh token again when its answer never reached the client (its "User sessions" page, read 2026-12-22).
 */
const SESSION_LIMIT_MS = 5_000

/**
 * Refreshes the Supabase auth session cookie on every request.
 *
 * It intentionally does NOT redirect. Routing/auth enforcement lives in the
 * server-rendered layouts (dashboard → /login when signed out; /login →
 * /overview when signed in), which use the resilient client. Deciding routes
 * here from a possibly-flaky `getUser()` caused redirect loops under intermittent
 * DNS, so the middleware is refresh-only and loop-proof.
 */
export async function updateSession(request: NextRequest, forwarded: ForwardedHeaders = {}): Promise<NextResponse> {
  /* The page reads the request's headers, so a refreshed cookie has to be on
     them — and so do the headers the caller forwards (the CSP nonce). */
  let response = continueWith(request, forwarded)

  const home = databaseHome()

  const supabase = createServerClient<Database>(
    home.url,
    home.anonKey,
    {
      global: { fetch: databaseFetch((input, init) => fetch(input, init)), headers: doorHeaders(home) },
      /**
       * Widen the session cookie to the whole zone so a login on the apex is
       * readable on dashboard.uwumat9.com. Without a Domain the cookie is
       * host-only and the split dead-ends every signup.
       *
       * COOKIE_DOMAIN MUST be unset in local dev: a '.uwumat9.com' cookie is not
       * settable from localhost, and every local login would fail silently.
       *
       * The other supabase client reads the SAME `sessionCookieOptions()` — if the
       * middleware wrote a cookie under a different Domain or name than the server
       * client reads, the session would refresh into a cookie nobody can see.
       */
      cookieOptions: sessionCookieOptions(),
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = continueWith(request, forwarded)
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          )
          /* A response that sets a session cookie must never be cached by the CDN,
             or one person's refreshed token is served to the next visitor.
             `@supabase/ssr` (≥ 0.10) hands over the headers that say so —
             `Cache-Control: private, no-store…`, `Expires: 0`, `Pragma: no-cache`. */
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value))
        },
      },
    },
  )

  // Touch the session so an expired access token gets refreshed into the cookie.
  await within(SESSION_LIMIT_MS, () => supabase.auth.getUser())

  return response
}
