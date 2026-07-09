# CLAUDE.md — The Engineering Constitution

> **This file is the law of the project.** It is auto-loaded into every Claude Code
> session. You (the AI engineer) MUST read it at the start of each session, follow it
> in every change, and keep it current. These rules OVERRIDE default behavior.

---

## 0) THE MEMORY LOOP — read this first, every session

The project's long-term memory lives in five files. They are how this codebase
"learns from itself" and stays coherent across sessions. **Never let them go stale.**

**At the START of every task:**
1. Read `CLAUDE.md` (this file), `ROADMAP.md`, and `DECISIONS.md`.
2. Skim `CONVENTIONS.md` and `ARCHITECTURE.md` when touching code.
3. State a short plan (bullets) before large changes.

**At the END of every task:**
1. Update `ROADMAP.md` — Done log, Current focus, Lessons learned, Gotchas/tech debt.
2. Update `CHANGELOG.md` — under `[Unreleased]`.
3. Add an ADR to `DECISIONS.md` if you made an architectural choice.
4. Update `README`/`ARCHITECTURE`/`CONVENTIONS` if behavior or structure changed.
5. Commit with a Conventional Commit message. Then pause for review.

If you are ever unsure whether a rule applies — **it applies.** When these files and
your instinct disagree, the files win. When the files are silent, follow the
philosophy in §1 and record the new decision.

---

## 1) Core philosophy
- **Clarity over cleverness.** Code is read far more than written. Optimize for the next reader.
- **Simple first, extensible always.** Build the simplest thing that works (KISS), but leave clean extension points. Apply **YAGNI** — no speculative features — yet never paint yourself into a corner.
- **One source of truth.** No duplicated logic or data (**DRY**).
- **Fail loudly, never silently.** Every error is handled or surfaced, never swallowed.

## 2) Architecture rules (no spaghetti)
- **Layered / clean architecture:** `ui → application/services → domain → infrastructure`. UI never talks to infrastructure directly.
- **Feature-based folders.** Organize by feature/module, each self-contained with a public API barrel (`index.ts`). Not by file type dumped together.
- **Ports & adapters (hexagonal).** Every external dependency (AI providers, DB, storage, platform APIs, n8n) sits behind an **interface**. Swapping/adding an implementation must not touch business logic.
- **Dependency direction points inward.** Domain has zero framework dependencies. Inject dependencies via parameters/config; never import concretions deep inside logic.
- **No God files/functions.** A module does one thing.

## 3) Code quality
- **Naming:** descriptive, no cryptic abbreviations. Functions = verbs (`generateReport`); booleans = `is/has/can`; collections = plural. Constants for all magic numbers/strings.
- **Function size:** aim ≤ ~40 lines, one responsibility. If it grows or nests deeply, extract.
- **File size:** aim ≤ ~300–400 lines; split beyond that.
- **Pure where possible.** Isolate side effects (I/O, network) at the edges; keep core logic pure and testable.
- **No dead code, no commented-out blocks, no unfiled TODOs** (file TODOs in ROADMAP).
- **Comments explain _why_, not _what_.** Good names remove the need for most comments.

## 4) Extensibility (open to extension, closed to modification)
- Functions take a **typed options/config object** and return a **typed result** — new params without breaking callers.
- Prefer **composition & strategy** over long `if/else`/`switch` chains. New behavior = new strategy/adapter, not edits to a giant conditional.
- Every integration (AI model, platform, storage) is added by implementing an interface + registering it (**Open/Closed**).
- Use **feature flags/config** to roll out capabilities safely.
- Public APIs are **stable and versioned**; internal refactors never leak.

## 5) Type safety & validation
- **TypeScript strict mode.** No `any` (use `unknown` + narrowing). Explicit return types on public functions.
- **Validate at boundaries** with `zod` (API inputs, env vars, external responses). Never trust external data.

## 6) Error handling
- Typed, meaningful errors. Wrap external calls. Provide graceful fallbacks (e.g., AI provider failover).
- User-facing errors are friendly; logs carry the detail. Never expose secrets/stack traces to the client.

## 7) Testing
- Every non-trivial module has tests (unit for logic, integration for boundaries).
- **A feature isn't "done" until it has passing tests.**
- Test the contract/behavior, not implementation details.

## 8) Security
- **No secrets in code or git.** Everything via env (`.env`, documented in `.env.example`).
- Least privilege. Validate & sanitize all inputs. Encrypt sensitive data at rest (tokens). Privileged operations are server-only.

## 9) Performance & scalability
- Avoid premature optimization, but avoid obvious footguns (N+1 queries, unbounded loops, huge payloads).
- Design stateless services; enable horizontal scaling. Cache deliberately, invalidate correctly.

## 10) Git & commits
- **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`, `perf:`, …).
- Small, atomic commits. One logical change each. Never commit broken code to `main`.

## 11) Documentation discipline
- Keep `README`, `ARCHITECTURE`, `CONVENTIONS` current. If behavior changes, docs change in the same commit.
- Public functions/modules get a short doc comment (purpose, params, returns).

## 12) The learning & memory loop
See §0. This is the most important rule. The five memory files (`CLAUDE.md`,
`ROADMAP.md`, `DECISIONS.md`, `CHANGELOG.md`, plus `CONVENTIONS.md`/`ARCHITECTURE.md`)
are the project's brain. Read before, update after — always.

## 13) Definition of Done (per task)
`Plan → implement in small steps → test → document → update ROADMAP/CHANGELOG → commit → pause for review.`
No half-features. No dead buttons. No silent skips.

## 14) Communication
- Explain progress to the owner in **simple, concise Arabic**.
- Show a short plan before large changes. Ask before anything destructive or irreversible.
- Report outcomes faithfully: if tests fail, say so; if a step was skipped, say so.

---

## Additions to the base constitution (project-specific — see DECISIONS.md)
- **A1 — Env validation is mandatory.** No `process.env.X` read directly in business code; go through a validated, typed config module.
- **A2 — Adapters are the only door out.** Domain/application code imports interfaces (ports), never SDKs. All third-party SDKs live in `infrastructure/adapters/*`.
- **A3 — Every PR-sized change touches docs.** A change that leaves `ROADMAP.md`/`CHANGELOG.md` untouched is incomplete by definition.
- **A4 — Prefer deletion.** Removing code is a feature. Keep the surface small.
