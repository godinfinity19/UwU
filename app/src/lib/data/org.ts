import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/db'

type Client = SupabaseClient<Database>

/** Resolve the current user's org_id (single-tenant v1, but org-scoped from day 1). */
export async function getOrgId(supabase: Client): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthenticated')

  const { data, error } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) throw error
  if (!data?.org_id) throw new Error('no org for current user')
  return data.org_id
}
