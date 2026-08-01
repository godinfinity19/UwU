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
  startedInPopup,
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

/**
 * Where the round-trip lands.
 *
 * A flow started in a popup goes to `/auth/done`, a page whose entire job is to
 * hand the result to its opener and close — so the connections page updates in
 * the moment the platform answers, with no refresh and no polling interval to
 * wait out. A flow started as a full navigation goes to `/connections` exactly
 * as before, which is also the fallback when the popup was blocked. Both carry
 * the same query shape, so the client reads one contract.
 */
function back(
  origin: string,
  platform: string,
  ok: boolean,
  reason?: string,
  inPopup = false,
): NextResponse {
  const url = new URL(inPopup ? '/auth/done' : '/connections', origin)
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
  /* Read BEFORE anything consumes the session — `clearOAuthSession` deletes this
     cookie along with the state, and every exit below needs to know where to
     land. */
  const inPopup = startedInPopup(platformId)

  // The user may have denied consent on the platform's screen.
  const providerError = searchParams.get('error')
  if (providerError) {
    clearOAuthSession(platformId)
    return back(origin, provider.id, false, 'denied', inPopup)
  }

  const code = searchParams.get('code')
  const returnedState = searchParams.get('state')
  const { state: savedState, codeVerifier } = readOAuthSession(platformId)
  clearOAuthSession(platformId) // one-time use, always consume

  if (!code || !returnedState || !savedState || !safeEqual(returnedState, savedState)) {
    return back(origin, provider.id, false, 'state_mismatch', inPopup)
  }
  if (provider.usesPkce && !codeVerifier) {
    return back(origin, provider.id, false, 'pkce_missing', inPopup)
  }

  let orgId: string
  try {
    orgId = await getOrgId(createSupabaseServerClient())
  } catch {
    /* A popup cannot usefully show a login screen — it has no context and the
       opener is the window that needs to know. Report it instead. */
    if (inPopup) return back(origin, provider.id, false, 'session_expired', true)
    return NextResponse.redirect(new URL('/login', origin))
  }

  const app = await getAppCredentials(orgId, provider)
  if (!app) return back(origin, provider.id, false, 'app_credentials_missing', inPopup)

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
    return back(origin, provider.id, false, 'exchange_failed', inPopup)
  }

  /* The exchange succeeded but the connection is not finished: this person
     administers more than one destination and has to say which. Announcing
     success here and landing them back on /connections would be the old bug
     wearing a green tick — so they go to the picker instead. */
  if (token.selection) {
    /* A picker needs room to think in; a 600px popup is not it. So the popup
       does not render it — it tells the opener where to go and closes, and the
       full window makes the choice. */
    if (inPopup) {
      const bridge = new URL('/auth/done', origin)
      bridge.searchParams.set('redirect', token.selection.route)
      return NextResponse.redirect(bridge)
    }
    return NextResponse.redirect(new URL(token.selection.route, origin))
  }

  return back(origin, provider.id, true, undefined, inPopup)
}
