import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'

/** Exchanges the magic-link / OAuth code for a session, then lands on the dashboard. */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const rawNext = searchParams.get('next') ?? '/overview'
  const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/overview'
  const base = dashboardUrl() || origin

  if (code) {
    const supabase = await createSupabaseServerClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${base}${safeNext}`)
    }
  }

  return NextResponse.redirect(`${base}/login?error=auth_callback`)
}
