import { z } from 'zod'
import { SECRET_KEYS } from '@/lib/secrets'
import { GRAPH, GRAPH_VERSION, expiresAtFrom, getJson, postForm } from './graph'
import { META_PAGE_FIELDS, metaPageSecrets, metaPagesSchema } from './meta-pages'
import type { ExchangeInput, OAuthProvider, OAuthTokenResult, RefreshInput } from './types'

/**
 * Per-platform OAuth strategies (Ports & Adapters — §A2). Each builds its
 * authorize URL and exchanges the code for tokens; all other code depends only
 * on the OAuthProvider interface. Endpoints/params verified against the official
 * docs — see docs/OAUTH_REFERENCE.md. Meta (Facebook/Instagram) has no refresh
 * token, so we exchange for a long-lived (60d) token during code exchange.
 */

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

  /* WHO signed in. Recorded because Meta's data-deletion callback identifies the
     person by their app-scoped user id and by nothing else — without this there
     is no way to answer "delete what you hold for me" with anything but a shrug.
     Best-effort: a failure here must not fail a sign-in that otherwise worked. */
  const metaUserId = await getJson(
    `${GRAPH}/me?${new URLSearchParams({ fields: 'id', access_token: long.access_token }).toString()}`,
    z.object({ id: z.string() }),
  )
    .then((me) => me.id)
    .catch(() => null)

  // Step 3: WHICH Page? A person may administer several, and `/me/accounts`
  // returns them in an order Meta does not promise — so the answer belongs to
  // them, not to whatever Graph happened to list first.
  const pagesUrl = `${GRAPH}/me/accounts?${new URLSearchParams({
    fields: META_PAGE_FIELDS,
    access_token: long.access_token,
  }).toString()}`
  const pages = (await getJson(pagesUrl, metaPagesSchema)).data ?? []

  const userToken = {
    accessToken: long.access_token,
    refreshToken: null,
    expiresAt: expiresAtFrom(long.expires_in ?? 60 * 24 * 3600),
    identity: null,
  } as const

  // Several: park the token and hand the choice over. NOTHING is provisioned on
  // this path, which is what makes an abandoned picker harmless — whatever was
  // connected before is still connected, unchanged.
  if (pages.length > 1) {
    return {
      ...userToken,
      meta: {
        scope: scopes.join(','),
        tokenType: 'long_lived_user',
        note: 'awaiting_page_selection',
        availablePages: pages.length,
        metaUserId,
      },
      selection: {
        route: '/connections/meta/select',
        pendingKey: SECRET_KEYS.metaPendingUserToken,
      },
    }
  }

  const page = pages[0]

  // No manageable Page: the sign-in itself succeeded, there is simply nowhere to
  // publish yet. Keep the user token and derive nothing.
  if (!page) {
    return {
      ...userToken,
      meta: { scope: scopes.join(','), tokenType: 'long_lived_user', note: 'no_page', metaUserId },
    }
  }

  /* Exactly one: there is no choice to make, and a picker holding a single option
     is friction dressed as consent. Provision it — and record that nobody chose,
     so the UI never implies a decision that was not taken. */
  const igId = page.instagram_business_account?.id ?? null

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
      accountName: page.name ?? null,
      instagramBusinessId: igId,
      availablePages: 1,
      selectedBy: 'only_option',
      metaUserId,
    },
    derivedSecrets: metaPageSecrets(page),
  }
}

// Facebook + Instagram share ONE Meta app and ONE scope superset. Connecting
// Facebook also provisions the linked Instagram business account (Path A) — so
// there is no separate Instagram sign-in or credentials. `business_management`
// lets /me/accounts return the page's `instagram_business_account` for business
// assets; the `instagram_*` scopes let that Page token publish to Instagram.
/**
 * ⚠️ **Every scope here has to be justified in App Review, one screencast each.**
 *
 * Asking for a permission the product does not exercise is one of Meta's stated
 * rejection reasons — the reviewer watches the recording for the permission being
 * USED, and a scope with nothing to show sinks the whole submission, not just
 * itself. So this list is exactly what the code calls, and nothing kept "in case".
 *
 * `pages_manage_engagement` was here and is gone: it grants managing comments and
 * likes ON a Page, and nothing in this product does that — we publish Reels and
 * read counts. It was six words in an array and a whole extra thing to prove.
 *
 * What each one is actually for:
 *  · pages_show_list          → /me/accounts, which the Page picker is built on
 *  · pages_read_engagement    → the likes/comments/shares the insights panel shows
 *  · pages_manage_posts       → publishing a Reel to the Page
 *  · instagram_basic          → reading the linked IG business account
 *  · instagram_content_publish→ publishing a Reel to that IG account
 *  · business_management      → without it, /me/accounts omits
 *    `instagram_business_account` for Pages owned by a Business Portfolio — which
 *    is exactly how this workspace's Page is owned
 */
const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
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
