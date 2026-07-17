# SECURITY

The security posture and guardrails for Reels Factory. Security is a first-class
requirement (Constitution §8) — this document is kept current with the code.

## Secrets management
- **No secrets in code or git.** All secrets come from environment variables.
  `app/.env.local` (dev) and the deployment environment (`.env` for Docker) hold
  real values and are **gitignored** — verified: nothing sensitive is tracked, and
  there is no GitHub remote.
- **Where each secret lives:**
  - Supabase URL + publishable (anon) key → `NEXT_PUBLIC_*` (safe for the browser, guarded by RLS).
  - Supabase **service_role/secret** key → server-only env, never shipped to the client (Phase 2+).
  - Platform OAuth tokens (YouTube/TikTok/Facebook) → **encrypted at rest** in the DB (below).
  - `TOKEN_ENCRYPTION_KEY` → server-only env; the master key for at-rest encryption.
- **Rule:** only the **bootstrap** keys needed to *reach* the vault live in env
  (Supabase URL + anon key, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY`).
  Every other secret (provider API keys, OAuth client secrets, per-tenant platform
  tokens) lives in the encrypted **secrets vault** (below).
- **Rotation:** if a secret is ever exposed, rotate it at the provider and
  overwrite it in the vault via `setSecret()`. Re-encrypt stored ciphertext when
  rotating `TOKEN_ENCRYPTION_KEY`.
  - ⚠️ **Pending rotation (exposed in chat during setup):** Gemini/Google key,
    YouTube Data API v3 key, YouTube OAuth client secret, n8n API access token,
    Supabase DB password. Regenerate each at the provider, then `setSecret()`.

## Secrets vault (`org_secrets`) — three-layer model
1. **DB (source of truth):** `org_secrets` (migration `0005`) — org-bound key→value.
   Each value is **AES-256-GCM** encrypted *before* it reaches Postgres. The table
   is **service-role only**: RLS enabled, **zero grants** to `anon`/`authenticated`.
   Verified: an `anon` SELECT returns `401 permission denied`. A stolen DB dump is
   useless without `TOKEN_ENCRYPTION_KEY` (env-only). No policy, no client path in.
2. **Dashboard backend:** `app/src/lib/secrets/` (`getSecret`/`setSecret`/`hasSecret`/
   `listSecretKeys`/`deleteSecret`) is the only sanctioned door — server-only, uses
   the service-role admin client (`lib/supabase/admin.ts`) + the crypto module.
   `SECRET_KEYS` is a typed registry so a key can't be mistyped at runtime.
3. **n8n:** operational secrets the workflows call live in n8n's own encrypted
   credential vault (media-worker secret, Gemini key, Supabase service key, YouTube
   Data key, YouTube OAuth, `x-rf-secret` webhook secret) — n8n encrypts them with
   its own `N8N_ENCRYPTION_KEY`.

The **media-worker** also holds the Supabase service key (server-side env, gitignored
`/docker/media-worker/.supabase.env`) so it can upload clips to the private `clips`
Storage bucket. Same trust tier as n8n; never exposed to any client. Clip media is
served to the browser only via **short-lived signed URLs** minted server-side.

## Encryption at rest
- `app/src/lib/crypto/encryption.ts` — **AES-256-GCM** authenticated encryption.
  Ciphertext format `v1.<iv>.<authTag>.<data>` (base64url). Key = 32-byte
  `TOKEN_ENCRYPTION_KEY`. Used for the secrets vault (`org_secrets.value_ciphertext`),
  `platform_accounts.access_token/refresh_token`, and `n8n_connections.*_ciphertext`.
- Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## Row Level Security
- **RLS is enabled on every table**; rows are scoped by `org_id` via
  `auth_org_id()` (SECURITY DEFINER). A signed-in user only ever sees their org's
  rows. The service_role key (server-only, Phase 2+) bypasses RLS for trusted jobs.

## Authentication
- **Server-side auth.** Login runs as a Server Action; the browser posts only to
  the same-origin Next.js server, which talks to Supabase over the resilient
  client. The browser never calls Supabase directly.
- Sessions are httpOnly cookies managed by `@supabase/ssr`; middleware refreshes
  them and protects routes. The dashboard layout re-checks auth server-side.
- **Brute-force guardrail:** login is rate-limited (10 attempts / 5 min per
  email+IP) via `lib/guardrails/rate-limit.ts`.

## Resilient networking ("works under any circumstance")
- `app/src/lib/net/resilient-fetch.ts` forces DNS resolution through reliable
  public resolvers (Cloudflare/Google) with caching + OS fallback, and retries
  transient network/DNS errors. Wired into the Supabase **server** client.
- Result: the app keeps working even when the host's DNS is flaky for
  `*.supabase.co` — **no user-side DNS change required**. Middleware fails open on
  a network blip (auth is still enforced server-side by the layout).

## Guardrails (public / destructive / spend actions) — master prompt §9
- `require_publish_confirmation` (default **on**): publish actions become a
  pending confirmation instead of executing (Phase 3/4).
- `daily_post_limit`: enforced server-side before publishing.
- `evaluatePublishGuard()` in `lib/guardrails/policy.ts` returns
  `allow | needs_confirmation | blocked`. Guarded agent tools
  (`publish_now`, `schedule_post`, `update_settings`) always route through it.
- **Audit:** every agent write action is logged to `agent_actions` (Phase 4).
- All privileged operations run in Server Actions / Route Handlers; every external
  input is validated with `zod`.

## HTTP hardening
- Security headers on every response (`next.config.mjs`): `Content-Security-Policy`,
  `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
  `Permissions-Policy`, `Strict-Transport-Security`.
- Caddy terminates TLS (auto-HTTPS) in front of the app.

## Known follow-ups (tech debt)
- CSP currently allows `'unsafe-inline'`/`'unsafe-eval'` — tighten to nonce-based CSP.
- Rate limiter is in-memory (per-process) — move to a shared store (Redis) for
  multi-instance deploys.
- Rotate the Supabase DB password (it was shared in chat during setup).
