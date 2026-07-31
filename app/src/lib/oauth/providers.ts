import { z } from 'zod'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { SECRET_KEYS } from '@/lib/secrets'
import type { ExchangeInput, OAuthProvider, OAuthTokenResult, RefreshInput } from './types'

/**
 * Per-platform OAuth strategies (Ports & Adapters — §A2). Each builds its
 * authorize URL and exchanges the code for tokens; all other code depends only
 * on the OAuthProvider interface. Endpoints/params verified against the official
 * docs — see docs/OAUTH_REFERENCE.md. Meta (Facebook/Instagram) has no refresh
 * token, so we exchange for a long-lived (60d) token during code exchange.
 */

const GRAPH_VERSION = 'v25.0'
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`

const TOKEN_TIMEOUT_MS = 12000

/** now + seconds → unix ms, or null when the platform doesn't report expiry. */
function expiresAtFrom(seconds: number | null | undefined): number | null {
  return typeof seconds === 'number' && seconds > 0 ? Date.now() + seconds * 1000 : null
}

async function postForm<T>(url: string, body: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  const res = await resilientFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`token exchange failed (${res.status}): ${JSON.stringify(json)?.slice(0, 300)}`)
  }
  return schema.parse(json)
}

async function getJson<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  const res = await resilientFetch(url, { signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS) })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`request failed (${res.status}): ${JSON.stringify(json)?.slice(0, 300)}`)
  }
  return schema.parse(json)
}

// ── TikTok ────────────────────────────────────────────────────────────────
// Login Kit + Content Posting API. Requires PKCE (S256). `client_key` (not
// client_id). Access 24h + refresh 365d (refresh token rotates).

// `video.publish` (direct public post) needs App Audit — omit it so sandbox /
// pre-audit sign-in works. `video.upload` (draft/inbox) is enough for review.
const TIKTOK_SCOPES = ['user.info.basic', 'video.upload']

const tiktokTokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  open_id: z.string().optional(),
  scope: z.string().optional(),
})

const tiktok: OAuthProvider = {
  id: 'tiktok',
  labelAr: 'تسجيل الدخول بتيك توك',
  appKeys: { clientId: SECRET_KEYS.tiktokClientKey, clientSecret: SECRET_KEYS.tiktokClientSecret },
  tokenKey: SECRET_KEYS.tiktokAccessToken,
  usesPkce: true,
  buildAuthorizeUrl: ({ clientId, redirectUri, state, codeChallenge }) => {
    const params = new URLSearchParams({
      client_key: clientId,
      scope: TIKTOK_SCOPES.join(','),
      response_type: 'code',
      redirect_uri: redirectUri,
      state,
    })
    if (codeChallenge) {
      params.set('code_challenge', codeChallenge)
      params.set('code_challenge_method', 'S256')
    }
    return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`
  },
  exchangeCode: async ({ code, clientId, clientSecret, redirectUri, codeVerifier }): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://open.tiktokapis.com/v2/oauth/token/',
      {
        client_key: clientId,
        client_secret: clientSecret,
        code: decodeURIComponent(code), // TikTok URL-encodes the code
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
      },
      tiktokTokenSchema,
    )
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: token.open_id ?? null,
      meta: { scope: token.scope ?? TIKTOK_SCOPES.join(','), open_id: token.open_id ?? null },
    }
  },
  // TikTok access tokens live 24h — without this, every connection silently dies
  // a day after sign-in (publishes fail with access_token_invalid). The refresh
  // token lives 365d and ROTATES: the response carries a new one that must be
  // persisted, because the old one is spent.
  refreshToken: async ({ refreshToken, clientId, clientSecret }: RefreshInput): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://open.tiktokapis.com/v2/oauth/token/',
      {
        client_key: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
      tiktokTokenSchema,
    )
    return {
      accessToken: token.access_token,
      // Fall back to the old refresh token if TikTok ever omits one.
      refreshToken: token.refresh_token ?? refreshToken,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: token.open_id ?? null,
      meta: { scope: token.scope ?? TIKTOK_SCOPES.join(','), open_id: token.open_id ?? null },
    }
  },
}

// ── YouTube (Google) ────────────────────────────────────────────────────────
// Standard Google web-server flow. access_type=offline + prompt=consent are
// required to reliably receive a refresh_token. Access ~1h; refresh non-rotating.

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
]

const googleTokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
})

const youtube: OAuthProvider = {
  id: 'youtube',
  labelAr: 'تسجيل الدخول بيوتيوب',
  appKeys: { clientId: SECRET_KEYS.youtubeOauthClientId, clientSecret: SECRET_KEYS.youtubeOauthClientSecret },
  tokenKey: SECRET_KEYS.youtubeOauthAccessToken,
  usesPkce: false,
  buildAuthorizeUrl: ({ clientId, redirectUri, state }) => {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: YOUTUBE_SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  },
  exchangeCode: async ({ code, clientId, clientSecret, redirectUri }): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://oauth2.googleapis.com/token',
      {
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      },
      googleTokenSchema,
    )
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: null,
      meta: { scope: token.scope ?? YOUTUBE_SCOPES.join(' ') },
    }
  },
  // Google access tokens live ~1h. The refresh token does NOT rotate — Google
  // omits it from refresh responses, so the stored one is carried forward.
  refreshToken: async ({ refreshToken, clientId, clientSecret }: RefreshInput): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://oauth2.googleapis.com/token',
      {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
      googleTokenSchema,
    )
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? refreshToken,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: null,
      meta: { scope: token.scope ?? YOUTUBE_SCOPES.join(' ') },
    }
  },
}

