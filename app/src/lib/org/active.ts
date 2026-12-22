import 'server-only'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'

import { asRole, type MemberRole, type OrgSummary } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/types/db'

export type { Capability } from '@/lib/org/types'
export type { MemberRole, OrgSummary }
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
  /** the signed-in user — resolved here so a caller never asks Auth twice */
  userId: string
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
 * The org this request is acting as; null when nobody is signed in.
 *
 * Throws only when the user has NO membership at all, which after 0013 means the
 * signup trigger did not run — a real, loud failure rather than a silent empty
 * dashboard.
 */
async function findActiveOrg(supabase: SupabaseClient<Database>): Promise<ActiveOrg | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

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

  return { userId: user.id, orgId: chosen.id, role: chosen.role, org: chosen, orgs }
}

/** The org an action or a route acts as. With nobody signed in it throws `unauthenticated`, which its caller answers. */
export async function getActiveOrg(supabase: SupabaseClient<Database>): Promise<ActiveOrg> {
  const active = await findActiveOrg(supabase)
  if (!active) throw new Error('unauthenticated')
  return active
}

/**
 * The org a page is drawn for. With nobody signed in the page leaves for the sign-in page by itself: Next runs a page
 * beside its layout, so the layout's own redirect does not keep the page's throw from the error tracker (`BUG-42`).
 */
export async function getPageOrg(supabase: SupabaseClient<Database>): Promise<ActiveOrg> {
  return (await findActiveOrg(supabase)) ?? redirect('/login')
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
 * The grants live in `lib/org/types.ts` (`can`, `canInviteAs`, `canRemoveMember`)
 * so the UI and the server read ONE table. Since migration 0017 the tenancy
 * tables — `organizations`, `memberships`, `invitations` — are written by the
 * server only: no policy lets a client role write them, and `invitations` is not
 * readable by one at all. That ended `SEC-37`/`SEC-38`, where 0014's policies
 * let an admin do through PostgREST what `types.ts` reserved for owners.
 *
 * What remains duplicated is the write rule on the org-scoped DATA tables
 * (`can_write_org` / `can_administer_org` in SQL, `can()` here — ISSUES `W-4`):
 * those are written through the user's own client, so the database must keep
 * its copy. `app/src/test/sql/tenancy.test.ts` runs the SQL side for real.
 */
