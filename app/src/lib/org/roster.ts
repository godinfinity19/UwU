import 'server-only'

import { invitationProblem, senderMayStill } from '@/lib/org/invitations'
import { asRole, can, canInviteAs, type MemberRole } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

/**
 * The roster of one organization: who is in it, and who has been asked.
 *
 * ## Why this is not read from `view.data.members`
 *
 * That list comes from `loadStudioData`, which reads `profiles` filtered by
 * `org_id`. Before migration 0013 that WAS the roster, because a profile's
 * `org_id` was the tenancy. It is not any more: `memberships` decides who may
 * act inside an org, and `profiles.org_id` degraded to "the user's default
 * workspace". A person invited into a second agency has a membership there and a
 * profile pointing somewhere else entirely — so reading profiles would show them
 * in the wrong team and hide them from the right one.
 *
 * ## No PostgREST embeds
 *
 * Two plain queries joined in JS, for the same reason `listMemberships` gives at
 * length: an embed couples the query to the shape of the schema's CONSTRAINTS,
 * and 0013 shipped a duplicate foreign key that made every embed between these
 * two tables fail at runtime with `PGRST201`. Three round trips against one
 * Postgres cannot be broken by a constraint somebody adds next month.
 */

export type RosterMember = {
  userId: string
  /** `null` when the profile row is missing — the page says so in the reader's language */
  name: string | null
  email: string
  handle: string | null
  avatarUrl: string | null
  role: MemberRole
  joinedAt: string | null
}

/** The parts of a roster that could not be read. */
export type RosterUnread = { readonly names: boolean; readonly invites: boolean }

export type PendingInvite = {
  id: string
  email: string
  role: MemberRole
  /**
   * The link's secret — only for a viewer who could have created this
   * invitation (`canInviteAs`), `null` for everyone else. The token IS the
   * capability to join with its role: sent to every member's browser, it let a
   * viewer redeem an owner invitation with a second account (ISSUES `SEC-37`).
   */
  token: string | null
  expiresAt: string
  createdAt: string
}

/**
 * The roster as `viewerRole` may see it. Everyone sees the members; only a role
 * that can invite sees the pending invitations (an invitee's address is not a
 * viewer's business), and even then a link only where `canInviteAs` says so.
 * `pendingCount` is the number every role may know, null where it was not read.
 * A read that failed after the members' own is marked in `unread`, so the page
 * never draws nameless people, or no invitations, as if that were so.
 */
export async function loadRoster(
  orgId: string,
  viewerRole: MemberRole,
): Promise<{ members: RosterMember[]; invites: PendingInvite[]; pendingCount: number | null; unread: RosterUnread }> {
  const db = createSupabaseAdminClient()

  const [mRes, iRes] = await Promise.all([
    db
      .from('memberships')
      .select('user_id, role, created_at')
      .eq('org_id', orgId)
      .order('created_at', { ascending: true }),
    db
      .from('invitations')
      .select('id, email, role, token, invited_by, expires_at, created_at')
      .eq('org_id', orgId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  ])

  if (mRes.error) throw mRes.error

  const rows = (mRes.data ?? []) as { user_id: string; role: string | null; created_at: string | null }[]

  const profiles = rows.length
    ? await db
        .from('profiles')
        .select('user_id, display_name, full_name, handle, email, avatar_url')
        .in(
          'user_id',
          rows.map((r) => r.user_id),
        )
    : { data: [], error: null }
  for (const [what, error] of [['profiles', profiles.error], ['invitations', iRes.error]] as const) {
    if (error) console.warn(`[team] reading ${what} failed: ${error.code ?? ''} ${error.message}`)
  }

  type P = {
    user_id: string
    display_name: string | null
    full_name: string | null
    handle: string | null
    email: string | null
    avatar_url: string | null
  }
  const byUser = new Map(((profiles.data ?? []) as P[]).map((p) => [p.user_id, p]))

  const members: RosterMember[] = rows.map((r) => {
    const p = byUser.get(r.user_id)
    return {
      userId: r.user_id,
      /* A membership can outlive its profile row only if something deleted the
         profile without deleting the auth user. Rather than drop the person —
         which would silently shrink a team roster, the one list where a missing
         name is itself the news — they are shown with the gap stated. */
      name: p?.full_name?.trim() || p?.display_name?.trim() || null,
      email: p?.email ?? '',
      handle: p?.handle ?? null,
      avatarUrl: p?.avatar_url ?? null,
      role: asRole(r.role),
      joinedAt: r.created_at,
    }
  })

  const now = new Date()
  const roleOf = new Map<string | null, string | null>(rows.map((r) => [r.user_id, r.role]))
  const invites: PendingInvite[] = (
    (iRes.data ?? []) as {
      id: string
      email: string
      role: string | null
      token: string
      invited_by: string | null
      expires_at: string
      created_at: string
    }[]
  )
    // the door's own rule (`checkInvitation`): a link it would refuse is not offered
    .filter(
      (i) =>
        !invitationProblem({ accepted_at: null, revoked_at: null, expires_at: i.expires_at }, now) &&
        senderMayStill(roleOf.get(i.invited_by), i.role ?? 'member'),
    )
    .map((i) => ({
      id: i.id,
      email: i.email,
      role: asRole(i.role),
      token: canInviteAs(viewerRole, asRole(i.role)) ? i.token : null,
      expiresAt: i.expires_at,
      createdAt: i.created_at,
    }))

  return {
    members,
    invites: can(viewerRole, 'org.invite') ? invites : [],
    pendingCount: iRes.error ? null : invites.length,
    unread: { names: profiles.error !== null, invites: iRes.error !== null },
  }
}