// ── Meta (Facebook / Instagram) ───────────────────────────────────────────────
// No refresh token. Exchange the short-lived token for a long-lived (60d) one at
// code-exchange time. Instagram reuses the Facebook flow (Path A) with IG scopes.

const shortTokenSchema = z.object({ access_token: z.string(), expires_in: z.number().optional() })
const longTokenSchema = z.object({ access_token: z.string(), expires_in: z.number().optional() })

// /me/accounts → the managed Pages, each with its own (non-expiring) Page token
// and, when linked, the Instagram business account id we publish IG Reels to.
const metaPagesSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        access_token: z.string(),
        instagram_business_account: z.object({ id: z.string() }).optional(),
      }),
    )
    .optional(),
})

/** Shared Meta code→long-lived exchange, parameterized by scope set. */
async function metaExchange(
  input: ExchangeInput,
  scopes: string[],
): Promise<OAuthTokenResult> {
  const { code, clientId, clientSecret, redirectUri } = input
  // Step 1: code → short-lived user token (Meta uses GET here).
  const shortUrl = `${GRAPH}/oauth/access_token?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    client_secret: clientSecret,
    code,
  }).toString()}`
  const short = await getJson(shortUrl, shortTokenSchema)

  // Step 2: short-lived → long-lived (60d) user token.
  const longUrl = `${GRAPH}/oauth/access_token?${new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: clientId,
    client_secret: clientSecret,
    fb_exchange_token: short.access_token,
  }).toString()}`
  const long = await getJson(longUrl, longTokenSchema)

  // Step 3: long-lived user token → the Page (and its linked IG business account)
  // the publish path actually needs. One call yields the page id, its non-expiring
  // Page token, and the linked IG id — returned as derivedSecrets so ONE Facebook
  // sign-in provisions Facebook AND Instagram.
  const pagesUrl = `${GRAPH}/me/accounts?${new URLSearchParams({
    fields: 'id,name,access_token,instagram_business_account{id}',
    access_token: long.access_token,
  }).toString()}`
  const pages = await getJson(pagesUrl, metaPagesSchema)
  /**
   * ⚠️ **This takes the FIRST page, and that is a known, temporary defect.**
   *
   * `/me/accounts` returns every Page the person administers in an order Meta
   * does not promise. This workspace's own token carries `pages_show_list` for
   * **two** pages, so a sign-in today silently binds publishing to whichever one
   * Graph happened to list first — and the owner is never told which.
   *
   * The correct flow (what every mature Meta integration does) is to hold the
   * user token, show the pages with their names, avatars and linked Instagram
   * accounts, and let the person CHOOSE. Until that lands, the count is recorded
   * in `meta.availablePages` so the UI can at least say out loud that a choice
   * was made on the owner's behalf rather than presenting it as the only option.
   */
  const page = pages.data?.[0] ?? null

  // No manageable Page: keep the long-lived user token (no regression) and derive
  // nothing — the owner still connected, just without a publishable Page yet.
  if (!page) {
    return {
      accessToken: long.access_token,
      refreshToken: null,
      expiresAt: expiresAtFrom(long.expires_in ?? 60 * 24 * 3600),
      identity: null,
      meta: { scope: scopes.join(','), tokenType: 'long_lived_user', note: 'no_page' },
    }
  }

  const igId = page.instagram_business_account?.id ?? null
  const derivedSecrets: NonNullable<OAuthTokenResult['derivedSecrets']> = [
    { key: SECRET_KEYS.facebookPageId, value: page.id },
    { key: SECRET_KEYS.facebookPageToken, value: page.access_token },
  ]
  if (igId) {
    // IG content publishing uses the PAGE token + the IG business id (Path A).
    derivedSecrets.push({ key: SECRET_KEYS.instagramBusinessId, value: igId })
    derivedSecrets.push({ key: SECRET_KEYS.instagramAccessToken, value: page.access_token })
  }

  return {
    accessToken: page.access_token, // primary = the non-expiring Page token
    refreshToken: null, // Meta has no refresh token
    expiresAt: null, // Page tokens from a long-lived user token don't expire
    identity: page.id,
    meta: {
      scope: scopes.join(','),
      tokenType: 'page',
      pageId: page.id,
      pageName: page.name ?? null,
      instagramBusinessId: igId,
      /* How many the person actually administers. `> 1` means this connection is
         a choice the product made for them — the UI says so until the picker
         exists, and the number is what proves it rather than a guess. */
      availablePages: pages.data?.length ?? 1,
    },
    derivedSecrets,
  }
}

