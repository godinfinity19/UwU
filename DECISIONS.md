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
