# Phase 1 — Done ✅ (2026-07-09)

**Skeleton & data spine** for Reels Factory. No dead buttons: every page is
reachable; Content Profile & Settings read/write to the DB.

## What shipped
- **Next.js 14 (App Router) RTL app** in `app/` — Arabic UI, Tailwind design system, currency toggle (USD/EGP), sidebar + topbar shell.
- **9 dashboard pages**, cross-linked:
  - `overview` — KPI tiles (link to their pages) + cost-scenario chart + getting-started.
  - `ideas` + `ideas/[id]` — seeded ideas with per-platform breakdown.
  - `tools` + `tools/[id]` — 33 seeded tools grouped by category + 4 cost scenarios.
  - `profile` — **Content Profile** form (fully working, zod-validated, persists).
  - `settings` — **Settings** form (automation level, platforms, AI providers, publish-confirmation guard) — fully working.
  - `pipeline`, `calendar`, `analytics`, `assistant` — reachable with clear "starts in Phase N" states.
- **Auth** — email/password + magic link (`@supabase/ssr`), protected routes via middleware, graceful setup notice when unconfigured.
- **Supabase** — full schema (`supabase/migrations/0001_schema.sql`), RLS + `auth_org_id()` + `handle_new_user` trigger (`0002_rls.sql`), seed (`seed.sql`: 5 ideas, 33 tools, 4 cost scenarios). Org-scoped from day 1 (multi-tenant-ready).
- **Deployment** — `docker-compose.yml` (web + Caddy auto-HTTPS), `Caddyfile`, app `Dockerfile` (standalone), `.env.example` (root + app), `scripts/dev.sh`.

## Verified
- `npm run typecheck` → pass
- `npm run lint` → pass
- `npm run build` → pass (16 routes; dashboard pages server-rendered on demand)

Not yet exercised live: auth + DB persistence — needs the owner's Supabase keys
(see below).

## How to run it (owner)
1. **Supabase** — create a free project, then in the SQL Editor run **in order**:
   `supabase/migrations/0001_schema.sql` → `0002_rls.sql` → `seed.sql`.
   (Full steps in `supabase/README.md`.)
2. **Env** — `cd app && cp .env.example .env.local`, fill:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
3. **Start** — `npm install && npm run dev` → open http://localhost:3000.
4. Create your owner user (Supabase → Authentication → Users, or sign up on `/login`).
   A `profiles` row is auto-created and linked to the demo org, so the seeded
   ideas/tools appear. Open `/profile` and `/settings` and save — it persists.

Full stack via Docker: `cp .env.example .env` (fill keys), `docker compose up -d --build`.

## Notes & follow-ups (see ROADMAP → Gotchas)
- DB types cover Phase 1 tables only; extend for later phases.
- No automated tests yet — add Vitest + a test per server action early in Phase 2.
- Next bumped to 14.2.35 (security patch).

## Next: Phase 2 — Pipeline & drafts (n8n)
Add n8n + media-worker to compose; `ingest-video`, `select-moments`,
`cut-and-reframe`; Pipeline page shows real source videos + draft clips from a
YouTube URL. **Paused for your review before starting.**
