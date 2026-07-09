# DECISIONS — Architecture Decision Records

Newest decisions can be appended at the bottom. Each records context, the choice,
alternatives, and consequences. Reference ADRs from code/docs by number.

---

## ADR-001: Adopt an engineering constitution & governance
- Date: 2026-07-09
- Status: accepted
- Context: A new project (short-form video automation ERP/CRM + AI agent) needs to stay clean, extensible, and coherent as it grows across many AI sessions.
- Decision: Establish `CLAUDE.md` (constitution) + a living memory system (`ROADMAP`, `DECISIONS`, `CHANGELOG`, `CONVENTIONS`, `ARCHITECTURE`) read at the start and updated at the end of every task. No feature code this session.
- Alternatives considered: Start coding immediately (rejected — leads to spaghetti and lost context across sessions); lighter README-only docs (rejected — no enforced memory loop).
- Consequences: Every session pays a small read/update tax in exchange for long-term coherence. The five files must never go stale.

## ADR-002: TypeScript strict + Next.js (App Router) as stack direction
- Date: 2026-07-09
- Status: accepted
- Context: Need a typed, full-stack, server-capable framework for an ERP/CRM with UI, APIs, and background/orchestration hooks.
- Decision: Target Next.js (App Router) with TypeScript in strict mode (plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, etc.). Scaffolded in the build session, not now.
- Alternatives considered: Remix, plain Node + separate SPA, SvelteKit (rejected — Next.js best fits the team's ecosystem and server/UI colocation needs).
- Consequences: Commit to the React/Next ecosystem; strict TS raises the quality floor and the initial friction.

## ADR-003: Hexagonal (ports & adapters) + feature-based, layered structure
- Date: 2026-07-09
- Status: accepted
- Context: Many external integrations (AI providers, media gen, storage, n8n, DB) must be swappable without touching business logic.
- Decision: Layered architecture (`ui → application → domain → infrastructure`) with ports (interfaces) for every external dependency and adapters as the only place SDKs live. Feature-based folders with barrels.
- Alternatives considered: MVC-by-file-type (rejected — poor boundaries), direct SDK use in services (rejected — violates Open/Closed, hard to test/swap).
- Consequences: A little more indirection up front; large payoff in testability and extensibility.

## ADR-004: Package manager — pnpm
- Date: 2026-07-09
- Status: accepted
- Context: Need a fast, disk-efficient, strict package manager.
- Decision: Use **pnpm** (pinned via `packageManager` in `package.json`).
- Alternatives considered: npm (fine, slower/less strict), yarn (extra config). 
- Consequences: Contributors need pnpm installed. Trivially switchable — only docs/scripts wording depends on it. Confirm with owner before first install (ROADMAP open question).

## ADR-005: Tooling — ESLint flat config, Prettier, Vitest
- Date: 2026-07-09
- Status: accepted
- Context: Need enforced style/correctness and a test runner.
- Decision: ESLint **flat config** (`eslint.config.mjs`) with `typescript-eslint` type-checked rules; Prettier for formatting; Vitest for tests.
- Alternatives considered: Legacy `.eslintrc` (rejected — deprecated direction), Jest (heavier, slower ESM story than Vitest).
- Consequences: Dev deps are referenced but installed in the build session; running lint/test before install will fail (documented in ROADMAP gotchas).

## ADR-006: Boundary validation with zod
- Date: 2026-07-09
- Status: accepted
- Context: External data (API inputs, env, third-party responses) must never be trusted.
- Decision: Validate all boundaries with `zod`; derive types via `z.infer`; a single validated config module wraps `process.env`.
- Alternatives considered: Manual guards (error-prone), class-validator (heavier, decorator-based).
- Consequences: One dependency; strong runtime safety and single-source types.

## ADR-007: Conventional Commits + commitlint
- Date: 2026-07-09
- Status: accepted
- Context: Need a readable, automatable git history.
- Decision: Enforce Conventional Commits via `commitlint.config.js`.
- Alternatives considered: Freeform messages (rejected — no automation, inconsistent history).
- Consequences: Slight authoring discipline; enables changelog automation and clear history.

## ADR-008: Package manager — npm (supersedes ADR-004 pnpm, for now)
- Date: 2026-07-09
- Status: accepted
- Context: The build machine has Node 24 + npm 11 but no pnpm installed. The owner wants momentum without an extra install step.
- Decision: Use **npm** for the app (`app/package.json` + `package-lock.json`). Docker and scripts use npm.
- Alternatives considered: Install pnpm via corepack (extra step now); keep pnpm from ADR-004 (blocked by environment).
- Consequences: ADR-004 is superseded in practice. Switching back to pnpm later is trivial (regenerate lockfile). Governance root configs that referenced pnpm are updated.

## ADR-009: Reels Factory app lives in `/app` (monorepo-style layout)
- Date: 2026-07-09
- Status: accepted
- Context: The master prompt specifies infra files at the repo root and the Next.js app under `/app`, alongside `/supabase` and `/n8n`.
- Decision: Root holds governance docs + infra (`docker-compose.yml`, `Caddyfile`, `.env.example`). The self-contained Next.js app is in `/app` with its own `package.json`, config, and Dockerfile. Root `package.json` delegates scripts into `app`.
- Alternatives considered: App at repo root (simpler but deviates from the spec and mixes infra with app); npm/pnpm workspaces (adds complexity, complicates the Docker build context).
- Consequences: Clean Docker context (`build: ./app`); two `package.json` files (root orchestrator + app).

## ADR-010: Multi-tenant-ready schema, single-tenant v1 via a demo org
- Date: 2026-07-09
- Status: accepted
- Context: v1 is single-tenant but must be designed for multi-tenancy (org isolation) from day 1.
- Decision: Every table carries `org_id`. RLS scopes rows by org via `auth_org_id()` (SECURITY DEFINER, reads the caller's `profiles.org_id`). A `handle_new_user` trigger auto-creates a `profiles` row and assigns every new user to the demo org `00000000-…-000000000001`, so seeded data is visible immediately.
- Alternatives considered: No org_id in v1 (costly migration later); a real `orgs` table now (unneeded for v1).
- Consequences: v2 multi-tenancy is a policy/onboarding change, not a schema rewrite. Seed data is tied to the demo org.

## ADR-011: Graceful degradation when Supabase is unconfigured
- Date: 2026-07-09
- Status: accepted
- Context: The owner runs the app before wiring Supabase; a hard crash is a poor first experience.
- Decision: Env is validated lazily; when Supabase vars are absent, middleware passes through and the dashboard renders a `SetupNotice` with setup steps instead of throwing.
- Alternatives considered: Fail hard at boot (worse DX); mock data (misleading).
- Consequences: The app always boots; DB-backed pages clearly signal the missing setup.
