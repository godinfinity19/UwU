import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import {
  exchangeForIdToken,
  GOOGLE_SIGN_IN_CALLBACK,
  GOOGLE_SIGN_IN_COOKIE,
  GOOGLE_SIGN_IN_PATH,
  readGoogleReturn,
} from '@/lib/auth/google-sign-in'
import { landingPath } from '@/lib/auth/landing'
import { SIGN_IN_ERRORS } from '@/lib/auth/sign-in-errors'
import { youtubeSettings } from '@/lib/env'
import { platformLogLine } from '@/lib/publishing/platform-error'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'

/**
 * Where Google sends a person back after choosing an account (ISSUES INF-30, `lib/auth/google-sign-in.ts`). The
 * sealed cookie is spent on arrival; the code is taken only with its state, exchanged with its verifier for
 * Google's ID token, and that token is handed to Supabase with the nonce (`signInWithIdToken`), which sets the
 * session's cookies. The person lands where the sign-in started, or back on the sign-in page with a reason; what
 * Google or Supabase said goes to the server's log, never a token.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const base = dashboardUrl() || url.origin
  const jar = await cookies()
  const sealed = jar.get(GOOGLE_SIGN_IN_COOKIE)?.value
  jar.delete({ name: GOOGLE_SIGN_IN_COOKIE, path: GOOGLE_SIGN_IN_PATH })
  const back = (reason: string): Response => NextResponse.redirect(`${base}/login?error=${reason}`, 303)

  const answer = readGoogleReturn(url, sealed)
  if (answer === null || answer === 'denied') return back(SIGN_IN_ERRORS.callback)
  const app = youtubeSettings()
  if (!app.ok) {
    console.error(`[auth] Google sign-in is not set up on this installation: ${app.missing.join(', ')} missing`)
    return back(SIGN_IN_ERRORS.googleOff)
  }
  // named for the exchange, not for what it carries: what is logged on a refusal is Google's error, never a token
  const exchanged = await exchangeForIdToken({ app, redirectUri: `${base}${GOOGLE_SIGN_IN_CALLBACK}`, code: answer.code, verifier: answer.verifier })
  if (!exchanged.ok) {
    console.error(`[auth] Google refused the sign-in's code: ${platformLogLine(exchanged.error)}`)
    return back(SIGN_IN_ERRORS.googleStart)
  }
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: exchanged.value, nonce: answer.nonce })
  if (error) {
    console.error(`[auth] Supabase refused Google's ID token: ${error.message}`)
    return back(SIGN_IN_ERRORS.googleStart)
  }
  return NextResponse.redirect(`${base}${landingPath(answer.next)}`, 303)
}
