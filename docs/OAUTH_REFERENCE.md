# OAuth2 Reference — dashboard "sign in with <platform>" flows

> Source of truth for the unified dashboard-side OAuth (ADR-027). All flows land
> on `/auth/<platform>/callback` on the production origin
> `https://dashboard.uwumat9.com` (origin derived from the request, like
> `app/src/app/auth/callback/route.ts`). Confirmed against official docs, 2026-07.

## Architecture facts
- **TikTok + Google (YouTube)** = true authorization-code flow with `refresh_token`.
  TikTok **requires PKCE** (S256).
- **Meta (Facebook + Instagram)** = code→token, but **no refresh token**. Exchange
  short-lived → long-lived user token (60d); derive a **non-expiring Page token**
  for publishing. Graph API version pinned at **`v25.0`** (matches the app).
- **Instagram** uses **Path A** (Facebook Login + IG scopes on a linked Page) — one
  OAuth route, one token store. Not the separate `graph.instagram.com` path.
- **CSRF:** random `state` in an HttpOnly SameSite=Lax cookie, verified on callback.
  TikTok also stashes the PKCE `code_verifier` server-side (cookie/session).

## Redirect URIs to register (exact)
| Platform | Redirect URI | localhost dev? |
|---|---|---|
| TikTok | `https://dashboard.uwumat9.com/auth/tiktok/callback` | No (HTTPS only — use a tunnel) |
| YouTube (Google) | `https://dashboard.uwumat9.com/auth/youtube/callback` | Yes (`http://localhost:PORT/...`) |
| Facebook (Meta) | `https://dashboard.uwumat9.com/auth/facebook/callback` | Yes (dev mode) |
| Instagram | uses the Facebook redirect (Path A) | — |
| Snapchat | `https://dashboard.uwumat9.com/auth/snapchat/callback` | Yes (`http://localhost:PORT/...`) |

---

## 1) TikTok — Login Kit + Content Posting API
- **Authorize:** `GET https://www.tiktok.com/v2/auth/authorize/`
  params: `client_key`, `scope` (**comma-separated** `user.info.basic,video.upload,video.publish`),
  `response_type=code`, `redirect_uri`, `state`, `code_challenge` (S256 of verifier),
  `code_challenge_method=S256`.
- **Token:** `POST https://open.tiktokapis.com/v2/oauth/token/` — `application/x-www-form-urlencoded`
  body: `client_key`, `client_secret`, `code` (URL-decode first), `grant_type=authorization_code`,
  `redirect_uri`, `code_verifier`.
  → `access_token`, `expires_in` 86400 (24h), `open_id`, `refresh_token`,
  `refresh_expires_in` 31536000 (365d), `scope`, `token_type=Bearer`.
- **Refresh:** same endpoint, body `client_key`, `client_secret`,
  `grant_type=refresh_token`, `refresh_token`. **Refresh token rotates — store the new one.**
- **Scopes:** `user.info.basic`; publish: `video.upload` (drafts/sandbox — works now),
  `video.publish` (needs App Audit).
- **Gotchas:** PKCE required (S256, verifier 43–128 chars); `code` is URL-encoded;
  persist `open_id` (identity key for Content Posting API); no localhost.

## 2) YouTube (Google)
- **Authorize:** `GET https://accounts.google.com/o/oauth2/v2/auth`
  params: `client_id`, `redirect_uri`, `response_type=code`, `scope` (**space-delimited**),
  **`access_type=offline`**, **`prompt=consent`** (both required to reliably get a
  refresh_token), `state`, `include_granted_scopes=true`.
- **Token:** `POST https://oauth2.googleapis.com/token` — form-urlencoded
  body: `code`, `client_id`, `client_secret`, `redirect_uri`, `grant_type=authorization_code`.
  → `access_token`, `expires_in` ~3600, `refresh_token` (only with offline+consent),
  `scope`, `token_type=Bearer`, `id_token`.
- **Refresh:** `POST https://oauth2.googleapis.com/token`, body `client_id`,
  `client_secret`, `grant_type=refresh_token`, `refresh_token`. Google refresh token
  does NOT rotate but is issued once — store durably.
- **Scopes:** `https://www.googleapis.com/auth/youtube.upload`,
  `https://www.googleapis.com/auth/youtube.readonly` (+ `yt-analytics.readonly` for analytics).
- **Gotchas:** localhost allowed for dev; without `prompt=consent` a returning user
  gets no refresh_token; sensitive `youtube.upload` needs Google verification for prod.
  PKCE optional for confidential server flow (we hold the secret) — skip.

## 3) Facebook (Meta) — Page Reels + engagement
- **Authorize:** `GET https://www.facebook.com/v25.0/dialog/oauth`
  params: `client_id`, `redirect_uri`, `response_type=code`, `scope` (**comma-separated**), `state`.
