import 'server-only'

import { asRole, type MemberRole } from '@/lib/org/types'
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
  name: string
  email: string
  handle: string | null
  avatarUrl: string | null
  role: MemberRole
  joinedAt: string | null
}

export type PendingInvite = {
  id: string
  email: string
  role: MemberRole
  token: string
  expiresAt: string
  createdAt: string
}

export async function loadRoster(orgId: string): Promise<{
  members: RosterMember[]
  invites: PendingInvite[]
}> {
  const db = createSupabaseAdminClient()

  const [mRes, iRes] = await Promise.all([
    db
      .from('memberships')
      .select('user_id, role, created_at')
      .eq('org_id', orgId)
      .order('created_at', { ascending: true }),
    db
      .from('invitations')
      .select('id, email, role, token, expires_at, created_at')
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
      name: p?.full_name?.trim() || p?.display_name?.trim() || 'Member without profile',
      email: p?.email ?? '',
      handle: p?.handle ?? null,
      avatarUrl: p?.avatar_url ?? null,
      role: asRole(r.role),
      joinedAt: r.created_at,
    }
  })

  const invites: PendingInvite[] = (
    (iRes.data ?? []) as {
      id: string
      email: string
      role: string | null
      token: string
      expires_at: string
      created_at: string
    }[]
  ).map((i) => ({
    id: i.id,
    email: i.email,
    role: asRole(i.role),
    token: i.token,
    expiresAt: i.expires_at,
    createdAt: i.created_at,
  }))

  return { members, invites }
}
