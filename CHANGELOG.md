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

### Fixed
- Row types declared as `type` (not `interface`) so supabase-js infers Row shapes instead of `any`.
- Login page wrapped in a Suspense boundary (fixes `useSearchParams` prerender).

### Removed
- _none yet_
