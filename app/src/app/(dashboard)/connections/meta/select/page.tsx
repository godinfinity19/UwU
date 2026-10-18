import { redirect } from 'next/navigation'

import { PageHeader } from '@/components/shell/PageHeader'
import { listPendingMetaPages } from '@/lib/oauth/meta-pages'
import { denyReason, getActiveOrg } from '@/lib/org/active'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { MetaPagePicker } from './page-picker'

/**
 * The step between "signed in with Facebook" and "connected".
 *
 * Reachable only while a pending selection exists — the callback parks a
 * long-lived user token and sends the person here, and committing a choice
 * deletes it. Arriving with nothing pending means the flow is already finished
 * (or was never started), so this bounces rather than rendering an empty screen
 * that looks broken.
 */
export const dynamic = 'force-dynamic'

export default async function MetaSelectPage(): Promise<JSX.Element> {
  const supabase = createSupabaseServerClient()
  const { orgId, role } = await getActiveOrg(supabase)

  // Connecting a platform is settings-level. The actions refuse again on their
  // own — this only avoids rendering a screen whose every button would fail.
  if (denyReason(role, 'settings.write')) redirect('/connections')

  const pending = await listPendingMetaPages(orgId)
  if (pending.state === 'none') redirect('/connections')

  return (
    <>
      <PageHeader
        title="Select the Facebook Page to Publish From"
        lede="Your account manages multiple Pages. Choose one — its linked professional Instagram account will be connected automatically."
      />

      {pending.state === 'error' ? (
        <section className="card p-6">
          <p className="text-sm leading-relaxed text-danger">{pending.reason}</p>
        </section>
      ) : (
        <MetaPagePicker pages={pending.pages} />
      )}
    </>
  )
}
