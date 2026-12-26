import { getPageOrg } from '@/lib/org/active'
import { loadRoster } from '@/lib/org/roster'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { TeamClient } from '@/app/(dashboard)/team/team-client'

export const dynamic = 'force-dynamic'

/**
 * The team — the ACTIVE organization's roster, and who has been invited.
 *
 * The roster comes from `memberships` (migration 0013), not from `profiles`:
 * a person invited into a second agency has a membership there and a profile
 * pointing elsewhere. What reaches the browser is cut to the viewer's role in
 * `loadRoster` — pending invitations and their links only for someone who
 * could have created them (ISSUES `SEC-37`).
 */
export default async function TeamPage() {
  const supabase = await createSupabaseServerClient()
  const active = await getPageOrg(supabase)
  const roster = await loadRoster(active.orgId, active.role)

  return (
    <TeamClient
      org={active.org}
      myRole={active.role}
      myUserId={active.userId}
      members={roster.members}
      invites={roster.invites}
      pendingCount={roster.pendingCount}
      unread={roster.unread}
    />
  )
}
