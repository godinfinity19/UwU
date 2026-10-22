# API Documentation

> The HTTP surface of `app/`. Written from the code (2026-08-26) — every route
> below exists under `app/src/app/api/`. The main write surface of the product is
> **Server Actions** (`app/src/app/(dashboard)/**/actions.ts`), which are public
> HTTP endpoints too and follow the same rules; they are documented in
> `docs/PRD.md` per page, not here.

## Conventions

- All inputs validated with `zod` at the boundary (Constitution §5).
- Errors are typed and return friendly messages; details log server-side (§6). Since `c3242a2` (2026-10-18) many of those messages are English rather than Arabic — ISSUES `PRD-9`.
- Privileged operations are server-only (§8); the browser never calls Supabase directly.
- Every dashboard route requires a Supabase session cookie; unauthenticated → `401 {"error": "سجّل الدخول من جديد."}`.
- All routes are `dynamic = 'force-dynamic'`, `runtime = 'nodejs'`, `cache-control: no-store` on success.
- Org identity always resolves from the **session**, never from a client-supplied id.

## Endpoints

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/api/health` | none | Liveness probe. Returns `{ status, service, supabaseConfigured }`. (Its VPS-era consumer, the Docker healthcheck, is gone with the VPS; it remains the deploy smoke test.) |
| GET · POST | `/api/auth/signout` | session cookie (optional) | Added 2026-10-18. Signs out through Supabase and clears the `sb-*` and `uwu_active_org` cookies both host-only and zone-wide (`COOKIE_DOMAIN`). `POST` returns `{ ok, redirectTo }`; `GET` redirects to `/login` on the dashboard host |
| GET | `/api/connections/status` | session | Connected-platform statuses derived from the encrypted vault (`getPlatformStatuses`) — the one source the connections UI polls |
| GET | `/api/connections/[platform]/oauth/start` | session | Starts the OAuth flow for `platform`; sets the CSRF `state` (+ PKCE verifier for TikTok) cookie and redirects. `?popup=1` flags the popup handshake. On a missing app config it redirects back with `?oauth_error=<platform>&reason=…`, which `oauth-outcome.tsx` renders verbatim |
| GET | `/api/connections/[platform]/insights` | session | Platform analytics (followers, engagement, best times) behind the stale-while-revalidate cache — fresh < 5 min, served-instantly < 6 h. Facebook builds on engagement metrics because Meta removed impressions on v25 (ISSUES §3) |
| GET | `/api/connections/tiktok/creator-info` | session | TikTok creator info required by TikTok's publish controls in the publish sheet |
| POST | `/api/cron/publish-due` | `x-rf-secret` header **+ body `{ orgId }`** | Called by the unified workflow's Schedule trigger (every 5 min). The caller names its org and proves it with that org's pipeline secret; both are checked **before** any `posts` query and a failure is `401` (`SEC-4` closed 2026-10-22). Publishes that org's due `scheduled` posts with its decrypted token, carrying each post's stored `options` (TikTok `post_info`, `PRD-1`). Returns `{ published, failed }`. ⚠️ **No caller today:** its only caller was the `n8n` Schedule node, and no `n8n` host runs (ISSUES `INF-9`) — scheduled posts are not published. See also `BUG-1` |
| POST | `/api/data-deletion/meta` | Meta `signed_request` (HMAC) | Facebook data-deletion callback: verifies the signature, deletes the org's Meta tokens immediately. Own content is deliberately not deleted — stated on the page. Audit-trail gap registered as PRD-7 |
| GET | `/api/data-deletion/meta` | none | Renders the deletion-info response Meta's review expects |

> **Removed 2026-10-22:** `GET /api/pipeline/status` (the old header-widget poll that also ran the publish reconciler). Nothing in the shell called it since 2026-07-30 (`W-15`), and it was the only code pulling n8n execution bodies — and their platform tokens — into process memory (`SEC-25`). The reconciler it used to trigger now has no caller: ISSUES `BUG-4`.

OAuth callbacks are **route handlers under `app/src/app/auth/`**, not API routes: they land on
`/auth/<platform>/callback`, exchange the code server-side, and store tokens in the vault. The
popup flow adds `/auth/done`, which posts one same-origin message to the opener and closes — or,
with no opener, navigates to its `?redirect=` value, which is not restricted to internal paths
(ISSUES `SEC-30`). ⚠️ The redirect origin comes from `APP_URL` (= the apex in `wrangler.jsonc`)
while the OAuth state cookie is host-only on `dashboard.` — ISSUES `BUG-3`.
