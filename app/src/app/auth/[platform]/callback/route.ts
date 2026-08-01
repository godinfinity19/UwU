import { NextResponse } from 'next/server'
import { getOrgId } from '@/lib/data/org'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  buildRedirectUri,
  clearOAuthSession,
  getAppCredentials,
  getOAuthProvider,
  getPublicOrigin,
  readOAuthSession,
  safeEqual,
  storeOAuthToken,
  type OAuthProviderId,
} from '@/lib/oauth'

/**
 * Generic OAuth callback for every platform (§4 Open/Closed). Verifies the CSRF
 * state, exchanges the code for tokens via the platform strategy, and stores the
 * result encrypted in the vault — then lands back on /connections.
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteContext = { params: { platform: string } }

function back(origin: string, platform: string, ok: boolean, reason?: string): NextResponse {
  const url = new URL('/connections', origin)
  url.searchParams.set(ok ? 'oauth_ok' : 'oauth_error', platform)
  if (reason) url.searchParams.set('reason', reason)
  return NextResponse.redirect(url)
}

export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  const { searchParams } = new URL(request.url)
  // Same public origin the start route used — the token exchange must send the
  // IDENTICAL redirect_uri or the platform rejects it.
  const origin = getPublicOrigin(request)
  const provider = getOAuthProvider(context.params.platform)
  if (!provider) return back(origin, context.params.platform, false, 'unknown_platform')
  const platformId = provider.id as OAuthProviderId

  // The user may have denied consent on the platform's screen.
  const providerError = searchParams.get('error')
  if (providerError) {
    clearOAuthSession(platformId)
    return back(origin, provider.id, false, 'denied')
  }

  const code = searchParams.get('code')
  const returnedState = searchParams.get('state')
  const { state: savedState, codeVerifier } = readOAuthSession(platformId)
  clearOAuthSession(platformId) // one-time use, always consume

  if (!code || !returnedState || !savedState || !safeEqual(returnedState, savedState)) {
    return back(origin, provider.id, false, 'state_mismatch')
  }
  if (provider.usesPkce && !codeVerifier) {
    return back(origin, provider.id, false, 'pkce_missing')
  }

  let orgId: string
  try {
    orgId = await getOrgId(createSupabaseServerClient())
  } catch {
    return NextResponse.redirect(new URL('/login', origin))
  }

  const app = await getAppCredentials(orgId, provider)
  if (!app) return back(origin, provider.id, false, 'app_credentials_missing')

  let token
  try {
    token = await provider.exchangeCode({
      code,
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      redirectUri: buildRedirectUri(origin, provider.id),
      codeVerifier: codeVerifier ?? undefined,
    })
    await storeOAuthToken(orgId, provider, token)
  } catch (e) {
    console.error(`[oauth/callback] ${provider.id} exchange failed:`, e instanceof Error ? e.message : e)
    return back(origin, provider.id, false, 'exchange_failed')
  }

  /* The exchange succeeded but the connection is not finished: this person
     administers more than one destination and has to say which. Announcing
     success here and landing them back on /connections would be the old bug
     wearing a green tick — so they go to the picker instead. */
  if (token.selection) {
    return NextResponse.redirect(new URL(token.selection.route, origin))
  }

  return back(origin, provider.id, true)
}
