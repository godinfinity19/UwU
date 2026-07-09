# ROADMAP — ZAC ERP (Short-Form Video Automation ERP/CRM + AI Agent)

## Vision
A platform that runs a short-form video content operation end to end: an ERP/CRM
core to manage clients, projects, and content pipelines; an AI agent that plans,
generates, and iterates on media (scripts, prompts, images, videos, voices); and
deep **n8n** automation to orchestrate the whole flow. Built clean, extensible, and
self-documenting so every integration (AI providers, storage, platforms) plugs in
behind an interface without touching the core.

## Phases
- [ ] **Phase 1 — Foundation & Scaffold** — status: not started
  - Next.js (App Router) app, strict TS, zod-validated config, base layered/hexagonal skeleton, DB layer behind a port, auth, CI-ready scripts.
  - _Acceptance:_ app boots, `lint`/`typecheck`/`test` pass, one vertical slice (e.g. health + a trivial domain entity) proves the layers.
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
Governance session complete. Next: Phase 1 (Foundation & Scaffold) — awaiting the build master prompt.

## Backlog (prioritized)
- [ ] Choose DB + ORM (candidates: Postgres + Drizzle/Prisma) — needed before Phase 1 data layer — S
- [ ] Choose auth approach (candidates: Auth.js / custom JWT) — needed early in Phase 1 — S
- [ ] Decide LLM + media provider matrix and the port interfaces they implement — Phase 3 — M
- [ ] Define n8n integration contract (webhooks vs REST vs both) — Phase 4 — M

## Done log (newest first)
- 2026-07-09 — Established engineering constitution & project governance (docs + tooling config, no feature code) — CLAUDE.md, ROADMAP.md, DECISIONS.md, CHANGELOG.md, CONVENTIONS.md, ARCHITECTURE.md, README.md, docs/*, tsconfig/eslint/prettier/editorconfig/gitignore/gitattributes/commitlint/.env.example/package.json/Makefile — commit: b903eb4

## Lessons learned
- 2026-07-09 — Governance and the memory loop are set up before any feature code, so every future session starts by reading `CLAUDE.md` + `ROADMAP.md` + `DECISIONS.md` and ends by updating them. Keep this discipline; it is what keeps the codebase coherent.

## Gotchas & tech debt
- 2026-07-09 — Tooling configs (eslint/prettier/vitest) reference dev dependencies that are **not installed yet** — they are the contract, installed in the build session. Running `pnpm lint`/`test` now will fail until `pnpm install` runs against a populated `package.json`. — Low impact — Install in Phase 1.
- 2026-07-09 — `tsconfig.json` `include` points at `src/` which does not exist yet — `tsc` will report "no inputs" until Phase 1 adds source. — Low impact — Resolves in Phase 1.

## Open questions
- Package manager: pnpm assumed (ADR-004). Confirm or switch to npm before Phase 1 install.
- Test runner: Vitest assumed (ADR-005). Confirm before writing the first tests.
- Hosting target for Phase 5 (Vercel / self-host / other)?
