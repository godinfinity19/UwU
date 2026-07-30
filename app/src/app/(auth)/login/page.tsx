import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { isSupabaseConfigured } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  // Already signed in? Go to the dashboard. Uses the resilient server client so a
  // flaky auth check never bounces between /login and /overview.
  if (isSupabaseConfigured()) {
    const supabase = createSupabaseServerClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (user) redirect(`${dashboardUrl()}/overview`)
  }

  // The fallback paints the same navy cover gradient as the form, so the
  // suspense swap is invisible rather than a flash of flat canvas.
  return (
    <Suspense fallback={<div className="bg-gradient-cover min-h-screen" />}>
      <LoginForm />
    </Suspense>
  )
}
