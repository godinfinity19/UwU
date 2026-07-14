import { createServerClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { getClientEnv } from '@/lib/env'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import type { Database } from '@/types/db'

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Uses the anon key + the user's session cookies → RLS applies (Constitution §8).
 * Runs over the resilient fetch (forced DNS + retry) so the app keeps working
 * even when the host's DNS is flaky — the browser only ever talks to this server.
 */
export function createSupabaseServerClient(): SupabaseClient<Database> {
  const cookieStore = cookies()
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getClientEnv()

  return createServerClient<Database>(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: { fetch: resilientFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        // In Server Components cookie writes throw; the middleware refreshes the
        // session instead, so we can safely ignore that case.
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
