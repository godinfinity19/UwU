import { redirect } from 'next/navigation'

import { getActiveOrg } from '@/lib/org/active'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { AccountForm } from '@/app/(dashboard)/account/account-form'
import { OrgForm } from '@/app/(dashboard)/account/org-form'
import { PageHeader } from '@/components/shell/PageHeader'

export const dynamic = 'force-dynamic'

/**
 * Account — the PERSON, and the organization they are currently acting inside.
 *
 * ## Why both live on one page
 *
 * Because the pair is the thing that is new, and seeing them together is what
 * teaches the model. Until migration 0013 the product had exactly one identity:
 * `profiles`, pinned to one hardcoded org, with an `avatar_url` column nothing
 * ever wrote. Now there are two, and they answer different questions:
 *
 *   **you**  — a name, a handle, an image. Follows you into every agency.
 *   **the agency** — a name, a slug, an image. Shared by everyone in it.
 *
 * The same person can be an owner in one and a viewer in the next, so the role
 * is a property of the *pair*, never of the person alone. That is why the org
 * block below is titled with the org's own name rather than with "My Organization".
 *
 * `/profile` is a different thing entirely and keeps its name: it is the AI
 * CONTENT profile (tone, audience, cadence) that the generator reads.
 */
export default async function AccountPage() {
  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, full_name, handle, email, avatar_url')
    .eq('user_id', user.id)
    .maybeSingle()

  const active = await getActiveOrg(supabase)

  return (
    <>
      <PageHeader
        title="My Account"
        lede="Your personal identity and the organization workspace you are currently acting within."
      />

      <AccountForm
        fullName={profile?.full_name ?? profile?.display_name ?? ''}
        handle={profile?.handle ?? ''}
        avatarUrl={profile?.avatar_url ?? ''}
        email={profile?.email ?? user.email ?? ''}
      />

      <OrgForm org={active.org} role={active.role} />
    </>
  )
}
