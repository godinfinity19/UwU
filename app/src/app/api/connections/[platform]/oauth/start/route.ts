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
  randomToken,
  setOAuthSession,
  type OAuthProviderId,
} from '@/lib/oauth'

// OAuth start: builds the authorize URL and redirects the user to the platform.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type RouteContext = { params: { platform: string } }

const CONNECTIONS = '/connections'

/** Redirect back to the connections page with an error flag the UI can show. */
function fail(origin: string, platform: string, reason: string): NextResponse {
  const url = new URL(CONNECTIONS, origin)
  url.searchParams.set('oauth_error', platform)
  url.searchParams.set('reason', reason)
  return NextResponse.redirect(url)
}

export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  // Public origin (through the proxy) — NOT the internal 0.0.0.0:3000 address,
  // or TikTok/Meta reject the redirect_uri as unregistered.
  const origin = getPublicOrigin(request)
  const provider = getOAuthProvider(context.params.platform)
  if (!provider) return fail(origin, context.params.platform, 'unknown_platform')

  let orgId: string
  try {
    orgId = await getOrgId(createSupabaseServerClient())
  } catch {
    return NextResponse.redirect(new URL('/login', origin))
  }

  // The owner must have entered this platform's App credentials once.
  const app = await getAppCredentials(orgId, provider)
  if (!app) return fail(origin, provider.id, 'app_credentials_missing')

  const state = randomToken()
  const codeVerifier = provider.usesPkce ? createCodeVerifier() : undefined
  setOAuthSession(provider.id as OAuthProviderId, state, codeVerifier)

  const redirectUri = buildRedirectUri(origin, provider.id)
  const authorizeUrl = provider.buildAuthorizeUrl({
    clientId: app.clientId,
    redirectUri,
    state,
    codeChallenge: codeVerifier ? codeChallengeS256(codeVerifier) : undefined,
  })

  return NextResponse.redirect(authorizeUrl)
}
