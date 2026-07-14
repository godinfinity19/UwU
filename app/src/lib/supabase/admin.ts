import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getClientEnv, getServiceRoleKey } from '@/lib/env'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import type { Database } from '@/types/db'

/**
 * Service-role Supabase client — bypasses RLS. SERVER-ONLY.
 *
 * Used exclusively by trusted server code (secrets vault, privileged writes).
 * NEVER import this from a client component: it carries the service-role key,
 * which grants full DB access. It reads `SUPABASE_SERVICE_ROLE_KEY` (a non-public
 * env var), so bundling it into client code would fail the build anyway — the
 * runtime guard below is a second line of defence.
 */
let cached: SupabaseClient<Database> | null = null

export function createSupabaseAdminClient(): SupabaseClient<Database> {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseAdminClient must never run in the browser.')
  }
  if (cached) return cached

  const { NEXT_PUBLIC_SUPABASE_URL } = getClientEnv()
  cached = createClient<Database>(NEXT_PUBLIC_SUPABASE_URL, getServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: resilientFetch },
  })
  return cached
}
