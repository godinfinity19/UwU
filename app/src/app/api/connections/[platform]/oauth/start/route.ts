import { NextResponse } from 'next/server'
import { getOrgId } from '@/lib/data/org'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  buildRedirectUri,
  codeChallengeS256,
  createCodeVerifier,
  getAppCredentials,
  getOAuthProvider,
  getPublicOrigin,
  originMatchesRequest,
  randomToken,
  setOAuthSession,
  type OAuthProviderId,
} from '@/lib/oauth'

// OAuth start: builds the authorize URL and redirects the user to the platform.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteContext = { params: { platform: string } }

/**
 * Where a failure lands. A popup must never be sent to `/connections` — the
 * whole dashboard would render inside a 600px window and then sit there. Both
 * destinations speak the same query language, so the UI reads one shape.
 */
function fail(origin: string, platform: string, reason: string, inPopup: boolean): NextResponse {
  const url = new URL(inPopup ? '/auth/done' : '/connections', origin)
  url.searchParams.set('oauth_error', platform)
  url.searchParams.set('reason', reason)
  return NextResponse.redirect(url)
}

export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  // The one origin the whole round-trip is pinned to: redirect_uri, the token
  // exchange and the callback all derive from this same call.
  const origin = getPublicOrigin(request)
  const inPopup = new URL(request.url).searchParams.get('popup') === '1'
  const provider = getOAuthProvider(context.params.platform)
  if (!provider) return fail(origin, context.params.platform, 'unknown_platform', inPopup)

  /* The state and PKCE cookies set below are host-only. If this request did not
     arrive on the host `redirect_uri` will name, the callback can never read them
     and the flow is doomed before the platform is even asked — so it is refused
     here, on the host the person is actually looking at, with a reason that
     names the fix (ISSUES `BUG-3`). */
  if (!originMatchesRequest(origin, request)) {
    return fail(new URL(request.url).origin, provider.id, 'origin_mismatch', inPopup)
  }

  let orgId: string
  try {
    orgId = await getOrgId(createSupabaseServerClient())
  } catch {
    return NextResponse.redirect(new URL('/login', origin))
  }

  // The owner must have entered this platform's App credentials once.
  const app = await getAppCredentials(orgId, provider)
  if (!app) return fail(origin, provider.id, 'app_credentials_missing', inPopup)

  const state = randomToken()
  const codeVerifier = provider.usesPkce ? createCodeVerifier() : undefined
  /* `?popup=1` is set by the client when it opened this in a child window, and
     it decides only ONE thing: where the callback lands. A popup that returns to
     the full connections page would render a whole dashboard inside a 600px
     window; it goes to `/auth/done` instead, which hands the result to the
     opener and closes. The flag is a preference, not a permission — nothing
     downstream trusts it. */
  setOAuthSession(provider.id as OAuthProviderId, state, codeVerifier, inPopup)

  const redirectUri = buildRedirectUri(origin, provider.id)
  const authorizeUrl = provider.buildAuthorizeUrl({
    clientId: app.clientId,
    redirectUri,
    state,
    codeChallenge: codeVerifier ? codeChallengeS256(codeVerifier) : undefined,
  })

  return NextResponse.redirect(authorizeUrl)
}
