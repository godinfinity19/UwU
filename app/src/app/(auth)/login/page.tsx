import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { isSupabaseConfigured } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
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
    if (user) redirect('/overview')
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-bg" />}>
      <LoginForm />
    </Suspense>
  )
}
