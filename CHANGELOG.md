# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/). Commits: Conventional Commits.

## [Unreleased]

### Added
- **Phase 1 — Skeleton & data spine (2026-07-09):**
  - Next.js 14 (App Router) app in `app/` — RTL Arabic shell, all 9 dashboard pages reachable and cross-linked (overview, ideas, pipeline, calendar, analytics, tools, profile, settings, assistant).
  - Supabase full schema (`supabase/migrations/0001_schema.sql`) + RLS & auth trigger (`0002_rls.sql`) + seed (`seed.sql`: 5 ideas, 33 tools, 4 cost scenarios).
  - Auth: email/password + magic link via `@supabase/ssr`, protected routes via middleware, graceful setup notice when unconfigured.
  - Content Profile & Settings pages fully wired (read/write to DB, zod-validated server actions).
  - Overview KPIs + cost-scenario chart (recharts); Ideas & Tools list/detail from seed; USD/EGP currency toggle.
  - Deployment: `docker-compose.yml` (web + Caddy), `Caddyfile`, app `Dockerfile` (standalone), root `.env.example`, `app/.env.example`, `scripts/dev.sh`.
  - Verified: `npm run typecheck`, `npm run lint`, `npm run build` all pass.
- Engineering constitution `CLAUDE.md` with the 14 core rule sections plus project-specific additions (2026-07-09).
- Living memory system: `ROADMAP.md` (vision + 5 phases), `DECISIONS.md` (ADR-001…011), `CONVENTIONS.md`, `ARCHITECTURE.md` (2026-07-09).
- Documentation stubs: `docs/api.md`, `docs/agent.md`, `docs/deployment.md`; `supabase/README.md`, `n8n/README.md` (2026-07-09).
- Tooling & config: strict `tsconfig.json`, ESLint, Prettier, `.editorconfig`, `.nvmrc`, `commitlint.config.js`, `.gitignore`, `.gitattributes` (2026-07-09).

### Changed
- Package manager switched pnpm → npm (ADR-008); root `package.json` now orchestrates the `app/` workspace.
- `README.md` rewritten for Reels Factory with run instructions.
- Bumped Next.js to 14.2.35 (security patch, advisory 2025-12-11).

### Security
- **Audited: no secrets in git or on GitHub** (no remote; `.env.local` gitignored). (2026-07-09)
- Server-side auth: login is a Server Action; the browser only talks to localhost. (2026-07-09)
- **Resilient networking** (`lib/net/resilient-fetch.ts`): Supabase calls resolve DNS over DNS-over-HTTPS (Cloudflare 443) with cache + OS fallback + retry — the app works even when the host's DNS is flaky, **no user-side DNS change needed**. (2026-07-09)
- AES-256-GCM encryption at rest for secrets/tokens (`lib/crypto/encryption.ts`) + `TOKEN_ENCRYPTION_KEY`. (2026-07-09)
- Guardrails: publish-confirmation/daily-limit policy (`lib/guardrails/policy.ts`), brute-force rate limiting on login (`lib/guardrails/rate-limit.ts`), and HTTP security headers (CSP, HSTS, X-Frame-Options…) in `next.config.mjs`. Documented in `SECURITY.md`. (2026-07-09)
- Middleware is refresh-only (no redirects) → loop-proof under flaky auth checks. (2026-07-09)

### Added
- **media-worker** (`media-worker/`): a secure Node HTTP service around **yt-dlp + ffmpeg** (download ≤1080p + auto-subtitles → transcript, cut+crop to 9:16, cleanup). No shell (execFile with arg arrays), shared-secret auth — safer than the community "Execute Command" workflows. Deployed on the n8n network. **Verified end-to-end live** (download + Arabic transcript + 9:16 clip + cleanup). (2026-07-10)
- **YouTube-on-datacenter-IP solved, free & permanent:** a persistent Chromium container (linuxserver/chromium behind Traefik+SSL at `browser.srv…hstgr.cloud`) that the owner logs into once; the media-worker reads **live auto-refreshing cookies** from its profile (`--cookies-from-browser`). Combined with the **bgutil PO-token provider** + **Deno** JS runtime + **EJS** remote components (`--remote-components ejs:github`) this fully bypasses YouTube's bot check — no manual cookie export, no proxy, no cost. (2026-07-10)
- **"الاتصال والحسابات" (Connections & Accounts) page:** dedicated sidebar page where each client connects their own n8n with just **URL + n8n API key**. Save & Test validates via the n8n public API (`/api/v1/workflows` with `X-N8N-API-KEY`); the webhook shared secret is **auto-generated** and stored encrypted; API key stored encrypted. Migration `0004` adds `api_key_ciphertext` + `workflows_installed`. Platform-account cards (YouTube/TikTok/Facebook) placeholdered for Phase 3. The n8n card moved here out of Settings. Verified live end-to-end (renders, 0 console errors, n8n gone from Settings). (2026-07-10)
- **Phase 2 start — per-client n8n connection:** each org connects its own n8n server. `n8n_connections` table (migration `0003`, RLS, unique per org), UI (n8n URL + **Test connection**), secrets stored **encrypted** (AES-256-GCM). Owner's live n8n (`https://n8n.srv1818288.hstgr.cloud`) provisioned (Hostinger KVM2), firewalled (ufw), and connected. (2026-07-10)

### UI
- Rich motion with framer-motion: staggered + counting KPIs, spring-hover cards, page transitions, a sliding sidebar active pill, and a login entrance. (2026-07-10)
- `(dashboard)/loading.tsx` skeleton for instant navigation feedback (the dev-mode compile lag disappears in production builds). (2026-07-10)

### Fixed
- KPI icons passed as rendered elements (ReactNode), not component functions — a Server Component can't pass a function to a Client Component. (2026-07-10)
- Row types declared as `type` (not `interface`) so supabase-js infers Row shapes instead of `any`.
- Login page wrapped in a Suspense boundary (fixes `useSearchParams` prerender).
- Login form surfaces the real auth error (email not confirmed vs invalid credentials).
- Custom DNS lookup returns the array shape undici expects with `{ all: true }` (fixes `ERR_INVALID_IP_ADDRESS`).

### Removed
- _none yet_
