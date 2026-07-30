import type { SupabaseClient } from '@supabase/supabase-js'

import { getActiveOrgId } from '@/lib/org/active'
import type { Database } from '@/types/db'

type Client = SupabaseClient<Database>

/**
 * The org this request is acting as.
 *
 * ## Why this is now a two-line delegation
 *
 * It used to be the real implementation: read the signed-in user, read their
 * `profiles.org_id`, return it. That was correct while `profiles.user_id` was
 * UNIQUE and a person could belong to exactly one org — the org was a *fact*
 * about the user, so deriving it was sound.
 *
 * Migration 0013 makes it a *choice*. `memberships` lets one login act inside
 * several agencies, so the answer now depends on which one the browser has
 * selected — and a selection is user input.
 *
 * Rather than edit eleven call sites (two Server Components, six Server Action
 * files, three route handlers) and hope none was missed, the function they all
 * already call was pointed at the new resolver. **One seam, one place to audit.**
 * If `getActiveOrg` ever stops validating membership, every caller becomes
 * vulnerable at the same moment — which is the property that makes a single
 * choke point worth having, because it is also a single place to fix.
 *
 * The `supabase` parameter is kept for source compatibility and is deliberately
 * unused: the resolver builds its own trusted client, since deriving an
 * authorisation list through a client whose visibility is defined by that same
 * authorisation is circular.
 *
 * @deprecated Prefer `getActiveOrg()` from `@/lib/org/active` in new code — it
 * returns the caller's role and org list too, which almost every caller wants.
 */
export async function getOrgId(supabase: Client): Promise<string> {
  return getActiveOrgId(supabase)
}
