import { redirect } from 'next/navigation'
import { isSupabaseConfigured } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { CurrencyProvider } from '@/components/currency-provider'
import { AppearanceProvider } from '@/components/appearance/appearance-context'
import { AppBackdrop } from '@/components/appearance/app-backdrop'
import { Sidebar } from '@/components/sidebar'
import { Topbar } from '@/components/topbar'
import { SetupNotice } from '@/components/setup-notice'
import { PageTransition } from '@/components/motion/page-transition'

// Dashboard reads live per-request data → always dynamic.
export const dynamic = 'force-dynamic'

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
    .select('display_name, email, role')
    .eq('user_id', user.id)
    .maybeSingle()

  const displayName = profile?.display_name ?? user.email ?? 'المالك'
  const email = profile?.email ?? user.email ?? ''
  // The Appearance controls are owner-only. This gates on the `role` column
  // (which was already being selected and then ignored) instead of a hardcoded
  // personal email — that literal broke the moment the owner's address changed,
  // and silently granted the panel to anyone who happened to hold it.
  const isAdmin = profile?.role === 'owner'

  return (
    <AppearanceProvider>
      <CurrencyProvider>
        <AppBackdrop />
        <div className="flex min-h-screen">
          <Sidebar userName={displayName} isAdmin={isAdmin} />
          <div className="flex min-h-screen flex-1 flex-col">
            <Topbar userName={displayName} email={email} />
            {/* Vision UI floats its cards on the cover gradient, so the content
                column keeps generous gutters and lets the canvas show through
                between them rather than filling edge to edge. */}
            <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6 lg:p-8">
              <PageTransition>{children}</PageTransition>
            </main>
          </div>
        </div>
      </CurrencyProvider>
    </AppearanceProvider>
  )
}
