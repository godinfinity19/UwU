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

  /**
   * THREE PLAIN QUERIES, AND NO POSTGREST EMBED — deliberately.
   *
   * This began as one query with an embedded resource
   * (`select('…, organizations ( … )')`) and it took the whole dashboard down
   * with `PGRST201: Could not embed because more than one relationship was found`.
   *
   * The cause was mine, in migration 0013: `memberships.org_id` declared its own
   * `references public.organizations (id)` inline, and then the loop that adds
   * `<table>_org_fk` to every table carrying an `org_id` column added a SECOND
   * one — because `memberships` carries an `org_id` column too, and the loop only
   * excluded `organizations` itself. Two foreign keys between the same pair of
   * tables is valid SQL and completely ambiguous to PostgREST's relationship
   * detector, so every embed between them failed.
   *
   * Migration 0014 drops the duplicates. This code does not go back to an embed
   * afterwards, and that is the lesson worth keeping: an embed silently couples
   * a query to the SHAPE OF THE SCHEMA'S CONSTRAINTS, not just to its data. Any
   * future migration that adds a second path between two tables breaks it, at
   * runtime, in production, with an error message about cardinality rather than
   * about the migration that caused it. Three round trips against one Postgres
   * instance is a trade worth making for a query that runs once per request and
   * cannot be broken by a constraint someone adds later.
   */
  const { data, error } = await db
    .from('memberships')
    .select('org_id, role, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw error

  const rows = (data ?? []) as unknown as MembershipRow[]
  if (rows.length === 0) return []

  const orgIds = rows.map((r) => r.org_id)

  const [orgsRes, peersRes] = await Promise.all([
    db.from('organizations').select('id, name, slug, avatar_url').in('id', orgIds),
    /* one query for every count rather than a count per org: the switcher shows
       them all at once, so N orgs would otherwise be N round trips */
    db.from('memberships').select('org_id').in('org_id', orgIds),
  ])

  if (orgsRes.error) throw orgsRes.error

  const orgById = new Map(
    ((orgsRes.data ?? []) as { id: string; name: string | null; slug: string | null; avatar_url: string | null }[]).map(
      (o) => [o.id, o],
    ),
  )

  const counts = new Map<string, number>()
  for (const p of (peersRes.data ?? []) as { org_id: string }[]) {
    counts.set(p.org_id, (counts.get(p.org_id) ?? 0) + 1)
  }

  /* A membership whose organization row is missing is dropped rather than
     rendered as a nameless workspace — after 0013's foreign key that state is
     unreachable, and inventing a label for it would hide a real inconsistency. */
  return rows
    .filter((r) => orgById.has(r.org_id))
    .map((r) => {
      const org = orgById.get(r.org_id)
      const rawName = org?.name?.trim()
      return {
        id: r.org_id,
        name: !rawName || rawName === 'مصنع الريلز' ? 'UwUMat9' : rawName,
        slug: org?.slug ?? '',
        avatarUrl: org?.avatar_url ?? null,
        role: asRole(r.role),
        memberCount: counts.get(r.org_id) ?? 1,
      }
    })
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

  const requested = (await cookies()).get(ORG_COOKIE)?.value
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
 * **Migration 0014 is applied, so these are no longer the only level.** Every
 * org-scoped table now carries `for insert/update/delete` policies gated on
 * `can_write_org(org_id)`, and the org, its memberships and its invitations on
 * `can_administer_org(id)`. A viewer holding the anon key is refused by Postgres,
 * not merely by a hidden button.
 *
 * ⚠️ What that leaves is a **duplication**, not a hole: the same rule is written
 * twice — here in TypeScript and there in SQL. They must be changed together. The
 * blanket `authenticated` grants from `0002` are deliberately still in place and
 * are NOT the gap they look like: a grant is all-or-nothing per table and only
 * decides which tables you may *attempt*, while the policies decide which rows
 * and how. Revoking them would break every Server Action that writes through the
 * user's own client without making anything safer.
 */

const NO_PERMISSION_AR = 'You do not have permission to perform this action in this organization.'

/**
 * `null` when the role holds the capability, otherwise the refusal to show.
 *
 * Server Actions return form state rather than throw — a thrown error inside one
 * surfaces as a framework error page, which is the wrong shape for "you are a
 * viewer and this button was not for you". This is the form every mutating
 * action uses; `require_` below is the same check for call sites where throwing
 * IS right. One grant table, one sentence, two shapes.
 */
export function denyReason(role: MemberRole, capability: Capability): string | null {
  return can(role, capability) ? null : NO_PERMISSION_AR
}

/** Throws a message the UI can show verbatim. Server-side use only. */
export function require_(role: MemberRole, capability: Capability): void {
  const reason = denyReason(role, capability)
  if (reason) throw new Error(reason)
}
