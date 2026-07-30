import 'server-only'

import { cookies } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'

import { asRole, can, type Capability, type MemberRole, type OrgSummary } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/types/db'

export type { Capability, MemberRole, OrgSummary }
export { can } from '@/lib/org/types'

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Which organization is this request acting as?
 * ════════════════════════════════════════════════════════════════════════════
 *
 * This module replaces `lib/data/org.ts`'s `getOrgId`, which DERIVED the org from
 * the signed-in user's profile row. Derivation was correct while a user could
 * only ever belong to one org; migration 0013 makes that false, so the org
 * becomes a **selection** — and a selection is user input.
 *
 * ## The security property this file exists to hold
 *
 * `loadStudioData` runs on the **service-role** client (`lib/studio/load.ts`),
 * which bypasses RLS entirely; its isolation is a hand-written `.eq('org_id', …)`.
 * The moment that id comes from a cookie instead of from the user's own profile
 * row, an unchecked value is an IDOR that reads another tenant's clips, posts,
 * tokens and members.
 *
 * So the rule is absolute, and it is why this returns a whole context rather
 * than a bare string:
 *
 *   **The active org is only ever chosen FROM the caller's membership list.**
 *
 * The cookie cannot introduce an org — it can only select among orgs the
 * database already says this user belongs to. An unknown, revoked or malformed
 * value falls back to the default instead of failing, because a stale cookie is
 * an ordinary event (an invitation was revoked; the tab was open for a week) and
 * should not lock somebody out of their own workspace.
 *
 * That also makes the zone-wide cookie safe. `COOKIE_DOMAIN` is `.uwumat9.com`
 * so the session survives the apex → dashboard hop, which means **any subdomain
 * can write this cookie**. It is not signed, and it does not need to be: it is
 * an index into a server-side list, not a claim.
 */

export const ORG_COOKIE = 'rf_org'

export type ActiveOrg = {
  orgId: string
  role: MemberRole
  org: OrgSummary
  /** every org this user may act as, oldest first — the switcher's whole list */
  orgs: OrgSummary[]
}

type MembershipRow = {
  org_id: string
  role: string | null
  created_at: string | null
  organizations: {
    id: string
    name: string | null
    slug: string | null
    avatar_url: string | null
  } | null
}

/**
 * Every org the user is a member of, with the org's own row joined in.
 *
 * Read with the **service-role** client on purpose. The membership policy from
 * 0013 would let the user read this themselves, but this list is the thing that
 * *authorises* the rest of the request — deriving an authorisation list through
 * a client whose visibility is itself defined by that authorisation is circular,
 * and it breaks the moment someone tightens a policy. One trusted read, then
 * every decision is made against it in code.
 */
export async function listMemberships(userId: string): Promise<OrgSummary[]> {
  const db = createSupabaseAdminClient()

  const { data, error } = await db
    .from('memberships')
    .select('org_id, role, created_at, organizations ( id, name, slug, avatar_url )')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw error

  const rows = (data ?? []) as unknown as MembershipRow[]
  const withOrg = rows.filter((r) => r.organizations !== null)
  if (withOrg.length === 0) return []

  /* One extra round trip for the member counts rather than a count per org: the
     switcher shows every org at once, so N orgs would otherwise be N queries. */
  const counts = new Map<string, number>()
  const { data: peers } = await db
    .from('memberships')
    .select('org_id')
    .in(
      'org_id',
      withOrg.map((r) => r.org_id),
    )
  for (const p of (peers ?? []) as { org_id: string }[]) {
    counts.set(p.org_id, (counts.get(p.org_id) ?? 0) + 1)
  }

  return withOrg.map((r) => ({
    id: r.org_id,
    name: r.organizations?.name?.trim() || 'مساحة عمل',
    slug: r.organizations?.slug ?? '',
    avatarUrl: r.organizations?.avatar_url ?? null,
    role: asRole(r.role),
    memberCount: counts.get(r.org_id) ?? 1,
  }))
}

/**
 * Resolve the org this request is acting as.
 *
 * Throws only when the user has NO membership at all, which after 0013 means the
 * signup trigger did not run — a real, loud failure rather than a silent empty
 * dashboard.
 */
export async function getActiveOrg(
  supabase: SupabaseClient<Database>,
): Promise<ActiveOrg> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthenticated')

  const orgs = await listMemberships(user.id)

  /* The default is the OLDEST membership — `listMemberships` orders by
     `created_at` — which for every account that predates 0013 is the org they
     were already in, so the switcher arrives without moving anyone. */
  const fallback = orgs[0]
  if (!fallback) {
    throw new Error(`no organization for user ${user.id} — did handle_new_user run?`)
  }

  const requested = cookies().get(ORG_COOKIE)?.value
  // THE GATE. `find` over the membership list, never `requested` itself.
  const chosen = orgs.find((o) => o.id === requested) ?? fallback

  return { orgId: chosen.id, role: chosen.role, org: chosen, orgs }
}

/**
 * The id alone, for the ~15 server call sites that only ever wanted a string.
 *
 * Kept deliberately as a thin wrapper rather than letting those call sites read
 * the cookie themselves: one gate, one place to audit. If this ever stops
 * validating membership, every caller becomes vulnerable at once — which is the
 * property that makes a single seam worth having.
 */
export async function getActiveOrgId(supabase: SupabaseClient<Database>): Promise<string> {
  return (await getActiveOrg(supabase)).orgId
}

/* ── permissions ─────────────────────────────────────────────────────────────
 *
 * The grants themselves live in `lib/org/types.ts` so the UI and the server read
 * ONE table: the UI hides what you cannot do, the server refuses it, and neither
 * can drift from the other.
 *
 * ⚠️ **These are application-level checks, and today they are the ONLY level.**
 * `0002_rls.sql` still grants `authenticated` full DML on every table, so the
 * database will happily execute a write this table forbids. Migration 0014
 * revokes that and adds role-aware policies. Until it lands, a determined member
 * with the anon key can bypass every rule here — which is exactly the honesty
 * the team pages already carry about `profiles.role`, and it must not be quietly
 * dropped now that the roles have become real-looking.
 */

/** Throws a message the UI can show verbatim. Server-side use only. */
export function require_(role: MemberRole, capability: Capability): void {
  if (!can(role, capability)) {
    throw new Error('لا تملك صلاحية تنفيذ هذا الإجراء داخل هذه المؤسسة.')
  }
}
