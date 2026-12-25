import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { doorHeaders } from '@/lib/database/door'
import { databaseHome, getServiceRoleKey } from '@/lib/env'
import type { Database } from '@/types/db'

import { supabaseFetch } from './fetch'

/**
 * Service-role Supabase client — bypasses RLS. SERVER-ONLY.
 *
 * Used exclusively by trusted server code (secrets vault, privileged writes).
 * NEVER import this from a client component: it carries the service-role key,
 * which grants full DB access. It reads non-public env vars, so bundling it into
 * client code would fail the build anyway — the runtime guard below is a second
 * line of defence.
 */
let cached: { readonly of: string; readonly client: SupabaseClient<Database> } | null = null

export function createSupabaseAdminClient(): SupabaseClient<Database> {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseAdminClient must never run in the browser.')
  }
  const home = databaseHome()
  const serviceKey = getServiceRoleKey()
  // kept by address and keys, so an isolate that lives through a change of home never writes to the one it left
  const of = JSON.stringify([home.url, serviceKey, home.doorKey])
  if (cached?.of === of) return cached.client

  const client = createClient<Database>(home.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: supabaseFetch, headers: doorHeaders(home) },
  })
  cached = { of, client }
  return client
}