- **Token (short-lived):** `GET https://graph.facebook.com/v25.0/oauth/access_token`
  query: `client_id`, `redirect_uri`, `client_secret`, `code`. → `access_token`, `expires_in`.
- **Long-lived user token (60d):** `GET https://graph.facebook.com/v25.0/oauth/access_token`
  query: `grant_type=fb_exchange_token`, `client_id`, `client_secret`, `fb_exchange_token=<short>`.
- **Page token (non-expiring):** `GET https://graph.facebook.com/v25.0/me/accounts?access_token=<long_lived>`
  → each page's `access_token`. Store per page — used to publish.
- **Scopes (comma-separated):** `pages_show_list`, `pages_read_engagement`,
  `pages_manage_posts`, `pages_manage_engagement` (Reels).
- **Reels:** `POST /{page-id}/video_reels` on `rupload.facebook.com` (MP4, 9:16, 3–90s, ≥720p).
- **Gotchas:** no refresh token — re-auth when the 60d token lapses; Page tokens persist.
  localhost allowed in dev. App Review needed before non-admins can grant. PKCE not used.

## 4) Instagram (Meta) — Path A (via Facebook Login)
- Same OAuth as Facebook (`www.facebook.com/v25.0/dialog/oauth` → `graph.facebook.com/v25.0/oauth/access_token`),
  add IG scopes: `instagram_basic`, `instagram_content_publish` (+ `pages_show_list`,
  `pages_read_engagement`).
- **Get IG business id:** `GET https://graph.facebook.com/v25.0/{page-id}?fields=instagram_business_account&access_token=<page_token>`
  → `instagram_business_account.id` (`17841…`) → matches registry `instagram_business_id`.
- **Publish (Reels):** two-step — `POST /v25.0/{ig-user-id}/media` (`media_type=REELS`, `video_url`)
  then `POST /v25.0/{ig-user-id}/media_publish` (container id). Uses the Page token.
- **Gotchas:** IG must be Professional + linked to a FB Page; App Review for
  `instagram_content_publish`; 100 posts/24h; PKCE not used.

## 5) Snapchat — Public Profile API (Spotlight / Story)
- **Authorize:** `GET https://accounts.snapchat.com/login/oauth2/authorize`
  params: `response_type=code`, `client_id`, `redirect_uri`, `scope` (**space-delimited**
  `snapchat-profile-api snapchat-marketing-api`), `state`. **No PKCE** (confidential client).
- **Token:** `POST https://accounts.snapchat.com/login/oauth2/access_token` — form-urlencoded
  body: `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri`.
  → `access_token`, `expires_in` 3600 (1h), `refresh_token`, `token_type=Bearer`, `scope`.
- **Refresh:** same endpoint, body `grant_type=refresh_token`, `refresh_token`, `client_id`,
  `client_secret`. Refresh token documented as **non-expiring**; rotation undocumented →
  persist any `refresh_token` the response carries (fall back to the stored one).
- **Scopes:** `snapchat-profile-api` is what the posting guide uses — **but** Snap's scope
  table calls it read-only and puts write under `snapchat-marketing-api`, so we request BOTH.
- **Posting (all on `businessapi.snapchat.com`, done in the media-worker):**
  resolve profile (`GET /v1/organizations` → `GET /v1/organizations/{org}/public_profiles`
  → `.public_profile.id`) → `POST /v1/public_profiles/{id}/media` `{type:VIDEO, key, iv}`
  (base64 of the **raw** AES-256-CBC key/IV) → `POST {add_path}` multipart `action=ADD`,
  32MB parts → `POST {finalize_path}` `action=FINALIZE` → `POST /v1/public_profiles/{id}/spotlights`
  `{media_id, description≤160, locale}` → `spotlight_id` (Story = `/stories`, returns no id).
- **Media rules:** MP4; **Spotlight 6–60s / Story 5–60s** (our 95–120s clips are trimmed to
  60s in the worker); ≥540×960 (9:16); files >32MB MUST be multipart; 1GB max. The media
  object is short-lived (~24h) — post immediately after FINALIZE.
- **Gotchas:** **the Public Profile API is ALLOWLIST-ONLY** (no self-serve, no sandbox — Snap
  approves the profile/app first); mandatory whole-file AES-256-CBC + PKCS7 (no salt); the
  doc's `AAuthorization` header is a typo (use `Authorization`); `add_path`/`finalize_path`
  are the SAME URL, region-prefixed (`/us/v1/...`) — concatenate host + the returned path.

## Vault token storage (per platform)
Hold `refresh_token` OR `long_lived_token` + `token_expires_at`, plus identity
(`open_id` for TikTok, account/page id for Meta). Use the `meta` jsonb of `setSecret`
for expiry/refresh-token/open_id; the `*_access_token` vault keys hold the access token.
