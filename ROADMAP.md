# ROADMAP — ZAC ERP (Short-Form Video Automation ERP/CRM + AI Agent)

## Vision
A platform that runs a short-form video content operation end to end: an ERP/CRM
core to manage clients, projects, and content pipelines; an AI agent that plans,
generates, and iterates on media (scripts, prompts, images, videos, voices); and
deep **n8n** automation to orchestrate the whole flow. Built clean, extensible, and
self-documenting so every integration (AI providers, storage, platforms) plugs in
behind an interface without touching the core.

## Phases
- [x] **Phase 1 — Skeleton & data spine** — status: done (2026-07-09)
  - Next.js 14 App Router RTL shell (9 pages), Supabase schema + RLS + seed, auth, Content Profile & Settings wired, Docker Compose + Caddy.
  - _Acceptance:_ typecheck/lint/build pass; owner signs in, edits profile/settings (persists), all pages reachable. **Met** (pending owner's live Supabase keys to exercise auth/DB end-to-end).
- [ ] **Phase 2 — Core ERP/CRM** — status: not started
  - Clients, projects, content items, pipeline stages; CRUD behind services; repositories behind ports.
  - _Acceptance:_ manage a client → project → content item through the UI with tests on the domain services.
- [ ] **Phase 3 — AI Agent & Media Generation** — status: not started
  - AI provider adapters (LLM + media) behind ports, prompt/asset generation, Higgsfield integration, failover.
  - _Acceptance:_ agent produces a script + image/video asset for a content item; provider is swappable via config.
- [ ] **Phase 4 — n8n Automation & Orchestration** — status: not started
  - n8n adapter, webhooks, triggers, scheduled pipelines, idempotent job handling.
  - _Acceptance:_ a content item flows through an automated n8n pipeline end to end.
- [ ] **Phase 5 — Analytics, Hardening & Deployment** — status: not started
  - Dashboards/reporting, security hardening, load/perf passes, deployment.
  - _Acceptance:_ deployed environment, documented runbook, monitored, tests green.

## Current focus
Phase 2: **n8n live and connected.** Owner's Hostinger KVM 2 (Ubuntu 24.04, n8n via Traefik/HTTPS at `https://n8n.srv1818288.hstgr.cloud`) is connected to the dashboard — Test connection verified ✅, ufw firewall active. Next: finish server hardening (disable SSH password auth), add the media-worker (yt-dlp + ffmpeg), and build the first workflow (YouTube URL → draft clips).

## Backlog (prioritized)
- [ ] Choose DB + ORM (candidates: Postgres + Drizzle/Prisma) — needed before Phase 1 data layer — S
- [ ] Choose auth approach (candidates: Auth.js / custom JWT) — needed early in Phase 1 — S
- [ ] Decide LLM + media provider matrix and the port interfaces they implement — Phase 3 — M
- [ ] Define n8n integration contract (webhooks vs REST vs both) — Phase 4 — M

## Done log (newest first)
- 2026-07-10 — n8n live: owner's Hostinger KVM 2 provisioned, SSH'd in (key-based), ufw firewall enabled, and n8n (`https://n8n.srv1818288.hstgr.cloud`) connected to the dashboard — Test connection ✅ verified via Playwright. Secret stored encrypted. (server-side; no repo change)
- 2026-07-10 — Phase 2 start: per-client n8n connection — `n8n_connections` table (migration 0003, RLS), Settings UI (URL + encrypted secret + Test connection). Applied 0003 to live DB; verified save encrypts + persists — `supabase/migrations/0003_*`, `app/src/app/(dashboard)/settings/n8n-*` — commit: 00506df
- 2026-07-10 — UX pass: rich framer-motion animations across the dashboard + loading skeletons; verified live (login → dashboard) with 0 console errors — `app/src/components/motion/*`, pages, `loading.tsx` — commit: 3dda092
- 2026-07-10 — Security & resilience: server-side auth + DoH resilient fetch (works under any DNS), AES-256-GCM encryption, guardrails + security headers; verified logout/login live — `app/src/lib/{net,crypto,guardrails}/*`, `SECURITY.md` — commit: adc2472
- 2026-07-09 — Live end-to-end: applied schema+RLS+seed to the owner's Supabase, created owner user, verified dashboard with real data via Playwright — commit: c1858b7
- 2026-07-09 — Phase 1 (Skeleton & data spine): Next.js RTL app in `app/`, Supabase schema+RLS+seed, auth, Content Profile & Settings wired, Docker/Caddy. Verified typecheck/lint/build green — `app/**`, `supabase/**`, `docker-compose.yml`, `Caddyfile` — commit: 344f59f
- 2026-07-09 — Established engineering constitution & project governance (docs + tooling config, no feature code) — CLAUDE.md, ROADMAP.md, DECISIONS.md, CHANGELOG.md, CONVENTIONS.md, ARCHITECTURE.md, README.md, docs/*, tsconfig/eslint/prettier/editorconfig/gitignore/gitattributes/commitlint/.env.example/package.json/Makefile — commit: b903eb4

## Lessons learned
- 2026-07-10 — **Server→Client props:** a Server Component cannot pass a function/component (e.g. a Lucide icon) to a Client Component — pass a rendered element (`<Icon/>` as ReactNode) instead. Typecheck/build pass but it crashes at runtime, so verify in the browser (Playwright), not just `next build`.
- 2026-07-10 — **Perceived perf:** most "clicking a page hangs" in `next dev` is on-demand route compilation (gone in production). Add `loading.tsx` skeletons for instant feedback regardless.
- 2026-07-09 — **Resilience under flaky DNS:** the owner's network intermittently fails to resolve `*.supabase.co`. Fix = (a) server-side auth so the browser only talks to localhost, (b) a resilient server fetch that resolves via **DNS-over-HTTPS (Cloudflare 443)** + retry, wired into the Supabase server client. No user-side DNS change needed. Gotcha: a custom undici `connect.lookup` MUST honour `options.all` (return `[{address,family}]`) or you get `ERR_INVALID_IP_ADDRESS: undefined`.
- 2026-07-09 — **Middleware must be refresh-only.** Redirecting from middleware based on a possibly-failing `getUser()` causes redirect loops under flaky networking. Enforce auth in the server layout instead.
- 2026-07-09 — **supabase-js typing:** declare DB row shapes as `type` aliases, not `interface`. Interfaces are not assignable to `Record<string, unknown>`, so `GenericSchema` inference silently degrades every row to `any`. Adding `Relationships: []` per table is also required.
- 2026-07-09 — **Next.js prerender:** any client page using `useSearchParams()` must be wrapped in `<Suspense>` (split into a server `page.tsx` + client form) or `next build` fails prerendering.
- 2026-07-09 — **next/font/google** fetches fonts at build time (network dependency → build timeout here). Preferred a `<link>` + system-font fallback for robustness; silence the lint rule with a reasoned `eslint-disable`.
- 2026-07-09 — **Environment:** pnpm/docker not available; `npm`/`node`/`npx` had to be added to the lean-ctx shell allowlist (`lean-ctx allow ...`). The Bash tool's `_lc` wrapper breaks on pipes/heredocs — use `ctx_shell` or PowerShell for builds.
- 2026-07-09 — Governance and the memory loop are set up before any feature code, so every future session starts by reading `CLAUDE.md` + `ROADMAP.md` + `DECISIONS.md` and ends by updating them. Keep this discipline; it is what keeps the codebase coherent.

## Gotchas & tech debt
- 2026-07-09 — Governance-level root `tsconfig.json`/`eslint.config.mjs` still point at a non-existent root `src/`; the real app tooling now lives in `app/`. Root scripts delegate to `app`. — Low impact — Tidy or remove root configs when convenient.
- 2026-07-09 — DB types in `app/src/types/db.ts` are hand-written and cover Phase 1 tables only; other tables (clips/posts/metrics/jobs/agent_*) exist in SQL but are untyped in the client. — Medium — Generate types via Supabase CLI or extend by hand as each phase uses them.
- 2026-07-09 — No automated tests yet (constitution §7 wants a test per server action). — Medium — Add Vitest + tests for `saveContentProfile`/`saveSettings` early in Phase 2.
- 2026-07-09 — `recharts@2` and `eslint@8` show deprecation warnings (still stable). — Low — revisit at a major-version bump.
- 2026-07-09 — Live end-to-end (auth + DB persistence) is unverified locally because it needs the owner's Supabase project keys. Build/typecheck/lint are green. — Medium — owner runs migrations + sets `.env.local` to confirm.

## Open questions
- Package manager: pnpm assumed (ADR-004). Confirm or switch to npm before Phase 1 install.
- Test runner: Vitest assumed (ADR-005). Confirm before writing the first tests.
- Hosting target for Phase 5 (Vercel / self-host / other)?
