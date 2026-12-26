import { redirect } from 'next/navigation'
import { isSupabaseConfigured } from '@/lib/env'
import { readLocale } from '@/lib/locale-server'
import { PrefsProvider } from '@/lib/prefs'
import { getActiveOrg } from '@/lib/org/active'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { statusCache } from '@/lib/status-cache'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { loadWorkspace } from '@/lib/workspace/load'
import { DashboardShell } from '@/components/shell/DashboardShell'
import { SetupNotice } from '@/components/setup-notice'

// Dashboard reads live per-request data → always dynamic.
export const dynamic = 'force-dynamic'

/**
 * The dashboard's server half: the auth gate, and the ONE data read.
 *
 * `loadWorkspace` is called here and nowhere else. Every card derives from that
 * single snapshot, which is what keeps the overview, the rail badge and the
 * activity island from disagreeing — they cannot be reading different fetches
 * if there is only one.
 *
 * The org is a SELECTION, not a derivation: `getActiveOrg` turns the browser's
 * cookie into an org id by picking from the caller's membership list. The read
 * then runs on the user's own client, so RLS is the first lock and the
 * `org_id` filter inside the loader is the second.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />
  }

  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, full_name, handle, email, avatar_url')
    .eq('user_id', user.id)
    .maybeSingle()

  const displayName = profile?.full_name ?? profile?.display_name ?? user.email ?? 'Owner'
  const email = profile?.email ?? user.email ?? ''

  const active = await getActiveOrg(supabase)
  const cache = await statusCache()
  const kept = cache ? { role: active.role, cache } : undefined
  const { data, dropped, degraded, failed, connectionsUnread, installsUnread, runsUnread, serversUnread, loadedAt, isShedding } = await loadWorkspace(supabase, active.orgId, kept)
  const locale = await readLocale()

  return (
    <PrefsProvider initialLocale={locale}>
    <DashboardShell
      data={data}
      dropped={dropped}
      incomplete={degraded.length > 0 || failed.length > 0}
      connectionsUnread={connectionsUnread}
      installsUnread={installsUnread}
      runsUnread={runsUnread}
      serversUnread={serversUnread}
      loadedAt={loadedAt}
      isShedding={isShedding}
      userName={displayName}
      email={email}
      handle={profile?.handle ?? null}
      avatarUrl={profile?.avatar_url ?? null}
      activeOrg={active.org}
      orgs={active.orgs}
      role={active.role}
      platformAdmin={isPlatformAdmin(user.id)}
      live
    >
      {children}
    </DashboardShell>
    </PrefsProvider>
  )
}
