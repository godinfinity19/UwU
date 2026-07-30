import { redirect } from 'next/navigation'
import { isSupabaseConfigured } from '@/lib/env'
import { getOrgId } from '@/lib/data/org'
import { loadStudioData } from '@/lib/studio/load'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { DashboardShell } from '@/components/shell/DashboardShell'
import { SetupNotice } from '@/components/setup-notice'

// Dashboard reads live per-request data → always dynamic.
export const dynamic = 'force-dynamic'

/**
 * The dashboard's server half: the auth gate, and the ONE data read.
 *
 * `loadStudioData` is called here and nowhere else. Every card in the product
 * derives from that single snapshot, which is what keeps the KPI, the platform
 * table and the goal ring from disagreeing with each other — they cannot be
 * reading different fetches if there is only one.
 *
 * The client half (`DashboardShell`) owns the command-palette state, the motion
 * config and the `StudioProvider` every transplanted component binds to.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />
  }

  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, email')
    .eq('user_id', user.id)
    .maybeSingle()

  const displayName = profile?.display_name ?? user.email ?? 'المالك'
  const email = profile?.email ?? user.email ?? ''

  const orgId = await getOrgId(supabase)
  const { data, dropped, degraded, loadedAt } = await loadStudioData(orgId)

  // No CurrencyProvider: currency now lives in the one `PrefsProvider` mounted in
  // the root layout, alongside locale and numerals. Two contexts answering "which
  // currency am I looking at" is how the toggle and the figures drift apart.
  return (
    <DashboardShell
      data={data}
      dropped={dropped}
      degraded={degraded}
      loadedAt={loadedAt}
      userName={displayName}
      email={email}
    >
      {children}
    </DashboardShell>
  )
}