// Facebook + Instagram share ONE Meta app and ONE scope superset. Connecting
// Facebook also provisions the linked Instagram business account (Path A) — so
// there is no separate Instagram sign-in or credentials. `business_management`
// lets /me/accounts return the page's `instagram_business_account` for business
// assets; the `instagram_*` scopes let that Page token publish to Instagram.
const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_manage_engagement',
  'instagram_basic',
  'instagram_content_publish',
  'business_management',
]

/** Build a Meta authorize URL for a given scope set. */
function metaAuthorizeUrl(clientId: string, redirectUri: string, state: string, scopes: string[]): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(','),
    state,
  })
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`
}

const facebook: OAuthProvider = {
  id: 'facebook',
  labelAr: 'تسجيل الدخول بفيسبوك',
  appKeys: { clientId: SECRET_KEYS.metaAppId, clientSecret: SECRET_KEYS.metaAppSecret },
  tokenKey: SECRET_KEYS.facebookPageToken,
  usesPkce: false,
  buildAuthorizeUrl: ({ clientId, redirectUri, state }) =>
    metaAuthorizeUrl(clientId, redirectUri, state, META_SCOPES),
  exchangeCode: (input) => metaExchange(input, META_SCOPES),
}

const instagram: OAuthProvider = {
  id: 'instagram',
  labelAr: 'تسجيل الدخول بإنستجرام',
  // Instagram (Path A) authenticates through the same Meta App as Facebook.
  appKeys: { clientId: SECRET_KEYS.metaAppId, clientSecret: SECRET_KEYS.metaAppSecret },
  tokenKey: SECRET_KEYS.instagramAccessToken,
  usesPkce: false,
  buildAuthorizeUrl: ({ clientId, redirectUri, state }) =>
    metaAuthorizeUrl(clientId, redirectUri, state, META_SCOPES),
  exchangeCode: (input) => metaExchange(input, META_SCOPES),
}

// Snapchat Public Profile API (organic Spotlight/Story posting). Standard
// authorization-code flow, NO PKCE, confidential client (client_secret). Auth on
// accounts.snapchat.com; the posting API is on businessapi.snapchat.com (worker).
// Access token lives 1h; the refresh token is documented as non-expiring, and
// rotation is undocumented — so we persist any refresh_token the response carries
// (correct whether or not it rotates, mirroring the TikTok/Google handling).
//
// Scope hedge: the posting guide issues its token with `snapchat-profile-api`,
// but Snap's own scope table describes that scope as READ-ONLY and puts write
// under `snapchat-marketing-api`. The docs are self-contradictory, so we request
// BOTH to be sure a POST is authorized. If a console rejects the marketing scope,
// dropping it back to just 'snapchat-profile-api' is a one-line change.
const SNAPCHAT_SCOPES = ['snapchat-profile-api', 'snapchat-marketing-api']

const snapchatTokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
})

const snapchat: OAuthProvider = {
  id: 'snapchat',
  labelAr: 'تسجيل الدخول بسناب شات',
  appKeys: { clientId: SECRET_KEYS.snapchatClientId, clientSecret: SECRET_KEYS.snapchatClientSecret },
  tokenKey: SECRET_KEYS.snapchatAccessToken,
  usesPkce: false,
  buildAuthorizeUrl: ({ clientId, redirectUri, state }) => {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: SNAPCHAT_SCOPES.join(' '),
      state,
    })
    return `https://accounts.snapchat.com/login/oauth2/authorize?${params.toString()}`
  },
  exchangeCode: async ({ code, clientId, clientSecret, redirectUri }): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://accounts.snapchat.com/login/oauth2/access_token',
      {
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri, // required since 2019-10-01; must match the authorize call
      },
      snapchatTokenSchema,
    )
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: null,
      meta: { scope: token.scope ?? SNAPCHAT_SCOPES.join(' ') },
    }
  },
  // Access token lives 1h. The refresh token is documented as non-expiring;
  // rotation is undocumented, so persist any refresh_token the response returns
  // and fall back to the stored one when it omits it.
  refreshToken: async ({ refreshToken, clientId, clientSecret }: RefreshInput): Promise<OAuthTokenResult> => {
    const token = await postForm(
      'https://accounts.snapchat.com/login/oauth2/access_token',
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      },
      snapchatTokenSchema,
    )
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? refreshToken,
      expiresAt: expiresAtFrom(token.expires_in),
      identity: null,
      meta: { scope: token.scope ?? SNAPCHAT_SCOPES.join(' ') },
    }
  },
}

/** The OAuth provider registry — the single door to add/lookup a strategy. */
export const OAUTH_PROVIDERS = { tiktok, youtube, facebook, instagram, snapchat } as const

export type OAuthProviderId = keyof typeof OAUTH_PROVIDERS

export function getOAuthProvider(id: string): OAuthProvider | null {
  return (OAUTH_PROVIDERS as Record<string, OAuthProvider>)[id] ?? null
}
