import { createServerClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { doorHeaders } from '@/lib/database/door'
import { databaseHome } from '@/lib/env'
import type { Database } from '@/types/db'

import { supabaseFetch } from './fetch'
import { SESSION_COOKIE_OPTIONS } from './session-cookie'

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Uses the anon key + the user's session cookies → RLS applies (Constitution §8).
 * Sends over `supabaseFetch`: a read is asked again after a network failure, a
 * write once (ADR-193). The browser only ever talks to this server.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies()
  const home = databaseHome()

  return createServerClient<Database>(home.url, home.anonKey, {
    global: { fetch: supabaseFetch, headers: doorHeaders(home) },
    // The middleware's own (`middleware.ts`), so the two writers of this cookie cannot disagree about it.
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        // In Server Components cookie writes throw; the middleware refreshes the
        // session instead, so we can safely ignore that case. The no-cache headers
        // `@supabase/ssr` passes as a second argument are applied there too: a
        // Server Component cannot set response headers.
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options)
          })
        } catch {
          /* called from a Server Component — safe to ignore */
        }
      },
    },
  })
}
