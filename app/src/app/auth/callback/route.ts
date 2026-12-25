import { NextResponse } from 'next/server'

import { landingPath, loginAgainUrl } from '@/lib/auth/landing'
import { SIGN_IN_ERRORS } from '@/lib/auth/sign-in-errors'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'

/**
 * Exchanges the magic-link / OAuth / reset code for a session, then lands on
 * the page the sign-in started from — an invitation, the change-password page
 * — when `landingPath` accepts it, or the overview.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const safeNext = landingPath(searchParams.get('next'))
  const base = dashboardUrl() || origin

  if (code) {
    const supabase = await createSupabaseServerClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${base}${safeNext}`)
    }
  }

  return NextResponse.redirect(loginAgainUrl(base, SIGN_IN_ERRORS.callback, safeNext))
}
