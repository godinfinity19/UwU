import { getActiveOrg } from '@/lib/org/active'
import { loadRoster } from '@/lib/org/roster'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { TeamClient } from '@/app/(dashboard)/team/team-client'
import { PageHeader } from '@/components/shell/PageHeader'

export const dynamic = 'force-dynamic'

/**
 * The team — the ACTIVE organization's roster, and who has been invited.
 *
 * ## What changed, and why this page had to be rewritten rather than edited
 *
 * It used to render `view.data.members`, which is `profiles` filtered by
 * `org_id`. That was the roster while a profile's `org_id` WAS the tenancy.
 * Migration 0013 ended that: `memberships` decides who may act inside an
 * organization, and `profiles.org_id` degraded to "this user's default
 * workspace". Somebody invited into a second agency has a membership there and
 * a profile pointing elsewhere — the old query would have listed them in the
 * wrong team and hidden them from the right one.
 *
 * ## The security notice this page used to carry is now FALSE, and is removed
 *
 * It warned, correctly at the time, that `handle_new_user()` put every new
 * signup into the same organization as an `owner` — so anyone who found the
 * signup page took full ownership of the owner's data. 0013 rewrote that trigger
 * to provision a fresh organization per account. Leaving the warning up would be
 * its own kind of dishonesty: a product that cries wolf about a hole it has
 * already closed teaches its reader to skip the next warning too.
 *
 * What replaces it is the caveat that IS still true, stated with the same
 * prominence — see `TeamClient`.
 */
export default async function TeamPage() {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase)
  const { members, invites } = await loadRoster(active.orgId)

  const {
    data: { user },
  } = await supabase.auth.getUser()

  return (
    <>
      <PageHeader
        title="Team"
        lede={`Who can work inside "${active.org.name}", and with what role.`}
      />

      <TeamClient
        org={active.org}
        myRole={active.role}
        myUserId={user?.id ?? ''}
        members={members}
        invites={invites}
      />
    </>
  )
}
