import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { fail, type Failure } from '@/lib/action-result';
import { getActiveOrg } from '@/lib/org/active';
import { can, type Capability } from '@/lib/org/types';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Database } from '@/types/db';

/**
 * ── Who is asking, and may they ─────────────────────────────────────────────
 *
 * The first step of an action or a route: the caller in their active organization (re-derived from the cookie against
 * their memberships, `getActiveOrg`), and the capability checked on the server — hiding a button hides nothing, a
 * Server Action is a public endpoint. Who they are is read through the person's own client.
 */

export type Session = { readonly supabase: SupabaseClient<Database>; readonly orgId: string; readonly userId: string };

/** The caller in their active org — holding `capability` when one is named; any member otherwise. */
export async function session(capability?: Capability): Promise<Session | Failure> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('err.signIn');
  try {
    const { orgId, role } = await getActiveOrg(supabase);
    if (capability && !can(role, capability)) return fail('err.forbidden');
    return { supabase, orgId, userId: user.id };
  } catch {
    return fail('err.signIn');
  }
}
