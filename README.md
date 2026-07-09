# Reels Factory — Content Automation Command Center

An ERP/CRM + automation control panel + AI-agent workspace for a short-form video
business (turning long videos into vertical Shorts/Reels/TikToks). UI is **Arabic
(RTL)**; all code/identifiers are English.

> **Status:** Phase 1 (Skeleton & data spine) complete. See `ROADMAP.md` for the plan
> and `PHASE_1_DONE.md` for what shipped.

## What Phase 1 includes
- Next.js 14 (App Router) + TypeScript + Tailwind RTL dashboard shell — all 9 pages reachable and cross-linked.
- Supabase Postgres schema (full data spine) + Row Level Security + seed (5 ideas, 33 tools, 4 cost scenarios).
- Auth (email/password + magic link) with protected routes.
- **Content Profile** and **Settings** pages fully working (read/write to DB).
- Docker Compose (web + Caddy auto-HTTPS) + `.env.example` + this README.

## Tech stack
Next.js 14 · React 18 · TypeScript (strict) · Tailwind · Supabase (`@supabase/ssr`) ·
recharts · lucide-react · zod. Reverse proxy: Caddy. Package manager: **npm**
(see `DECISIONS.md` ADR-008).

## Repository layout
```
app/           Next.js application (src/app routes, components, lib, types)
supabase/      migrations (schema + RLS) and seed.sql
n8n/           workflow exports (Phase 2)
docker-compose.yml, Caddyfile   deployment
.env.example   environment reference
```

## Run locally (Phase 1)
Requires **Node ≥ 20**. Two steps:

1) **Set up Supabase** — follow [`supabase/README.md`](./supabase/README.md):
   create a project, run `migrations/0001_schema.sql`, `migrations/0002_rls.sql`,
   then `seed.sql`, and copy your keys.

2) **Start the app:**
   ```bash
   cd app
   cp .env.example .env.local     # fill NEXT_PUBLIC_SUPABASE_URL / ANON / SERVICE_ROLE
   npm install
   npm run dev                    # http://localhost:3000
   ```
   Or from the repo root: `npm run setup && npm run dev`.
   Or via bash: `bash scripts/dev.sh`.

Create your owner user in Supabase (Authentication → Users) or sign up on the login
page. A `profiles` row is auto-created and linked to the demo org, so the seeded
data appears. Open `/profile` and `/settings` — edits persist to the DB.

> If Supabase isn't configured yet, the app still boots and shows a setup notice
> instead of crashing.

## Run the full stack (Docker)
```bash
cp .env.example .env             # fill Supabase keys (+ APP_DOMAIN for HTTPS)
docker compose up -d --build     # web + caddy
```

## Documentation & governance
`CLAUDE.md` (engineering constitution) · `ROADMAP.md` · `DECISIONS.md` (ADRs) ·
`CONVENTIONS.md` · `ARCHITECTURE.md` · `CHANGELOG.md`.
