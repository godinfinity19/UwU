import { createBrowserClient } from '@supabase/ssr'
import { getClientEnv } from '@/lib/env'
import type { Database } from '@/types/db'

/** Supabase client for Client Components (browser). Anon key only. */
export function createSupabaseBrowserClient() {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getClientEnv()
  return createBrowserClient<Database>(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY)
}
