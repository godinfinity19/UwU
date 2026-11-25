# CLAUDE.md — The Engineering Constitution

> **This file is the law of the project.** It is auto-loaded into every Claude Code
> session. You (the AI engineer) MUST read it at the start of each session, follow it
> in every change, and keep it current. These rules OVERRIDE default behavior.

---

## 0) THE MEMORY LOOP — read this first, every session

The project's long-term memory lives in six files (named in §12). They are how this codebase
"learns from itself" and stays coherent across sessions. **Never let them go stale.**

**At the START of every task:**
0. Read **`ISSUES.md`** — the living register. It is what is broken *right now*, the
   traps that will bite again if forgotten, the weak logic, and the mistakes already
   made. Read it before touching anything; a trap you re-trigger is a trap that was
   written down and skipped.
1. Read `CLAUDE.md` (this file), `ROADMAP.md`, and `DECISIONS.md`.
2. Skim the "Harvested notes" section below (architecture, conventions, security, design, OAuth) and `docs/MASTER_OVERVIEW.md` when touching code.
3. Load every skill whose description matches the task (§15), then state a short plan (bullets) before large changes.
4. **Before assigning any new ADR or issue number,** read the id banner at the top of `ISSUES.md`.
5. **Another tool or model?** OpenCode reads `AGENTS.md`, not this file — `opencode.json` loads this file for it,
   and `AGENTS.md` points every agent here and to `REMASTER-PLAN/HANDOFF.md` (where the work stands, how to run it). `phase0-security` was merged into `main` on 2026-10-22 and the two registers are now one, but some ids are burned (never used, never reused) and four rows were renumbered (`main`'s old `CL-11…14` are `CL-24…27`).

**At the END of every task:**
0. Update **`ISSUES.md`** — move what you closed (with the commit that closed it),
   add what you found even if you did not fix it, and add any mistake you made to
   §5. An unwritten mistake repeats.
1. Update `ROADMAP.md` — Done log, Current focus, Lessons learned, Gotchas/tech debt.
2. Update `CHANGELOG.md` — under `[Unreleased]`.
3. Add an ADR to `DECISIONS.md` if you made an architectural choice.
4. Update `docs/MASTER_OVERVIEW.md` (and the "Harvested notes" section here) if behavior or structure changed.
5. Commit with a Conventional Commit message. Then pause for review. **Run `git status` first:** the memory files live at the repo root, so a path-scoped `git add app docs supabase` silently leaves them behind (ISSUES `ME-15`).

**ONE WRITER PER MEMORY FILE (ADR-047).** Analysis from a parallel session arrives as a
prompt; **you** — the session holding the branch — are the only one who writes
`ISSUES.md`, `DECISIONS.md`, `CHANGELOG.md` and `ROADMAP.md`. Two authors on a file whose
whole value is *being the single answer* is a contradiction, and it has already produced
two id collisions in one day. Corollaries: **an id is never reused and never duplicated** —
a finding that is already registered is merged into its existing row with its new evidence,
never re-filed under a second number; and **a `file:line` in any plan is a claim, not a
measurement** — re-check it against the tree before you write it down (ME-10).

**THE LOOP HAS A MACHINE NOW.** `node scripts/memory-check.mjs` derives what the memory
files claim and fails on a contradiction. It runs as `pre-push` and in the Deploy workflow (CI
runs only when asked since ADR-128), so a stale `ISSUES.md`/`CHANGELOG.md` blocks the push
rather than being noticed three sessions later.
`npm run memory` to read it, `npm run memory:strict` for the gate's own answer.

**CITE THE GRAPH, DO NOT CITE HAVING RUN IT.** `graphify update .` is necessary and not
sufficient: from the outside, a session that consulted the graph and one that ignored it
produce identical reports. So **every report carries a `Graph findings` section** stating
(a) which hyperedge(s) you pulled for the area you touched, by id or label; (b) which files
that hyperedge named **that a plain text search would not have found**; (c) whether the
post-change graph shows **edges you did not intend** — an unintended edge is coupling that
just leaked in, and it is fixed before the chapter closes; and (d) `EXTRACTED` vs
`INFERRED` for anything you relied on — an `INFERRED` edge is the tool's guess and **may
not be cited as fact without opening the file**. If the graph told you nothing useful,
**say that explicitly**. "I ran it" is not a finding. (Remember `graphify-out/` is
gitignored, so `.gitignore`-respecting search tools report it absent — ME-3.)

**ONE APPEND-ONLY SESSION BLOCK.** At the end of every session, append one block to
`REMASTER-PLAN/SESSION-LOG.md` (create it if absent) in the fixed YAML-in-Markdown shape
that file's own header specifies. **Nothing there is ever edited or deleted — append only**,
because it feeds a journal kept outside this repo and a rewritten history is not a journal.
Every non-trivial judgement gets an entry *including the ones that went nowhere* — a
rejected option with its reason is worth as much as an accepted one — `kind: mistake` is
mandatory whenever you got something wrong (alongside its `ME-*` row: the journal keeps the
story, `ISSUES.md` keeps the lesson), **`why` may never be empty**, and it is written in
**English** because it is translated on the way out. **`memory-check` fails a block it cannot read**
(`scripts/session-log-lint.mjs`, `W-26`): a one-line value may not hold `": "` or open with a backtick, a
bracket or a quote it does not close — put such text in a folded value (`why: >-`, the text on the lines
below). The first seven blocks are frozen as written; four of them are not valid YAML.

If you are ever unsure whether a rule applies — **it applies.** When these files and
your instinct disagree, the files win. When the files are silent, follow the
philosophy in §1 and record the new decision.

---

## 0.1) PROJECT IDENTITY — the Automation Control Plane (UWUMAT3 / UwUMat9)

This platform is an **engine-agnostic automation control plane** — "the automation control plane", «طبقة التحكم في الأتمتة»; its brand line is **"Control the Eco" · "Eco Controller"** («تحكّم في منظومتك» · «متحكّم المنظومة», **ADR-082** — the brand speaks, the description stays) (**ADR-079**, 2026-10-24; it was "the broker" / «السمسار» before, and older docs, ADRs and the migrations `0016`/`0018` still say so) (`REMASTER-PLAN/UWUMAT3-BROKER-MASTER-PLAN.ar.md`), **not** a single-workflow tool and **never** dependent on `n8n` to run its own core:
- **What the control plane does:** A business owner (supermarket, clothing store, company, or content creator) subscribes $\rightarrow$ the control plane either auto-provisions a dedicated server for them — **sold through us as resellers from our own provider account (Contabo first, month by month — ADR-081), in one of two modes (ADR-080, the owner's licence decision): *managed* — we install `n8n` and keep it closed, the customer sees settings, status, insights and analytics through our UI, never the inside of a workflow; or *self-managed* — the customer installs `n8n` himself on a fresh image and can revoke our access (ISSUES `PRD-11`)** — or connects their existing automation account (**`n8n`**, **`Zapier`**, **`Albato`**, **`Make`**) via official APIs $\rightarrow$ installs the chosen workflow template (or builds one via **RAG AI** / **Contact Sales**) $\rightarrow$ prompts the customer for the exact permissions needed across interchangeable **Multi-Provider Capability Slots** (**Google Cloud**, **Microsoft Azure/365**, **Amazon AWS**, **Meta**, **TikTok**, **Notion**, **ERP/Accounting/POS**) $\rightarrow$ presents a simplified, workflow-specific control UI — **English primary, Arabic complete (ADR-057)** — while keeping their automation running 24/7 (plus full **Documentation & Self-Service Mode** for power users).
- **Strict Separation of Core vs. Target Engines & Add-ons:**
  1. **Our Core Platform (`app/` on Cloudflare Workers + Supabase) does NOT need `n8n` to function.** `n8n`, `Zapier`, `Albato`, and `Make` are external target engines controlled through pluggable API adapters.
  2. **A testbed is where we play a test customer** to validate workflow templates and engine integrations. **Today it is customer zero's server:** ADR-056 settles the model — a server per customer, and the owner's own channel is customer zero. The Oracle Cloud Free Tier VM was abandoned on 2026-10-22 because it could not be created at all (ADR-055), and the old Hostinger VPS has stopped. From 2026-10-25 customer zero's n8n ran on the owner's AWS server (ISSUES `INF-9` → `CL-90`), reached through the Tunnel `customer-zero` until its name stopped resolving with the zone move of 2026-11-03 (`INF-13`); the owner terminated that server on 2026-11-12 (`CL-105`, `CL-106`). Customer zero is on a Contabo server bought on 2026-11-05 (Contabo is the provider, ADR-081), which has run Ubuntu 24.04 with Contabo's n8n app since the owner reinstalled it on 2026-11-10; since 2026-11-12 that n8n answers at `n8n-zero.uwumat9.com` through the Tunnel `customer-zero` on the Support@ account, and the control plane reaches it with the owner's key (`INF-13` → `CL-107`).
  3. **Heavy tools (`ffmpeg`, `Chromium`, `media-worker`) are on-demand workflow add-ons**, installed only on a customer's server when their selected workflow requires video/audio processing — never part of the base platform stack.
- **Status (2026-10-23, ADR-061): the code IS the product now** (named the control plane by ADR-079). Built: the Workers + Supabase control plane; the workspace tables (`engine_connections` · `workflow_installs` · `workflow_runs` · `managed_servers`, migration 0016) and their spine `lib/workspace/*`; the `AutomationEnginePort` (`lib/engines/port.ts`) with two adapters — n8n over its public REST API (`lib/n8n/adapter.ts`) and Make over its API v2 (`lib/make/adapter.ts`, ADR-065); the template catalogue (`lib/templates/catalog.ts`, six entries, all `soon`); a dashboard of engines, workflows, runs, servers, team, billing, settings. Not built: Zapier/Albato adapters, any template builder, capability slots, add-ons, VPS provisioning (the hosting port and the Contabo adapter exist — `lib/hosting/port.ts`, `lib/contabo/`, ADR-081 — with a credentials check on `/platform`, ADR-087; nothing orders a server), RAG, billing. The clip factory that used to be here lives on `archive/reels-factory` (`docs/LEGACY_REELS_FACTORY.md`). Per **ADR-058** everything unbuilt is shown, locked, with a "Soon" badge, never as working and never hidden — `lib/engines/registry.ts` and `lib/templates/catalog.ts` are the two sources, each checked by a test.

---

## 1) Core philosophy
- **Clarity over cleverness.** Code is read far more than written. Optimize for the next reader.
- **Simple first, extensible always.** Build the simplest thing that works (KISS), but leave clean extension points. Apply **YAGNI** — no speculative features — yet never paint yourself into a corner.
- **One source of truth.** No duplicated logic or data (**DRY**).
- **Fail loudly, never silently.** Every error is handled or surfaced, never swallowed.

## 2) Architecture rules (no spaghetti)
- **Layered / clean architecture:** `ui → application/services → domain → infrastructure`. UI never talks to infrastructure directly.
- **Feature-based folders.** Organize by feature/module, each self-contained with a public API barrel (`index.ts`). Not by file type dumped together.
- **Ports & adapters (hexagonal).** Every external dependency (automation engines `n8n`/`Zapier`/`Albato`/`Make`, AI providers, DB, storage, multi-cloud & business provider APIs) sits behind an **interface**. Swapping/adding an implementation must not touch business logic.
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
- The canonical docs are 8 files: `CLAUDE.md`, **`ISSUES.md`**, `docs/PRD.md`, `docs/api.md`, `docs/MASTER_OVERVIEW.md`, `ROADMAP.md`, `DECISIONS.md`, `CHANGELOG.md`. (`docs/agent.md` retired with the content assistant, ADR-061.)
- **`ISSUES.md` is the living register** and the only one that answers "what is wrong *today*". `ROADMAP.md` holds direction and a done log; `DECISIONS.md` holds why a shape was chosen; `ISSUES.md` holds open defects, permanent traps, weak-but-working logic, and a log of mistakes actually made. They do not overlap: a trap belongs in ISSUES because it recurs, a decision belongs in DECISIONS because it was settled. Keep them current — if behavior changes, docs change in the same commit. (Architecture/conventions/security/design/OAuth reference now live in the "Harvested notes" section of this file.)
- **`docs/PRD.md` is the design-free product spec** — what every page must contain and do, the business rules, and the honest gap list. It deliberately says nothing about colour, type or materials; the design contract below owns that. When a page's *behaviour* changes, PRD.md changes.
- Public functions/modules get a short doc comment (purpose, params, returns).
- **`REMASTER-PLAN/SESSION-LOG.md` is not one of the eight and is not prose.** It is an
  append-only feed for a journal kept outside this repo (§0). Do not tidy it, do not
  deduplicate it, do not rewrite an old block when a decision is later reversed — append
  the reversal as its own entry with its own `why`. A log you may edit is a log you cannot
  trust as a record of what was believed at the time.

## 12) The learning & memory loop
See §0. This is the most important rule. The memory files (`ISSUES.md`, `CLAUDE.md`,
`ROADMAP.md`, `DECISIONS.md`, `CHANGELOG.md`, plus `docs/MASTER_OVERVIEW.md`)
are the project's brain. Read before, update after — always.

## 13) Definition of Done (per task)
`Plan → implement in small steps → test → document → update ROADMAP/CHANGELOG → commit → pause for review.`
No half-features. No dead buttons. No silent skips.

## 14) Communication
- Explain progress to the owner in **simple, concise Arabic**.
- Show a short plan before large changes. Ask before anything destructive or irreversible.
- Report outcomes faithfully: if tests fail, say so; if a step was skipped, say so.

## 15) Cost, tokens and agent tooling (ADR-085)
A token that enters the context is paid for when it is written, and again, at a discount, by every later request that re-reads it. These rules keep the bill low without lowering the work.
- **Skills first.** Before planning, scan the skill list and load every skill whose description matches. The engineering ones come from `mattpocock/skills`: `grilling` or `grill-with-docs` before a non-trivial change, `tdd` for features and fixes, `diagnosing-bugs` for failures, `codebase-design` and `improve-codebase-architecture` for module shape, `domain-modeling` for terms, `code-review` before a PR. Any UI work also loads the four design skills the owner had installed on his machine (2026-11-18, ADR-124): `emil-design-eng`, `frontend-ui-engineering`, `frontend-design` and `impeccable`. The user-invoked ones (`grill-me`, `to-spec`, `to-tickets`, `triage`, `wayfinder`, `implement`, `handoff`, …) are not listed to the model; load them by id when the owner asks.
- **Bulk and not urgent → a batch.** Ten or more independent model calls whose answers are not needed this minute go through `.agents/skills/anthropic-batch` (half price, its own rate limits, usually under an hour): bulk copy review or translation, classifying or summarising many files, fixtures, evals. Never for a step the next step waits on, nor for work that needs local tools. It needs `ANTHROPIC_BATCH_API_KEY` in the environment (`OWNER_TASKS` د-٢٠), a name of its own because Claude Code and other agents sign in with `ANTHROPIC_API_KEY` (ADR-092). The owner cancelled د-٢٠ on 2026-11-12: he works on a Claude subscription, not the API, so the batch path stays off until he asks for it.
- **Claude Desktop runs on the Claude API and is configured from `docs/CLAUDE_DESKTOP.md` (ADR-092):** house rules in its `organizationInstructions`, Sonnet 5.5 at medium as the default, skills from the private marketplace `godinfinity19/uwumat9-claude-plugins`. Its house skills are copies of `.agents/skills/` here: change the source first. Code that calls the Claude API follows the `claude-api-design` skill.
- **Effort is the main cost dial, and it can change mid-session.** On models with per-message effort (Opus 5.5 and 5, Sonnet 5.5, Haiku 5.5, Fable and Mythos 5.1), OpenCode sends a changed variant as a mid-conversation system message, so the prompt cache survives the switch: `max` or `xhigh` for design and hard debugging, `high` for ordinary coding, `medium` or `low` for mechanical edits, docs and git. Changing the *model* restarts the cache; choose it at the start.
- **Keep the cached prefix still.** Tools, then instructions, then history are cached in that order. Editing an instruction file, the MCP servers or the tool list mid-session makes the next request pay for all of it again; leave such edits for the end of a session.
- **Shrink what enters the context.** Read a range or a structural view when orientation is enough, run verbose commands as `lean-ctx -c "…"` (`lean-ctx raw "…"` when the exact bytes matter), and return only what is needed from Code Mode. In OpenCode the `ctx_*` tools sit in Code Mode (`tools["lean-ctx"]`) and native tools are not redirected; the "shadow mode" wording in `LEAN-CTX.md` and in the lean-ctx block of `AGENTS.md` describes Claude Code's hooks.

## Agent skills

### Issue tracker

Issues live in `ISSUES.md`, the living register, with ids from its banner. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, written in backticks at the start of a row's description. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md`, domain ADRs in `docs/adr/`, architectural ADRs in `DECISIONS.md`. See `docs/agents/domain.md`.

---

## Additions to the base constitution (project-specific — see DECISIONS.md)
- **A1 — Env validation is mandatory.** No `process.env.X` read directly in business code; go through a validated, typed config module.
- **A2 — Adapters are the only door out.** Domain/application code imports interfaces (ports), never SDKs. All third-party SDKs live in `infrastructure/adapters/*`.
- **A3 — Every PR-sized change touches docs.** A change that leaves `ROADMAP.md`/`CHANGELOG.md` untouched is incomplete by definition.
- **A4 — Prefer deletion.** Removing code is a feature. Keep the surface small.

---

## Harvested notes (merged from retired docs)

> Consolidated here on 2026-07-26 when the repo's Markdown docs were reduced to 7
> canonical files (CLAUDE.md, docs/api.md, docs/agent.md, docs/MASTER_OVERVIEW.md,
> ROADMAP.md, DECISIONS.md, CHANGELOG.md). Each sub-heading names the retired source.
> Condensed to durable rules/decisions/gotchas; click-by-click owner walkthroughs and
> obsolete prose were dropped.
>
> **Archived work (2026-11-05):** the brand film CHANNELS and its tools live on
> `archive/channels-film`, never on `main`; what matters from it is in
> `docs/ARCHIVE_CHANNELS_FILM.md`.
>
> **⚠️ Reading these after ADR-061 (2026-10-23):** everything below that describes
> clips, posts, platform OAuth (TikTok/YouTube/Meta/Snapchat), the publish guard,
> the n8n clip pipeline, `media-worker`, the VPS/Traefik/Compose era and the
> Stitch/STITCH screen manifest is **history of code that no longer exists on
> `main`** (it lives on `archive/reels-factory`). It is kept because the rules it
> taught — tenant isolation, never storing payloads, cookie scope across hosts,
> SSRF on user URLs — apply to every engine server we touch next. What is current
> is marked ⚡.

### ARCHITECTURE.md
- Layers, dependencies point inward: `UI → Application/Services → Domain ← Infrastructure/Adapters`. UI never imports infrastructure. Application depends on ports (interfaces); concrete adapters are injected at the composition root only. Domain is pure (zero framework/vendor imports).
- Ports & adapters: Persistence `ContentRepository`→`DrizzleContentRepository` (Postgres); LLM `LlmProvider`→`OpenAiLlmProvider`/`AnthropicLlmProvider`; Media `MediaGenerator`→`HiggsfieldMediaGenerator`; Storage `AssetStorage`→`S3AssetStorage`; Automation `WorkflowRunner`→`N8nWorkflowRunner`. Provider failover = a composite adapter, never an `if` in a service.
- Config: one validated module (`infrastructure/config`) parses `process.env` with zod at startup, exports a typed object, fails fast on missing/invalid env. Business code never reads `process.env` directly.
- Rules of thumb: SDK imported outside `infrastructure/adapters/*` → add a port; growing provider `switch` → composition; two features reaching into each other → route through the public barrel.

### CONVENTIONS.md
- TS strict; no `any` (use `unknown`+narrowing). Prettier owns formatting (no semicolons, single quotes, 100 col, 2-space). ESLint owns correctness — no inline disable without `// reason:`.
- Naming: files `kebab-case.ts`; React components `PascalCase.tsx`; types/classes `PascalCase` (no `I`-prefix); vars/functions `camelCase` (functions = verbs); booleans `is/has/can/should`; collections plural; constants `UPPER_SNAKE_CASE`. Ports named by capability; adapters `<Impl><Port>`.
- Structure: `src/features/<feature>/{domain,application,ports,ui,index.ts}` + `src/infrastructure/{adapters,config}` + `src/shared`. SDKs live ONLY in `infrastructure/adapters`; cross-feature access via the barrel only.
- Function ≤ ~40 lines; file ≤ ~300–400. Public fns: explicit return types + short doc comment. Throw typed errors extending a shared `AppError`; never empty-catch. Validate every boundary with zod; parse-don't-cast (`z.infer`). Internal import alias `@/*`. Tests co-located `*.test.ts` (or `__tests__/`), named by behavior.

### README.md / PHASE_1_DONE.md
- Project = "Reels Factory" — Arabic-first (RTL) ERP/CRM + automation control panel + AI-agent workspace turning long videos into vertical Shorts/Reels/TikToks. UI Arabic (RTL); all code/identifiers English.
- ⚠️ **Superseded:** since `c3242a2` (2026-10-18) the app defaults to **English** (`DEFAULT_LOCALE = 'en'`, `<html lang="en" dir="ltr">`, cookie `rf_locale_v2`); **ADR-057** made it the rule — English primary, Arabic complete — and every screen's copy is a key in `lib/messages.ts` in both languages (`PRD-9` → `CL-51`).
- Stack: **Next.js 15.5 (App Router) · React 19** since 2026-10-23 (ADR-064 — 14.x stopped getting security fixes) · TypeScript strict · Tailwind (RTL) · Supabase (`@supabase/ssr` 0.12, `@supabase/supabase-js` 2.118) · framer-motion · zod 4 (ADR-077 — `z.record(key, value)`, `z.ZodType<T>`). `cookies()`, `headers()`, `params` and `searchParams` are async; forms use `useActionState`. Package manager **npm** (ADR-008). **Node ≥ 22** since 2026-10-23 — `wrangler` 4.x refuses to run on 20, which is how the first production deploy failed.
- Phase 1 shipped (2026-07-09): 9 cross-linked dashboard pages; Content Profile + Settings read/write DB; auth (email/password + magic link) with protected routes + middleware; Supabase full schema + RLS (`auth_org_id()`, `handle_new_user`) + seed (5 ideas, 33 tools, 4 cost scenarios); org-scoped/multi-tenant from day 1; Docker Compose (web + Caddy).
- Run locally: apply `supabase/migrations/0001_schema.sql` → `0002_rls.sql` → `seed.sql`; `cd app && cp .env.example .env.local` (fill `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`); `npm install && npm run dev` (:3000). App boots with a setup notice if Supabase unconfigured (never crashes). Verify via `npm run typecheck && npm run lint && npm run build`.

### SECURITY.md
- Only bootstrap keys live in env (Supabase URL+anon, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY`). A customer's secrets are stored encrypted: an engine's key and webhook secret in `engine_connections` (migration `0016`), the clip era's platform tokens in the vault below, which has had no caller since ADR-061 (`W-18`).
- Vault = `org_secrets` (migration `0005`), org-bound key→value, each value AES-256-GCM encrypted before Postgres. **Service-role only**: RLS on, zero grants to anon/authenticated (anon SELECT → 401). Backend door: `app/src/lib/secrets/` (`getSecret/setSecret/hasSecret/listSecretKeys/deleteSecret`) via the service-role admin client (`lib/supabase/admin.ts`) + crypto; typed `SECRET_KEYS` registry.
- Encryption: `app/src/lib/crypto/encryption.ts` AES-256-GCM, ciphertext `v2.<keyId>.<iv>.<authTag>.<data>` (base64url; the legacy `v1.<iv>.<authTag>.<data>` is still read), 32-byte `TOKEN_ENCRYPTION_KEY`. Covers `org_secrets.value_ciphertext` and `engine_connections.api_key_ciphertext`/`webhook_secret_ciphertext`, the columns the key rotation re-seals (`lib/crypto/rotate.ts`); `platform_accounts` and `n8n_connections` are clip-era. Gen key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- media-worker holds the Supabase service key (gitignored `/docker/media-worker/.supabase.env`) to upload clips to the private `clips` bucket; clip media is served to browsers only via short-lived signed URLs minted server-side.
- **Client roles write nothing (ADR-066 + ADR-068, migrations 0017 + 0018):** no client role may write `organizations`/`memberships`/`invitations`, the broker tables (`engine_connections` · `workflow_installs` · `workflow_runs` · `managed_servers`) or `profiles`; none may read `invitations` (a token is a capability) or touch the twenty clip-era tables; only `service_role` may execute `provision_org()`. Since `0026` the anon key holds nothing on `public` and may execute none of the RLS helpers, and the trigger functions are the server's alone (a trigger needs `EXECUTE` only when it is created; `api-functions.test.ts`). Server actions check `can()` and then write with the service role, scoped by `org_id`. A new table is born server-write-only, and its migration writes that itself (`grant select, insert, update, delete … to service_role`, `revoke all … from anon, authenticated`): Supabase announced that new tables stop getting the API roles by default, and production may switch any day (ISSUES §3; `src/test/sql/default-privileges.test.ts` runs every migration after 0019 under both defaults). A client write policy needs a written reason. A signed-in user — and anyone holding the anon key — can call PostgREST directly, so an RLS policy or a function's `EXECUTE` grant is a public API; Postgres grants `EXECUTE` on every new function to `PUBLIC`, so a SECURITY DEFINER function that writes needs an explicit revoke. Every migration runs on a real Postgres first: `cd app && npx vitest run src/test/sql` (PGlite + a Supabase baseline; `asUser()` / `asAnon()` / `asServiceRole()`; `attempt()` returns the SQLSTATE).
- **Server code is tested at its boundary with `src/test/fake-supabase.ts`** — an in-memory Supabase that records every query (client, table, operation, values, filters). Assert that a write carried `org_id`, that a refused key was never written, that a read went through the person's own client; seed a second organization's rows next to the first so a dropped filter shows. Then remove each guard once and watch its test fail (`engines/actions.test.ts`, `lib/org/active.test.ts`, `lib/workspace/load.test.ts`).
- **Installation-wide operations are gated on platform admins, never on a role (ADR-067):** every signup owns an organization, so `owner` means nothing outside it. `isPlatformAdmin(userId)` (`lib/platform/admins.ts`) reads `PLATFORM_ADMIN_USER_IDS` — a Worker secret of Supabase user ids (ids, not emails; unset = nobody). Key rotation is the first such operation (`SEC-40`).
- **Operator tools live on `/platform`, never in an organization's pages (ADR-087):** a server page that is a 404 to anyone but a platform administrator, linked in the rail and the phone menu only for them (the layout passes `platformAdmin`). Its words are in `lib/platform/copy.ts` (`server-only`) and its actions answer finished sentences, because **`lib/messages.ts` ships whole to every browser on every route, the public site included** (42 routes in one chunk): anything written there is published. No procedure, secret name, Worker name, table, migration or vendor of ours is ever written on a screen — the runbook is `docs/OWNER_TASKS.md`, the details go to the server log (`ISSUES §3`, `ME-45`). A customer or visitor reads what happened in their words: "part of your workspace could not be read", never `{table}: {message}`.
- **Create the service-role client in the function that queries with it.** Semgrep's `no-admin-client-query-without-org-filter` only sees `x = createSupabaseAdminClient()` in the same scope — a client passed as a parameter or carried on an object hides its queries (ISSUES `ME-20`). The factory is memoised, so this costs nothing. A justified exception gets `// nosemgrep: no-admin-client-query-without-org-filter — <reason>` on the line above; `semgrep … --disable-nosem` must list exactly those.
- Auth is server-side (Server Actions); the browser never calls Supabase directly; httpOnly cookie sessions via `@supabase/ssr`; middleware refreshes + protects, the dashboard layout re-checks. Sign-in, sign-up and recovery pass two limits (`withinLimits`, `lib/guardrails/rate-limit.ts`): the isolate's own window (10 / 5 min to sign in, 5 / 10 min for the other two, per e-mail and address) and the Workers Rate Limiting binding `AUTH_RATE_LIMITER` (the Wrangler files, 5 a minute, shared by the isolates of one Cloudflare location — approximate, not global; `CL-64`). A new door anyone can knock on uses the same pair. A sign-in page offers Google only while Supabase Auth takes it (`lib/auth/providers.ts`, `CL-134`), and the Google sign-in is ours (ADR-127): the action opens Google's dialog with PKCE and a nonce sealed in `uwu_google_signin` (path `/auth/google`), and `/auth/google/callback` trades the code with the YouTube client and hands the ID token to `signInWithIdToken`, so no `supabase.co` address ever enters the Google project (its verification covers every redirect domain, `INF-30`); why a sign-in came back is a `?error=` name read through `lib/auth/sign-in-errors.ts`, never echoed; and sign-out refuses `Sec-Fetch-Site: cross-site` (`CL-135`). **Every call to a customer's engine passes `paced()`** (`engines/access.ts`: 30 a minute per person, the isolate window plus `ENGINE_RATE_LIMITER`) — a new path that reaches an engine goes through `reachConnection` or calls `paced` before it sends a key (`CL-77`).
- Resilient networking: `app/src/lib/net/resilient-fetch.ts` tries a request that failed on the network up to six times with a growing wait, and stops at once on a bad address, a caller that left, or a caller whose own time limit has fired (no try after the limit can be sent, so none is waited for; ⚡ 2026-11-13). It is the fetch of both Supabase clients (`lib/supabase/server.ts`, `admin.ts`) and of every engine call (`lib/engines/http.ts`, the clips doors). The "forces DNS via Cloudflare/Google resolvers" it once did is gone. Middleware fails open on a network blip (auth still enforced by the layout).
- Publish guardrails: `evaluatePublishGuard()` in `lib/guardrails/policy.ts` → `allow|needs_confirmation|blocked`; `require_publish_confirmation` (default on) + `daily_post_limit`. Guarded agent tools (`publish_now`, `schedule_post`, `update_settings`) always route through it; agent writes audited to `agent_actions`.
- **Errors go to Sentry and logs to ClickStack, each switched by configuration (ADR-130).** The Worker var `SENTRY_DSN` (set in both files since 2026-11-23, the project `uwumat9-app`; empty = off: no client, no meta tag, no SDK in any page) switches both sides, and the code reads what Sentry holds through its official connector; `lib/observability/error-reporting.ts` holds what is sent: every `dataCollection` category off, every address stripped of its query before it leaves (a Graph call carries `access_token` in its query), errors only, read in the SDK's code (`ME-178`): no sample rate (a rate of 0 still makes spans), `tracePropagationTargets: []` (with no list every request the Worker sends carries `sentry-trace` and `baggage`), and the browser without `BrowserSession` and `BrowserTracing`; every event carries `infer_ip: 'never'` (`scrubEvent`), since the Worker's SDK does not ask it. The browser posts to `/api/monitoring` on its own origin (`APEX_ENDPOINTS`; the path lives in `site-paths.ts`, which a plain-Node script imports and so imports nothing, `ME-177`), so the CSP stays `connect-src 'self'`, and the route takes the visitor's address headers off before Sentry's handler, which would forward `cf-connecting-ip`. The UI check's Worker reports under the environment `ui-check`. Another tracker or log store is another DSN or OpenTelemetry destination, never SDK calls spread through the code; a tool that receives request data is named in the privacy policy before it is switched on.
- HTTP hardening headers in `next.config.mjs` (X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS). **The CSP is per request, in `middleware.ts` (ADR-073):** a nonce from `lib/net/csp.ts`, `script-src 'self' 'nonce-…' 'strict-dynamic'`, set on the response and on the request (`lib/net/forward.ts` `continueWith`) so Next stamps its scripts; an inline `<script>` you add takes the nonce from `NONCE_HEADER` in the root layout or it will not run. TLS is terminated by Cloudflare since the move to Workers (2026-10-16); Caddy/Traefik belonged to the stopped VPS.
- **Workflow actions are pinned to commits** (`uses: owner/action@<sha> # vX.Y.Z` — a tag can be moved
  to other code, a commit cannot; Dependabot bumps both) and Dependabot waits seven days before it
  proposes a version (`cooldown`, `CL-59`). A new `uses:` line is pinned the same way.
- **Secrets never enter git.** Two different gates: `scripts/hooks/pre-commit` scans the **index** (`gitleaks git --staged`) and **fails closed** when gitleaks is missing; the Deploy workflow scans the **whole history** with `fetch-depth: 0` before every deploy (ADR-128; CI's `secrets` job does the same when CI is asked for), so nothing reaches production without it. Neither is sufficient alone — a history scan cannot see the secret you are adding now, and a hook cannot bind a clone that never ran `npm run setup`. `.gitleaksignore` holds **fingerprints only**; a bare path there would blind the hook permanently.
- Tech debt: CSP `style-src` still allows `unsafe-inline` (motion writes `style` attributes; script-src has a nonce since ADR-073, `unsafe-eval` is development-only, and `img-src` admits any `https:` origin because avatars are typed URLs); the shared rate limit is per Cloudflare location and approximate (a strict global one would be a Durable Object). **Pending credential rotations are 12, not 5, and they are the one thing here nobody but the owner can do** — the canonical register with provenance is `docs/OWNER_TASKS.md` §د-١. The VPS ran every container on one flat `n8n_default` network with zero segmentation (ISSUES `SEC-10`); that VPS is gone, but the rule it teaches applies to every server we provision next.

### ⚡ CURRENT design contract — Liquid Glass v2 (ADR-060 + ADR-062, 2026-10-23)
> **Binding for materials, field, type, radii, motion and controls. The token bridge, the
> data-spine idea, "no fake actions" and the iron rules from persimmon-on-paper below still
> bind — read both.** Owner decision: "a completely glass design, professional liquid
> Glassmorphism, Apple's design system, with a slightly transparent cloudy gradient."
- **The material is decided in three files:** `app/src/app/globals.css` (~430 lines: tokens
  `--glass-*` `--blur-*` `--cloud-*` `--shadow-*`; materials `.surface-card` `.card` `.glass`
  (regular) · `.surface-chrome` `.surface-sidenav` (chrome) · `.sheet` (thick) · `.glass-tile`
  (fill + hairline, **no blur**) · `.scrim-dialog`; small parts `.eyebrow` `.rule-dotted` `.chip`
  `.on-ink` `.skeleton` `.legal-prose`), `app/tailwind.config.ts` (scales) and
  `components/ui/{Card,Button}.tsx`. Restyle there; never hand-paint a surface at a call site.
- **The field is a sky** — `body::before` holds four tinted radial bodies (`--cloud-sky` ·
  `--cloud-lilac` · `--cloud-blush` · `--cloud-mint`) with one 80 s `transform` drift;
  `body::after` holds the white clouds. **Nothing between it and a card may be opaque.** The
  tints are atmosphere only — never a fill, border or text colour; **the logo's own colours are
  the one accent** (ADR-093, measured from `logo.png`: pink `#F6ADA9`, salmon `#FAC4B2`, peach
  `#FCDAC0`, cream `#FDEED2`): they fill, with ink on them; words take the logo's pink deepened
  and dusted — `brand-600 #A2524E` for text and the focus ring, `brand-700 #823E3B` for small
  links; marks take its salmon (`brand-500 #E9806F`, never words); `brand-lift #F7B6AD` on ink.
  **The living colour:** the one filled control wears `.brand-fill` (the logo's gradient sliding
  inside it every 11 s, ink words, a salmon hover and glow) — a primary button painted by hand
  takes the class too; `.brand-ink` lays the flow under a word like a highlighter (the hero's
  last); `.bg-brand-mark` paints a mark without words (a dot, a rail, a bar). A colour named
  after a brand asset is measured from its pixels first (`ME-56`).
- **Neutrals are cool now:** `paper #F7F8FC` · `canvas #EEF1F8` · `ink-200 #D9DBE3` · `ink-150
  #E4E6EE` · `ink-100 #ECEEF4` · `ink-50 #F4F5F9`; the ink text ladder is unchanged.
- **Three weights — CLEAR since ADR-083:** regular 10% white / blur 24 (cards) · chrome 16% / blur 30
  (bars, rail) · thick 80% / blur 40 (sheets, menus, palette, dock, dialogs — they sit over words, not
  sky); glass tile 14%, controls 42%. Legibility comes from the backdrop: regular and chrome filter it
  with `blur() saturate(1.25) brightness(var(--glass-lift))`, lift 1.12 (thick needs no lift). **Max two blurred layers stacked** — a pane inside a
  pane is `.glass-tile`. Every pane: light hairline `--glass-line-lt` + specular inset
  (`--glass-specular`) + `shadow-hair`; floating ones `shadow-pop`. Small text on glass is `ink-600`
  (the eyebrow, the Soon badge); **never dim a pane with `opacity`** — it takes the contrast with it.
  **A bar is clear over sky and thick over words:** once the page scrolls under one it takes `.over-words` (the thick
  fill) — the site's bar when scrolled, the dashboard's when it condenses; a new bar content passes under does the same.
  The success ink is `#08613F` since the glass went clear.
- **Every material has two fallbacks in ONE block each** (bottom of `globals.css`):
  `@supports not (backdrop-filter)` → solid white; `prefers-reduced-transparency` → solid white,
  no blur, no field. Add a material → add it to both lists, and a material that blurs to the reveals' list of glass too (the seven `:is(.card, …)` of "reveals fade their parts"); `globals.test.ts` fails on any of the three missing (`ME-127`).
- **Type ladder (named steps, not Tailwind's):** `xs` 11.5 · `sm` 12.5 · `body` 13.5 · `card`
  14.5 · `sub` 15.5 · `lead` 16.5 · `stat` 18 · `tile` 20 · `page` 24 · `hero` 26 · `kpi` 32 ·
  `display` 38; mono `mono-xs|sm|lg`; `.eyebrow` for label caps (no tracking in Arabic).
- **The stamp: one edge and one corner per kind, wherever it is drawn (ADR-122, the owner's order).** A band of a
  page that holds cards, and the phone's dock, `shell` 24 · a window, a card, a bar, a sheet and a menu `card` 20 · a
  block on one of them (a tile, a field, a row, a note, a picture) `in` 12 · a part that hugs a corner, its holder's
  radius less the padding between them (`md` 8 in a block, `lg` 14 in a bar) · an icon's tile about a third of its
  side (`in` at 36, `xl` at 44 to 48, `card` at 56) · a control, a tab, a tag, a badge and a face `full` · an inline
  mark `sm` 6. A surface's edge is `ink-150` and a control's `ink-200`, one pixel; a tint keeps its own line; a dashed
  edge says "not here yet" and nothing else; what is chosen wears a two-pixel ring in ink or its platform's ink. A
  block inside a window is `.sheet-tile` (paper) or `.sheet-note` (quiet), never glass on a sheet. These are the only
  radius steps in `tailwind.config.ts`: `src/test/stamp.test.ts` fails on `rounded-[…]`, a retired step or a bare
  `rounded`, so a new kind of surface gets its step and its line in `globals.css` ("the stamp") first.
- **Controls are capsules.** Primary = `.brand-fill` (`Button` `solid`; ink words, 10:1 or
  better on every stop of the flow); secondary = glass capsule (`Button` `outline`); press =
  `active:scale-[0.97]`, never a translate. Fields: `inputClass` (white 70%, ink hairline).
- **One easing, and springs for what answers a touch (ADR-122):** `SPRING.settle` (a part taking a new place or size),
  `SPRING.pop` (a small mark arriving: a check, a badge, a count) and `SPRING.morph` (a control changing shape) in
  `lib/motion.ts`; everything that arrives, leaves or changes colour keeps the curve. A result's mark is drawn stroke
  by stroke (`components/motion/Drawn.tsx`), and a badge that says something is on its way takes `StatusPill`'s `live`.
- **The motion kit (ADR-124, the owner's order): eleven parts from DesignBookmark and Kokonut UI, rebuilt by hand on
  framer-motion 11 with each reference's stiffness and damping written beside the part, never installed (no `motion`,
  no `lucide-react`, no `shadcn add`).** `Switch` (stretching knob) · the rail folds (`lib/rail.ts`: `html[data-rail]`
  set by the root layout's first script from `localStorage`; the springs drawn as CSS `linear()` in `globals.css`, so
  the first paint is already folded) · `SpringSelect` for every select (the APG's select-only combobox; `float` in a
  toolbar, in flow inside a sheet; a new select uses it, never `<select>`) · `LetterMeter` on every counted field (a
  hard limit throws what runs past it out as letters, `letter-limit.ts`) · `TagChip` for every tag, hashtag, account
  name and chosen value · `WheelPicker` for a date or a time (the schedule) · `HoldButton` for the one action that
  cannot be taken back (the publish window's last step; Space or Enter holds it, a screen reader's click confirms) ·
  `UndoButton` on every removal or cancellation (five seconds, Ctrl+Z, committed if the page goes away; an engine's
  removal keeps its window, which says what goes with it) · the mention list on every caption (`MentionMenu`,
  `readMentions`: the workspace's own accounts and the handles it mentioned before) · `StackPanel` for the account
  menu (a non-modal dialog; the UI gate walks it) · `RingingBell` on the activity bell. A reference's update is
  compared by hand, never pulled. A new removal waits like the others.
- **One easing:** Apple's `cubic-bezier(.32,.72,0,1)` — `--ease`, `ease-brand`, `EASE` are the
  same numbers; durations from `lib/motion.ts` `DUR`. `prefers-reduced-motion` = no movement. A render that branches on it reads `useReduce()` (`components/motion/reduce.ts`), never framer-motion's `useReducedMotion()`, which is `null` on the server and the real value on the client's first render (React #418, `ME-128`); ESLint refuses that import. An exit is the
  one other curve, `EASE_EXIT` (accelerating away), and only on the site's stage.
- **Two reveal modes, one component (ADR-088):** the dashboard is **quiet** (`Reveal*` arrive once, 12px, and stay); the
  public site is a **stage** (`RevealStage` in `(site)/layout.tsx`): on a desktop with a pointer and motion allowed,
  every object rises in (`STAGE.enter` 0.72s, 44px, 75ms apart) when it comes on stage and falls away (0.32s, up when
  scrolling down, down when scrolling up) when it leaves, and comes back — `useStagePhase` gives `before`/`in`/`after`
  from the object's own observer (band: 6% under the top, 2% over the bottom — a wider bottom
  margin leaves the last line of a block that fills the window hidden, `ME-47`). Phones, touch screens and reduced motion: the entrance once. The hero
  and `PageIntro` play on mount and leave and return the same way (`useStagePhase('in')`). A landing block's column
  (`data-stage`) also moves with the scroll itself: CSS scroll-driven animations on the block's view timeline
  (`--block`), rising from depth and receding (`stage-arrive`, `stage-leave` in `globals.css`) — **it moves and never
  fades**, and its ends are plateaus, so a block at rest has no transform left.
- **Nothing above glass animates `opacity` (ADR-089).** An element whose opacity is under 1, or that has any animation
  on opacity (even holding at exactly 1), or `will-change: opacity`, is a backdrop root: every pane of glass inside it
  blurs nothing and shows a flat, paler colour until it stops, then snaps to its colour (`BUG-17`, ISSUES §3). A reveal
  animates `--reveal` (`lib/motion.ts` `REVEAL`) and is marked `data-reveal`; `globals.css` ("reveals fade their parts")
  hands the fade to the whole reveal when nothing in it is glass, otherwise to each pane and each glass-free part. A box
  inside a reveal that holds glass and paints must be glass itself. Anything else that appears with glass inside (a
  menu, a dialog, the mascot's bubble) fades the pane itself or animates `--reveal`; the no-script net (`rv-off`) names
  `transform` only. The gate's `fadingGlass` fades
  every reveal halfway and fails on a pane under anything that fades and on a part left unfaded. Check glass with a
  sensor — `backdrop-filter: brightness(0.25)` on the pane, then look at its pixels — never by reading styles (`ME-48`).
  Under reduced motion every element carries a 0.01 ms transition: a probe that changes a style finishes the
  transitions (`CSSTransition.finish()`) before it reads the result (`ME-49`).
- **framer-motion loads with the page (`motion.*`), never lazily, on 11.x (ADR-072).** An async
  `LazyMotion` bundle (`m.*`) saves ~29 kB a route but leaves an element created after the page
  mounted on the props of a discarded render — the scroll entrances stayed invisible in about half
  the loads. Revisit only on a release that compares props in the insertion effect (≥ 14.6), and
  verify any change to how motion loads with several fresh loads, not one (`ME-23`).
- **Copy is keys** (`lib/messages.ts`, ADR-057) and counts are plural-aware: `t('runs.count',
  { n })` picks `runs.count.one` / `.two` / `.many` when the table has them. **Every page is
  rendered in the visitor's language on the first byte:** the dashboard layout, `(auth)/layout.tsx`,
  `(site)/layout.tsx` and `not-found.tsx` read `readLocale()` and nest `PrefsProvider`. A new public page goes in
  `app/(site)/` and its path in `lib/site-paths.ts` (`site-paths.test.ts` holds the two together) —
  check the other language from the first frame with the CPU throttled, not from a screenshot.
- **One version, one language (ADR-079, the owner's rule).** An English string — anything under `en`, `EN` or
  `CONTENT_EN`, the metadata, `llms.txt`, the share card — carries no Arabic letter. An Arabic string carries Latin only
  for a brand or company, a standard (AES-256-GCM), an address or a scope, a keyboard key, or a label of another
  product's screen set in «» as that screen shows it («Settings» ثم «n8n API»). `src/test/copy-rules.test.ts` holds it
  (TypeScript parser — comments do not count) and also fails on "broker" / «سمسار» in any string; what Arabic still owes is
  `ARABIC_DEBT` (`PRD-15`), which can only shrink. **The one exception:** the language switcher names Arabic «عربي» on
  an English page — every language in its own script, so its readers find it; never "fix" it (ISSUES §3).
- **The mascot** (`components/uwu/`): its words are keys (`mascot.*`) chosen in `mascot-popup.ts`, only for the poses something
  raises; the popup is a glass `.sheet` and an `aside` landmark. Depend on its stable controls in effects
  (`const { flash } = useMascot()`), never on the whole value — that loop is ISSUES §3. **On the site it has three places
  only (ADR-084, ADR-090):** Support & community, sign-up and the 404; the logo has four: the bar, the footer, the last
  ask of every page (`CallToAction`, the flat `logo-320.webp`, never the hero's 3D one) and the share card.
- **Phones:** the rail disappears; the workspace group is the floating glass dock (`MobileNav`),
  the organisation group + help + account are behind the top-bar menu, search is a button.
- **The public site (ADR-063) is built from the same parts.** `_site/content.ts` holds only what
  the site alone says, behind one `SiteCopy` type both voices satisfy; every product noun
  (templates, plans, statuses, engine blurbs, "Soon") comes from `lib/messages.ts` via `useT()`;
  state only from the two registries (`SoonBadge` · `TemplateSoonBadge` · `BuildChip`); sections
  live in `_site/sections/*` and pages compose them; there is no site stylesheet. `Spotlight` is a
  white light under the text — give it the pane's own class (`className="card …"`), never wrap a
  `Card`. No price is printed while nothing is sold (`content.test.ts`). The `Logomark` is
  `public/brand/logo-96.png` + `unoptimized`: on Workers `/_next/image` returns the original file.
- **The site is pages; the landing is nine blocks that scroll freely (ADR-084, ADR-088).** A topic page opens with
  `PageIntro` and ends on `CallToAction` (company and policy pages are prose: `SitePageShell` + `BilingualProse`); a
  section on the landing ends in a `MoreLink` to its page. A landing block is `<Section block="id">` (an id in
  `LANDING_BLOCKS`) inside `main[data-blocks]`, as tall as what it holds, **the hero too**: one block's padding under
  the bar, so the next block's head shows on the first screen (no false floor). **Nothing snaps:** the owner removed
  block-by-block scrolling on 2026-10-25 ("it acts like a magnet"); bringing back `scroll-snap-type`, or a wheel handler
  that turns a notch into a block, is his call, not a design tweak. **Nothing scales:** the site renders at its own size
  on every screen (ADR-090: he rejected `zoom` by name); a wider window is more sky around the 1180-px column.
  **Spacing is roles** (`SPACE`, `CARD_PAD`, `PAD` in `_site/Section.tsx`, an 8-px grid where each role is twice the one
  inside it): a head 12/16 · a card 24 inside, 16 between its parts · cards 16 apart · a column's groups 32 · a head to
  its content 48 from `lg` · a split's columns 64, **its head at the top of its column** (where the eye enters, the
  F-pattern), never centred against a taller one · block to block 96 from `lg` (64 below). A new section uses the roles,
  never a fresh `mt-10` or `gap-14`. The UI gate's `motion` group scrolls every block to the top of the screen at
  1440×900 and 1920×950: every object whose place is clear of the window's bottom eighth has arrived, and the column
  is at rest. Display type: `text-site-display` (hero) ·
  `site-hero` (a page's title) · `site-title` (a section's) · `site-lede[-lg]`, fluid. Icons that stand for a section
  sit in `IconTile` (draw on arrival in 2.2 s, stroke after stroke, so the eye follows the pen, and again in 1.5 s on
  hover; sheen, lift; tones brand · ink · onInk · muted). Some panes carry `<Glint />` (light crossing the glass every
  2.5–3.5 s, each pane on its own period from a hash of `useId`, under the words; `tone="ink"` on ink; gone under
  reduced motion) — one or two a block, never every pane. An engine's mark is `EngineMark`: its own logo in its own
  colours with no box (ADR-124), drawn inline from `ENGINE_GLYPHS` (path data that traces to the brand's official file,
  its `source` named, under a kilobyte unless the icon spells the name) or its official raster at its own size, its
  initial until then; a logo is never redrawn (`CL-131`). The landing's partners are one moving band (`PartnerBand`),
  every logo at one area (`BAND_LOGO_AREA`), grey until pointed at, still under reduced motion; `/partners` is one wall of
  them (`PartnerWall`, `WALL_LOGO_AREA`, ADR-125): no box around any partner, no company record in the opening, the
  program under each logo and the standing only where it is more than a program. A logo's weight is its drawing's area:
  a file's empty margin is cut before it is sized (an SVG's viewBox to its `getBBox`), and a file a company publishes only
  in white says `white` and is drawn in ink (`ME-153`); a row of logos carries `data-equal-logos`, and the UI gate's pages
  group fails when its drawn areas differ by more than a tenth (`unequalLogos`). A hyphen-joined name
  in copy goes through `keepNamesWhole` (AES-256-GCM never breaks). The hero's picture is the owner's automation factory
  (ADR-086), built in Blender from code (`app/scripts/eco-factory/`, headless with `blender -b`, never as a long job through
  MCP in the open Blender, `ME-39`) and published as a still plus a transparent VP9 loop that a capable desktop plays over it
  after idle (`HeroVisual`; Safari, phones and reduced motion keep the still, `W-33`); **after changing a source of the White
  render (`factory/*.py`, `factory/moods/white.json`, the logo, `render.py`, `run.py`) or `fromFrame` in `_site/eco/still.ts`,
  render the loop again and run `npm run eco:hero`** (its README; about an hour), and `still.test.ts` fails until the stamp
  (`scripts/eco-factory/stamp.json`) matches the sources (`ME-36`). Run `gitleaks git --staged` on what a render will stamp
  before it starts (`ME-41`), and the factory's tool tests by hand (`npm run eco:test`, `W-34`). Copy rules from the UX skills: no long dashes in the site's
  sentences, no emoji, one thing leads per screen. **The site promises; it never explains our machinery (ADR-087):** no stack, no vendor of ours (the privacy and cookie
  policies name the processors the law asks for), no class name, no internal status or process on a public page — a
  security claim is a commitment ("a key is sent only to the address it was saved for"), not a mechanism. **A site path never repeats a dashboard path — one URL space**
  (`site-paths.test.ts`, `ME-33`). **The one exception to "no vendor of ours" is the partners list (ADR-123):** `app/_site/partners.ts`
  feeds the landing's `partners` block and `/partners`; it holds only programs the owner confirmed, each with where it truly stands
  (`build`, `planned`, `program`; `inProduct` only for a partner the privacy policy names as a processor, which `partners.test.ts`
  holds), and every partner wears its logo from an official file in `public/brand/partners/`, never its name set in type
  (ADR-125). Orbit and OpenCut Studio are never named on the site.
- **A public page also describes itself (ADR-078):** a folder under `app/(site)/`, its path in `lib/site-paths.ts`, a row in `SITE_PAGE_META` (`app/_site/metadata.ts`) and `export const metadata = sitePageMetadata('/x')` — the canonical, the cards, the sitemap and `llms.txt` follow, and `metadata.test.ts` fails on a page that skips the row. Structured data (`app/_site/jsonld.ts`) says only what the page says, in the visitor's language — never a price, a rating or a profile nobody confirmed. The training policy is the zone's (Cloudflare's managed `robots.txt`, prepended at the edge), never a line in ours. The dashboard host and `/invite/…` leave with `X-Robots-Tag: noindex` from the middleware. `wrangler dev` replaces the Host header with its first route's, so host-dependent behaviour is checked on the Worker with `--local-upstream dashboard.uwumat9.com` (ISSUES §3). **The share card** (`public/brand/og.jpg`) is drawn from `scripts/og-card/card.html` by `npm run og:card` — English only, the hero's words (`metadata.test.ts` reads the template), the mascot as part of the scene (no disc, no badge; ADR-079).
- **A legal page follows the code (2026-11-18, ISSUES `PRD-24`, `ME-140`):** `app/src/app/(site)/legal-pages.test.tsx` fails when a platform built in `PLATFORM_REGISTRY` goes unnamed in the privacy policy's publishing item, when its withdrawal sentence names other platforms than those whose sign-in has a revoke (`revokesOnDisconnect`), when YouTube's III.A links go, or when the code sets a cookie the cookie policy's `COOKIE_ROWS` does not list. A feature that stores, sends or sets something changes its legal page in the same commit, in both languages; which pages it touches is read from what the code does, not from which pages name the feature.
- **A dialog is portalled to `<body>`, outside every `main`:** no `<header>`/`<footer>` inside it — they become a second banner and contentinfo landmark (`CL-68`); `Modal` uses `div`s. Audit a page with its dialog open, not only closed — **and where focus lands when it opens:** sample `document.activeElement` after opening, over several fresh loads (`CL-71`, `ME-26`). `Portal` renders in the same commit as the state that opened it (`useSyncExternalStore`, null on the server and while hydrating); never move it back into an effect — `useDialog`'s next-frame focus then loses the race. Popovers and menus come from `lib/usePopover.ts` (`usePopover` · `useMenu`): focus in on open, Escape back to the button, closed by a click outside or focus leaving; a menu adds the arrows and sends Tab back to its button. A form never sits inside a menu — it opens a `Modal` (`CL-75`). A dialog may open over another (a clip played from a video's details): only the one on top answers Escape and holds Tab (`lib/dialog-stack.ts`, in `useDialog`), and its line in the UI gate's `DIALOGS` says `over: true`. **A dialog holds Tab by asking whether a stop stands after focus** (`lib/tab-stops.ts`, ADR-122): a list of everything focusable ends in things Tab never stops on (an unselected tab of a row, a radio of a group, a part made `inert`), so "is focus on the last one?" let Tab out; the gate walks Tab and Shift+Tab past both ends of every modal dialog. **`Modal` also takes** `bar` (a row that stays under the title while the body scrolls), `fit` (the body as tall as what it holds, gliding between heights: `FitHeight`; a new window takes it) and `overlay` (a state that takes the whole window, everything under it `inert`).
- **A control is named by what it shows.** No `aria-label` on a control that has visible words — add
  `sr-only` words for context instead (a shorter label hides the figure from a screen reader and breaks
  voice control, WCAG 2.5.3); decorative initials are painted (`data-initial` +
  `before:content-[attr(data-initial)]`), not written; card heads are `h2` under the page's `h1`; a
  locked card inside a list is `<li>` › `div[role=group]`. Audit with axe-core over the preview pages in
  both languages at 1440 and 390 — zero findings is the bar, and it is not a WCAG claim.
- **The UI gate is `npm run ui:check` (ADR-076; `contrast` and `motion` groups since ADR-083, `wide` since ADR-122: at 1920 the rail and the bar stand at the window's edges)** — each group prints only when it ends, so a long one (`pages`, `contrast`: about seven minutes each) is run in the background; run it after any UI change, against `UWU_DESIGN_PREVIEW=1 next start -p 3100` on a build made with the two Supabase placeholders `ui.yml` sets (the pages group refuses a build without them, `ME-111`) (or
  `npm run ui:check:worker` after `cf:build`, which Deploy runs on the bundle it ships whenever a file under `app/` that is not a test changed since the commit production runs, ADR-128). It loads every preview page (active, empty, and as a viewer),
  public page, sign-in page and the 404 in en/ar at **1440/1024/768/390** — zero axe findings, no page wider than the window, **no control's words
  spilling out of it, no two controls covering each other, no blurred pane hanging outside its backdrop root**, no console error — opens
  every dialog (focus inside, zero findings open, every Tab press heard by the page, Escape returns focus), walks both menus and opens both phone sheets from the keyboard.
  **A panel that hangs under a bar is portalled to `<body>` and placed with `lib/anchor.ts`** (`hangBelow` / `hangUnder` / `useAnchorRect`) —
  inside a blurred bar it cannot be glass (`CL-80`); a non-menu panel passes `onPanelKey` so Tab out of it returns to its button. In the sandbox set
  `UI_CHECK_CHROME=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`. A new dialog gets a line in its `DIALOGS` list. **It measures a page once it is ready** (`revealAll`: React has hydrated it, each scroll position painted twice, every `[data-reveal]` at rest, a missed one cued on its own); a new check measures after that, never after a fixed wait, and on GitHub each group's findings come back as job annotations (`CL-94`). **Text is
  `ink-600` or darker since the glass went clear (ADR-083):** through a 10% pane the sky behind a word is about 0.6 luminance where it
  is tinted, and `ink-500` reads 3.4:1 there — `ink-500` is for icons, placeholders and disabled controls, `ink-400` for decorative
  icons; a small link on glass is `brand-700` (`brand-600` is the accent's text); a lede on the bare sky is
  `ink-700`. axe calls glass "incomplete", so the `contrast` group, which measures the pixels, is the check. A table's flexible column is `w-full max-w-0` and its short columns `whitespace-nowrap`, or the table widens to its longest line (or squeezes the others). **A name from a customer's data is `dir="auto"` + `align-page`** (cut at its own end, aligned by the page — `match-parent` does not work in Chrome); where people find things by name it wraps, in compact lists it truncates (`CL-76`).
- **Visual QA is a screenshot, not a build.** `UWU_DESIGN_PREVIEW=1 next dev -p 3100`, then
  `node shot.mjs http://localhost:3100/design-preview/<page>?state=active|empty&locale=en|ar <png>`
  (playwright-core + `/opt/pw-browsers` Chromium). Check en, ar (RTL), empty, active and 390px — and at 390px
  MEASURE: `document.documentElement.scrollWidth` must equal the viewport; if not, list the outermost elements whose
  `getBoundingClientRect().right` passes it. A wider page only shows up as a wider screenshot. `CardHead`'s `sub` is
  a nowrap count label, never a sentence. `?role=viewer|member|admin|owner` shows a page as that role.

### persimmon-on-paper (ADR-036 + ADR-037, 2026-07-30) — tokens, type, bridge, data spine: STILL BINDING; materials SUPERSEDED by Liquid Glass above
> **Binding except where the Liquid Glass section above says otherwise. SUPERSEDES Vision UI and everything below** (kept only as history). Unlike every earlier
> reskin this one arrived as **real source**, not a spec — working Tailwind config, `globals.css`, ~70
> components and ~25 reference pages, all Arabic-first and RTL-native. The reference pages live at
> `Migration/3-REFERENCE-DO-NOT-COPY/` (gitignored). That folder name means "do not copy **blind**":
> they were written against a seeded demo store, so they must be repointed at the real data spine.
- **LIGHT is the only theme.** `globals.css` has **zero** `[data-theme]` blocks by design, so the
  light/dark control was removed rather than kept — a toggle with nothing to toggle is a dead control.
  The pre-paint script's `rf-theme`/`rf-glass`/`rf-bg-*` keys are inert; the whole
  `components/appearance/` subtree and `theme-toggle.tsx` are retired.
- **Tokens** (single source: `app/src/app/globals.css`) — **v2 values since `c3242a2` (2026-10-18)**,
  recorded here after the fact because that commit shipped without an ADR: paper `#f8f7f4` · canvas
  `#efece6` · ink ladder `#121115` (text) → `#19181d` → `#424049` → `#6b6972` → `#8d8b95` → `#b5b3bc` →
  `#d8d5cf` → `#e4e1db` (hairline) → `#eceae4` (wash) · brand **persimmon** `#e04f26`, deep `#be3d18`,
  lift `#ff8454` — **the brand is the logo's own colours since ADR-093** (rose `#e04b7e`/`#c0306a`/`#ff94b8` between ADR-090 and it; the Liquid Glass section above).
  (v1 was paper `#fbfaf7`, ink `#18171a`…`#f0eee9`, persimmon `#d9542b`/`#b8421f`/`#ff8a5c`.)
  `SERIES_HEX[0]` below still holds the v1 persimmon `#D9542B`.
  Charts use five FIXED categorical slots (`lib/series.ts` `SERIES_HEX`: `#D9542B` `#2C6EA8` `#B0810E`
  `#0E7C5A` `#7A4B8F`) — one slot per platform, assigned once, never cycled.
- **Type:** IBM Plex Sans Arabic via `next/font` (weights 400/500/600/700), `--font-ar`. Named steps,
  not Tailwind's scale: `text-body` `text-card` `text-sub` `text-lead` `text-page` `text-hero`
  `text-stat` `text-kpi` `text-tile`, plus a mono ladder `text-mono-xs|sm|lg` for data and `.eyebrow`
  for label caps. `.tnum`/`tabular-nums` on every figure.
- **⚠️ THE TOKEN BRIDGE — read before touching `tailwind.config.ts`.** The config **overrides**
  Tailwind's `spacing`/`fontSize`/`colors`/`borderRadius`/`letterSpacing` scales, and it additionally
  keeps ~185 **legacy class names alive pointing at the NEW values** so 56 files did not have to be
  swept (ADR-036). Consequence: **`bg-card`, `text-fg`, `border-border` etc. still compile and are now
  misleading** — they paint things the token block no longer names. Prefer the canonical names in new
  code. Three legacy names are deliberately NOT bridged and must never be re-added: `card` and `tile`
  (both `colors.card` and `fontSize.card` emit `.text-card`, and Tailwind writes `textColor` after
  `fontSize`, so bridging the colour silently kills the size everywhere) and `ink` (old `--ink` was a
  hairline, new `ink` is text — that one renders **wrong**, not blank).
- **⚠️ A class outside a replaced scale emits ZERO CSS while `tsc`, `lint` and `build` all stay green.**
  `node scripts/check-dead-classes.mjs` is the ONLY gate that catches it. Run it on every UI change.
- **Materials:** `.card` (white, 1px `ink-150` hairline, `rounded-card`) · `.card-static` · `.eyebrow` ·
  `.rule-dotted` (row separator inside a card — a card is already a box; boxing rows inside it turns a
  dashboard into a filing cabinet) · `.on-ink` (white-on-ink subtree) · `.hatch` / `.hatch-lt` /
  `.grain` / `.scrim-poster` (over-media) · `.ltr-num` · `.legal-prose` (the ten ported static pages) ·
  `.ocean-bg` (historical name; now paper + a faint ink dot field).
- **Shell:** `components/shell/` — `DashboardShell` (client: palette state + `MotionConfig` +
  `StudioProvider`), `Sidebar` (grouped rail from `lib/nav.ts`, counts only where the number is
  actionable), `Topbar` (condenses past 18px of scroll — and opens only under 6, two thresholds, `BUG-12` — and slides the page title in as the real `<h1>`
  leaves), `PageHeader` + `ProductionActions`, `MobileNav`, `CommandPalette` (⌘K), `ActivityCenter`,
  `Overlays`.
- **The data spine (ADR-037) — every dashboard component binds to this.** `(dashboard)/layout.tsx` is a
  Server Component that calls `loadStudioData(orgId)` **once per request**; components read
  `useStudio()` / `useView()` from `lib/studio/provider`. `lib/studio/derive.ts` holds every product
  rule. `stateOf(section)` DERIVES emptiness from real rows — so "a workspace with no data is never a
  grid of zeroes" holds automatically. **`lib/_demo/` is the landing page's mock ONLY; never import it
  from a dashboard route.**
- **BUILT-OR-SOON HAS ONE SOURCE (ADR-058):** `app/src/lib/engines/registry.ts`. The landing page
  and the Connections page read `stateOf(id)` from it; `components/ui/SoonBadge.tsx` renders the badge
  from an id, never from a state a page typed. `registry.test.ts` fails when a `built` entry has no code
  under `lib/<home>` or a `soon` entry's folder has appeared — flip the entry, don't edit a page.
- **NO FAKE ACTIONS.** The reference `Overlays.tsx` shipped with every action stubbed to a success
  toast. Every control must call a real Server Action and surface **what the server said**, be a real
  link, or say it is not built (`<CapabilityNote>`). Never a pre-written success string.
- Iron rules hold: real Arabic (no Lorem), AA contrast, all states (default/loading/empty/error/
  disabled/focus/selected), logical RTL properties (`ps`/`pe`/`ms`/`me`/`start`/`end`), `.ltr` only on
  **inline** spans, and **any new colour enters the token block first**.

### «Vision UI Dashboard» (ADR-035, 2026-07-27) — ⛔ SUPERSEDED by persimmon-on-paper above
> Historical — no longer binding. Source: Creative Tim/Simmmple **Vision UI Dashboard React** — `github.com/creativetimofficial/vision-ui-dashboard-react`, theme files `src/assets/theme/base/{colors,typography,borders,boxShadows}.js` + `components/card/index.js`. **It is Material-UI**, so it can never be installed alongside Tailwind (own reset, own styling engine, DOM-manipulating JS against React, two systems shipped) — it is re-expressed through our token layer. Read the theme files before touching UI.
- **DARK is the default** — Vision UI ships no light mode. `[data-theme='light']` is a derived opt-in; the pre-paint script in `app/layout.tsx` stores `light` as the only non-default value. **Gradients, shadows and hover motion are all PART of this language** (the Apple system banned all three).
- **The five things that make it read as Vision UI:** **(1)** a deep navy `#030c1d` "space" canvas under a fixed `cover` gradient — never flat black. **(2)** Cards are a **diagonal gradient** `126.97deg rgba(6,11,40,.74) → rgba(10,14,35,.71)` + backdrop blur, radius 20, padding 22px, wide soft shadow — never a flat fill. **(3) THE SIGNATURE:** a radial hairline `radial-gradient(94.43% 69.43% at 50% 50%, #fff, transparent)` painted through a mask so it glows brightest mid-edge and fades at the corners (`.card::before`, or `.ring-gradient` on any surface). **(4)** An accent **PAIR**, not one: info blue `#0075ff → #21d4fd` and primary violet `#4318ff → #9f7aea`. **(5)** Plus Jakarta Sans — headings **500**, buttons **700**, body 16px.
- **Enforcement is again in `app/tailwind.config.ts`, which OVERRIDES Tailwind's scales** — `text-base`=16px, `font-semibold`=**500** (the ladder is 300/400/500/700, no 600), `rounded-card`=20 / `rounded-button`=12 / `rounded-form`=24, and the shadow scale is Vision UI's own. **A future reskin must revisit this config, not just `globals.css`.**
- Tokens (single source: `app/src/app/globals.css`): bg `#030c1d` · surface `#0f1535` · card `#060b28` (gradient) · card-2 `#1a1f37` · border `#56577a` · fg white · muted `#a0aec0` · success `#01b574` · warning `#ffb547` · danger fill `#e31a1a` / text `#ee5d50`.
- Materials: `.card` (gradient+blur+glowing ring) · `.card-static` (no ring, for nesting) · `.btn-pop` (violet primary) · `.btn-info` (blue→cyan) · `.btn-ghost` · `.btn-utility` · `.chip` (selected = info gradient fill) · `.input-base` (r24) · `.surface-sidenav` / `.surface-chrome` · `.overlay-glass` (menu gradient) · `.shadow-product` · `.ring-gradient` · `bg-gradient-brand` / `bg-gradient-info`.
- **Documented deviations** (see ADR-035): card blur capped at **24px** (upstream `blur(120px)` is a real GPU cost and is invisible through a 74%-opaque gradient — kept as `--card-blur`); the derived light theme **darkens** Vision UI's blue (`#0075ff` is 4.2:1 on white) and its status tones; chart **axis ticks are `#718096`** because recharts writes them as SVG presentation attributes where `var()` does not resolve, so one value must clear AA on both surfaces (tooltips are real inline styles and DO follow the theme); Arabic keeps normal letter-spacing and is carried by IBM Plex Sans Arabic.
- Iron rules hold: both themes, all states, real Arabic, AA contrast, logical RTL properties (ps/pe/ms/me), `.ltr` only on **inline** spans, and **any new colour enters the token block first**.

### «Apple» design system (ADR-033, 2026-07-26) — ⛔ SUPERSEDED by Vision UI above
> Historical. The source of truth is **`apple.design.md` at the repo root** — a DESIGN.md-format spec of Apple's marketing system, supplied by the owner. That file is a design INPUT, not one of the 7 canonical docs (§11); read it before touching UI.
- Philosophy: photography-first, museum-grade restraint. UI chrome recedes so the content speaks. Density is deliberately LOW — when a layout feels cramped, add space, don't shrink type.
- **The five rules** (breaking one is a bug): **(1) ONE accent** — Action Blue `#0066cc` is every link, CTA, focus signal and selected state; there is no second brand colour (`--brand-2`/`--brand-3`/`--pop` are aliases that all resolve to it). **(2) ONE shadow** — `--shadow-product` (`rgb(0 0 0/.22) 3px 5px 30px`) on imagery only; in this app that means clip/video thumbnails, which ARE our "product photography". Cards/buttons/chrome get a 1px hairline; elevation comes from surface-colour change and backdrop blur. **(3) No hover choreography** — default + pressed only; buttons press with `scale(.95)`; hover feedback is colour/opacity, never movement. **(4) Type ladder 300/400/600/700** — weight 500 does not exist; body is **17px**, not 16px. **(5) Radii grammar** — 0 / 5 / 8 / 11 / 18 / pill, nothing in between.
- **Enforcement lives in `app/tailwind.config.ts`, which now OVERRIDES Tailwind's scales rather than extending them** — `text-base`=17px, `font-medium`=600, `rounded-xl|2xl|3xl`=18px, and every `shadow-*` step except `product`/`overlay` resolves to `none`. This is why ~90 UI files conform without call-site edits. **A future reskin must revisit this config, not just `globals.css`.**
- Tokens (single source: `app/src/app/globals.css`): canvas parchment `#f5f5f7` · card/surface white · pearl `#fafafc` · hairline `#e0e0e0` · divider-soft `#f0f0f0` · ink `#1d1d1f` · muted `#7a7a7a` / muted-strong `#333333` · Action Blue `#0066cc`, focus `#0071e3`, on-dark Sky Link Blue `#2997ff`. **LIGHT is the default**; `[data-theme='dark']` derives from the spec's own near-black tiles `#272729`/`#2a2a2c`/`#252527` with Sky Link Blue as the accent.
- Materials (class names historical, implementations Apple): `.card` = white + 1px hairline + r18 + **no shadow** · `.btn-pop` = Action Blue **pill** primary · `.btn-ghost` = transparent pill + blue border · `.btn-hero` = 18px/300 pill · `.btn-utility` = ink rect r8 · `.btn-pearl` = pearl capsule r11 + 3px soft ring · `.chip` = pill filter, selected = **2px blue border, never a fill** · `.input-base` = pill field ≥44px (textarea relaxes to r11) · `.surface-chrome`/`.overlay-glass` = frosted parchment 80% + blur · `.tile-light|parchment|dark` = full-bleed bands where **the colour change IS the divider** (no rules, no borders, 80px padding, zero gap) · `.shadow-product` · `.font-display`.
- Type: SF Pro via `-apple-system` (real on Apple devices) → **Inter** → **IBM Plex Sans Arabic**, with the spec's Inter adjustment (line-height 1.47→1.44). Scale: 10/12/14/**17**/21/24/28/34/40/56.
- **Documented deviations** (extensions the spec's own "Known Gaps" leave open — see ADR-033): status colours (Apple system green/orange/red, split into an AA-safe text tone and a vivid `*-fill` for dots/bars/charts, **never a large background**); chart series 2–6 from Apple's system family; **Arabic gets NO negative letter-spacing** (connected script — tracking lives on `.ltr` for Latin/numeric runs only); one `--shadow-overlay` for floating layers; over-media scrims stay.
- Iron rules hold: both themes, all states, real Arabic, AA contrast, logical RTL properties (ps/pe/ms/me), and **any new colour enters the token block first**.

### «Rhombus» Figma kit (ADR-032, 2026-07-26) — ⛔ SUPERSEDED by Apple above
> Historical. Implemented **1:1 from the owner's Figma kit** — "Rhombus Multi-Purpose Dashboard UI Kit" (file `Vtr3WcdxiCVSK158vz6Mj6`, community free-sample: 2 real screens — CRM Overview + Job Search — whose language covers everything; the "full pages" in that file are flat preview images of a separate paid kit). Tokens/specs extracted via the Figma MCP (`get_variable_defs` + `get_design_context`).
- Look: calm light SaaS. Canvas `#F9F9F9`; **white cards, radius 12, shadow `0 1px 3px rgb(0 0 0 / 8%)`, NO borders**; hairlines `#DCDCDC` for structure; white sidebar (250px in the kit; ours 272) + white topbar with hairline separators.
- Color: **brand purple `#775DA6`** (primary buttons/links/active states — white text), **faded purple `#F1EDF7`** = the active-pill/selected fill (`bg-brand-soft text-brand`), teal `#70B6C1`, coral `#F9837C` (alert), yellow `#F3CC5C`, pink `#FFB1B7`. Text `#202020` primary / `#898989` secondary. Token text-variants darkened for AA (`--success #4C9AA6`, `--warning #C79A2A`, `--danger #E4685F`) — charts/fills use the raw kit hues.
- Type: **Inter** (Latin) + **IBM Plex Sans Arabic** (pairing) — H1 36/600 · H2 24/600 · body 14 · captions 12; numbers Inter Bold 24/32 with `tabular-nums` (`.tnum`; no mono font). Buttons: kit primary = h-40, radius 8, semibold 14 (`.btn-pop` — purple, hover brightness .94).
- Anatomy refs: KPI card = bold-24 value + muted-14 label + end icon + **4-5px progress bar** (track `#DCDCDC`, colored fill) + muted-12 percent. Table rows 72px with `#F4F4F6`-ish row tint + hairline title row. Status = **colored dot + quiet text** (Badge = white pill + hairline + tone dot). Chart palette `['#775DA6','#70B6C1','#F9837C','#F3CC5C','#FFB1B7']`, grid `#DCDCDC`, area fill = line color @ ~12%.
- **DEFAULT THEME = LIGHT** (the kit's canonical look; `data-theme='dark'` = derived dark with the same hues — bg `#161619`, card `#1E1E22`, border `#2E2E34`, brand lightened `#9B85C9`). Pre-paint script + ThemeToggle semantics inverted accordingly.
- Class names are historical (`.overlay-glass`, `.btn-pop`, `ink` token = hairline alias) — implementations are Rhombus; don't rename casually. Over-media scrims (black + white text on thumbnails) remain the sanctioned exception. Iron rules hold: both themes, all states, real Arabic, AA contrast, new colors enter the token block first.

### «Raw Studio» Neo-Brutalism (ADR-031, 2026-07-26) — ⛔ SUPERSEDED by Rhombus above
> Historical (lived a few hours; owner pivoted to the Rhombus kit). All new UI follows Rhombus.
- Philosophy: structure IS the decoration — thick ink borders, hard offset shadows, flat loud color blocks; every interactive element visibly pressable; **zero transparency, zero blur, zero gradients, zero soft shadows**.
- Tokens (single source: `app/src/app/globals.css`): `:root` = dark "Night Studio" (default) — paper `#161511`, card `#211F1A`, ink `#F5F2EA` (structural borders), shadow-ink `#000`; `[data-theme='light']` = the canonical cream "Paper" — paper `#FAF6EF`, card `#FFFFFF`, ink `#111111`. Accents both themes: **brand violet** `#7C3AED`/`#8B5CF6` (actions/links — white text on it), **pop yellow** `#FFD400` (THE signature: main CTA + the yellow `shadow-glow`), pink companion `#FF5D8F`, flat semantics (green/amber/red).
- Materials → stickers (class NAMES kept from the glass era, implementations flipped): `.card` = flat fill + **3px ink border** + hard offset shadow `-5px 5px 0` (bottom-START — app is RTL) + hover `translate(2px,-2px)` with a bigger shadow; `.overlay-glass`/`.glass-dark` = solid bordered panels; `.input-base`/`.input-glass` = flat 2px-ink fields (focus = violet border + `-3px 3px 0` violet shadow); `.surface-chrome` = flat bar; **`.btn-pop`** = yellow sticker CTA, ALWAYS ink-on-yellow (`#111` text+border), press-sink on :active (`translate(-4px,4px)` + shadow 0). Badges = flat sticker fills + 2px ink border (dark text on yellow/green/amber, white on violet/red).
- Type: **Cairo** 400–900 (headlines 800+), **Space Mono** for data/numerals — `.tnum` = tabular + mono (Arabic glyphs auto-fallback to Cairo). Arabic-first RTL; Latin/numeric runs LTR-isolated.
- Radii ≤ 16px (`rounded-card` = 14px, buttons 10px, pills 999). Tailwind shadows: `shadow-card -3px 3px 0` · `card-hover -5px 5px 0` · `pop -8px 8px 0` (ink) · **`glow` = `-4px 4px 0` YELLOW**.
- Backdrop: flat paper + a faint ink **dot grid** (`.ocean-bg` repurposed; Appearance mode value `'pillar'` kept for stored prefs; the `--glass` transparency slider is inert).
- EXEMPT: dark scrims + white text OVER MEDIA (video thumbnails/covers) stay — media legibility trumps flatness.
- A11y: AA contrast everywhere, visible 2–3px focus rings, `prefers-reduced-motion` kills movement but keeps color feedback. Iron rules still hold: both themes, all states, real Arabic, any new color enters the token block first.

### docs/DESIGN_CONTRACT.md + docs/APPLE_GLASS_PROMPT.md — the design contract ("Aurora Glass" → "Apple Liquid Glass") — ⛔ SUPERSEDED by Raw Studio above
> Historical. `APPLE_GLASS_PROMPT.md` was the LATER decision and **superseded the DESIGN_CONTRACT color palette** — the UI was **neutral/monochrome Apple "Liquid Glass"** (graphite/white/silver, NO violet/blue/aurora chrome). Everything else in the contract (geometry, motion, materials model, iron rules) still holds. Live tokens: `app/src/app/globals.css` (`:root` dark + `[data-theme='light']` + `--mat*` material vars; `.card` is a material; `--gradient-brand` graphite; monochrome accent) and `uwumat9-site/styles.css`.
- Philosophy: Apple HIG — Deference (content floats, UI disappears), Clarity (neutral grey + clean contrast + negative space), Depth via materials not color. Arabic-first RTL; Latin numbers/links/names isolated LTR (`unicode-bidi: isolate`); tabular-nums for data.
- Materials (glass), bottom→top: `backdrop-filter: blur() saturate(180%)` → translucent white fill → 1px translucent border → specular `inset 0 1px 0 rgba(255,255,255,α)` → soft outer shadow. Layers (dark fill / light fill / blur px): UltraThin `.04`/`.55`/20 · Thin (default card) `.06`/`.70`/24 · Regular `.10`/`.80`/36 · Chrome (bars/sheets) `rgba(22,22,24,.62)`/`.72`/50. Max **2** material layers stacked; each needs a solid fallback (`@supports not (backdrop-filter)`, `prefers-reduced-transparency`).
- Neutral palette — Dark "Graphite": canvas `#0A0A0B`, surface `#161618`, elevated `#2C2C2E`, hairline `#3A3A3C`, label `#F5F5F7`, secondary `rgba(235,235,245,.60)`, accent silver `#E5E5EA`. Light "Frost": canvas `#F2F2F7`, card white + `rgba(255,255,255,.70)`, hairline `#D1D1D6`, label `#1D1D1F`, accent graphite `#48484A`. Buttons monochrome (graphite gradient, white text — "Sign in with Apple" style); NO brand color as chrome. Semantics = state only (dot/badge/icon, never a big background): Success `#30D158`/`#34C759`, Warning `#FF9F0A`/`#FF9500`, Danger `#FF453A`/`#FF3B30`.
- Wallpaper is the glass refraction source: a calm photographic bg (`bg.jpg`, ~2560px, <500KB) as a `fixed` layer behind everything + a readability scrim (dark `rgb(8 8 10 /.52–.72)`, light `rgb(242 242 247 /.74–.86)`); site `.aurora`, dashboard `body::before`. Important text sits on a material, not the raw image.
- Geometry: continuous/squircle corners `xs 10 · sm 12 · md 16 · lg 20 · xl 26 · pill 999`; 8pt grid (4pt sub); columns 4/8/12 (mobile/tablet/desktop); touch targets ≥ 44pt; spacing scale `4 8 12 16 20 24 32 40 56 64`; elevation e1–e4.
- Type: SF Pro / SF Arabic → web `-apple-system, system-ui` + `IBM Plex Sans Arabic`; Apple scale (LargeTitle 34 / Title 28/22/20 / Headline 17 / Body 17 / Footnote 13 / Caption 12); Arabic line-height 1.5–1.7; Dynamic Type.
- Motion: springs Default `response .5 / damping .82`, Interactive `.35/.86`; easing `cubic-bezier(0.32,0.72,0,1)`; durations 200/300/400ms; **transform/opacity only** (120fps target); button press scale 0.96; stagger 40–60ms; shared-element card→detail; glass skeleton shimmer.
- Accessibility (mandatory): WCAG **AA** contrast over every material (add scrim/fill if weak); `prefers-reduced-transparency` → solid surfaces; `prefers-reduced-motion` → fade only; clear neutral focus ring; logical RTL reading order.
- Iron rules: no skipped screens/states; no Lorem Ipsum (real Arabic); every screen covers default/loading/empty/error/success/disabled/focus/hover/pressed/selected; both themes; obey tokens literally; any new color must come from the token system (no ad-hoc bright hex).
- Screen manifest (binding build order): Landing (done) → Login → Signup → OTP → Forgot password → Onboarding (4 steps) → App Shell (right sidebar + tab bar) → Overview → Ideas → Pipeline (all clip states) → Clip editor → Calendar → Analytics → Tools & costs → Content profile → Connections & accounts → Settings → AI assistant → Progress popover → global states (404/Empty/Skeletons/Toasts/Dialogs/Splash/Offline).

### docs/STITCH_MASTER_PROMPT.md
- Google Stitch generation brief (palette superseded by the neutral Apple direction above; the copy/structure spec is still the reference). Holds the exact Arabic copy per screen.
- Durable UI facts: right sidebar 272px (RTL); topbar = live progress pill + world-clock chip (Egypt/Saudi/UAE/Kuwait/Bahrain/Lebanon/Morocco) + currency toggle (USD/EGP) + avatar/sign-out. Dashboard nav order: نظرة عامة، الأفكار، خط الإنتاج، التقويم، التحليلات، الأدوات والتكاليف، ملف المحتوى، الاتصال والحسابات، الإعدادات، المساعد الذكي. Pipeline clip card = 9:16 preview + status badge + caption + LTR timecode chip + virality % + status-specific actions. Marketing stats: 595K+ followers, 55M+ views, ~9 clips/video. Original font Cairo (now SF/IBM Plex per the Apple contract).

### docs/OAUTH_REFERENCE.md — unified dashboard-side OAuth (ADR-027)
> All flows land on `/auth/<platform>/callback` at `https://dashboard.uwumat9.com` (origin derived from the request). Confirmed vs official docs 2026-07.
> ✅ Since 2026-10-22 the code matches this line again: `getPublicOrigin()` (`lib/oauth/origin.ts`) derives the OAuth origin from `DASHBOARD_URL` first, and the start route refuses (`origin_mismatch`) when the request host is not the host the callback will land on. Between 2026-10-17 and then it trusted `APP_URL` (the apex) and every connect failed with `state_mismatch` — ISSUES `BUG-3`, open until one live connect confirms it. *(Note 2026-11-06: `BUG-3` was closed by `CL-40` when this code left `main` with ADR-061; its lesson stays in ISSUES §3.)*
- TikTok + Google(YouTube) = full auth-code with refresh_token; TikTok **requires PKCE (S256)**. Meta (FB+IG) = code→token, **no refresh token** (exchange short→long-lived 60d user token → derive a non-expiring Page token). Graph API pinned **v25.0**. Instagram = **Path A** (Facebook Login + IG scopes on a linked Page): one route, one token store. Snapchat = confidential, no PKCE. CSRF: random `state` in an HttpOnly SameSite=Lax cookie; TikTok also stores the PKCE `code_verifier` server-side.
- Redirect URIs (exact): tiktok/youtube/facebook/snapchat = `https://dashboard.uwumat9.com/auth/<p>/callback`; IG reuses the Facebook redirect. localhost dev OK for YouTube/Facebook/Snapchat; TikTok is HTTPS-only (needs a tunnel).
- TikTok: authorize `https://www.tiktok.com/v2/auth/authorize/` (scope comma-separated `user.info.basic,video.upload,video.publish`, S256 challenge); token `POST https://open.tiktokapis.com/v2/oauth/token/` (URL-decode `code` first) → access 24h, refresh 365d **and rotates — store the new one**; persist `open_id` (identity for Content Posting API). `video.upload` = drafts/sandbox works now; `video.publish` needs App Audit.
- YouTube: authorize `https://accounts.google.com/o/oauth2/v2/auth` (scope space-delimited, **`access_type=offline`+`prompt=consent`** both required for a refresh_token); token `https://oauth2.googleapis.com/token`. Refresh token issued once, does NOT rotate — store durably. Scopes `youtube.upload`, `youtube.readonly` (+`yt-analytics.readonly`); `youtube.upload` needs Google verification for prod.
- Facebook: authorize `https://www.facebook.com/v25.0/dialog/oauth` (scope comma-separated); short token → long-lived 60d (`grant_type=fb_exchange_token`) → Page token (non-expiring) via `/v25.0/me/accounts`. Scopes `pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_engagement`. Reels: `POST /{page-id}/video_reels` on `rupload.facebook.com` (MP4 9:16 3–90s ≥720p). No refresh token — re-auth after 60d.
- Instagram (Path A): FB OAuth + `instagram_basic, instagram_content_publish`; get IG business id via `/{page-id}?fields=instagram_business_account`; publish 2-step `POST /{ig-user-id}/media` (`media_type=REELS, video_url`) → `POST /media_publish`. IG must be Professional + linked to a FB Page; 100 posts/24h.
- Snapchat (Public Profile API, **allowlist-only**, no sandbox): authorize `https://accounts.snapchat.com/login/oauth2/authorize` (scope space-delimited `snapchat-profile-api snapchat-marketing-api` — request BOTH; no PKCE); token `.../access_token` → access 1h + refresh (persist any returned). Posting on `businessapi.snapchat.com`, done in the media-worker: org→public_profile → `POST /media {type:VIDEO,key,iv}` (base64 of the raw AES-256-CBC key/IV) → multipart ADD (32MB parts) → FINALIZE → `POST /spotlights {media_id,description≤160,locale}`. Media: MP4, Spotlight 6–60s / Story 5–60s (our 95–120s clips trimmed to 60s), ≥540×960; >32MB must be multipart; media object ~24h — post immediately. Gotchas: whole-file AES-256-CBC+PKCS7 (no salt); doc header `AAuthorization` is a typo (use `Authorization`); `add_path`/`finalize_path` are the SAME region-prefixed URL (concat host + returned path).
- Vault storage per platform: hold refresh_token OR long_lived_token + `token_expires_at` + identity (`open_id`/page id) in the `meta` jsonb of `setSecret`; the access token lives in the `*_access_token` vault key.

### docs/TIKTOK_HANDOFF_PROMPT.md
- TikTok app "UwUMat9": **Sandbox first** — `video.upload` (draft → lands in TikTok Inbox for review) works WITHOUT App Audit; upgrade to `video.publish` (public direct post) needs App Review (+ likely a Business account for publish analytics). Scopes: `user.info.basic, video.upload, video.publish`.
- Domain verification (uwumat9.com on Cloudflare): easiest is a **DNS TXT** record. Terms/privacy live at `uwumat9.com/terms` and `/privacy`.
- OAuth is initiated **from the dashboard, not n8n** (Connections page "sign in with TikTok"). Redirect URI in Login Kit: `https://dashboard.uwumat9.com/auth/tiktok/callback` (local dev via tunnel). Client Key/Secret entered once in the Connections "developer settings (one-time)" drawer → stored in the encrypted `org_secrets` vault, never in code/chat.

### docs/PHASE2_WORKFLOW.md — n8n YouTube→Reels pipeline (build log & gotchas)
- ⛔ **OFFLINE since the Hostinger VPS stopped (~2026-10-16).** No `n8n` host exists (Oracle abandoned, ADR-055) — ISSUES `INF-9`. *(Note 2026-11-06: customer zero has had its own n8n since 2026-10-25, `INF-9` → `CL-90`, without this pipeline's code; its successor is the `content-repost` template, `PRD-18`.)* Everything below is the build log of the pipeline as it ran on that VPS.
- Pipeline (was LIVE, verified end-to-end): newest LANDSCAPE video from the channel (YouTube Data API v3, ≥5 min, landscape guard rejects vertical) → dedup vs `source_videos` → media-worker `/download` (video + Arabic transcript) → Gemini picks 3 moments **95–120s (hard floor 95s)** (+virality score) → media-worker `/clip` (1080×1920) → Gemini caption per clip → save as **draft** rows in `clips` (nothing auto-published) → mark source processed → separate manual cleanup workflow → `/cleanup`. Dedup verified (re-run = 0 duplicates).
- Decisions: run ffmpeg/yt-dlp via a **separate secure media-worker API**, never n8n Execute Command (avoids shell/command injection); AI = Google Gemini (free); 3 clips/video. Reused the *logic* of n8n template #11584 but rebuilt securely (that template has command/ffmpeg injection + arbitrary shell — do NOT run as-is).
- Caption policy (owner-confirmed): simple, general, professional Arabic from the clip's speech. Forbidden: hate, racism, profanity, insults, degradation. Only allowed "negative" theme = الندب / dignified lament about injustice (resilience-after-injustice). No names, no attacks.
- Gotchas/fixes learned:
  - **YouTube datacenter-IP block** ("Sign in to confirm you're not a bot"): solved free + permanent via persistent logged-in Chromium (`--cookies-from-browser`) + bgutil PO-token provider + Deno + `--remote-components ejs:github`. Maintenance: keep the browser logged in (re-open `https://browser.srv…hstgr.cloud` if it logs out). *(Note 2026-11-06: `rf-browser` went with the VPS; the YouTube egress decided on 2026-11-05 is one bought, dedicated static ISP address, not bought yet: ADR-097, `PRD-18`.)*
  - Gemini model `gemini-2.5-flash` retired mid-build (404) → use alias `gemini-flash-latest`.
  - Subtitle 429s killed `/download` → decouple: download video first (must succeed), fetch subs best-effort (`.catch`), narrowed to `ar,en` + `--sleep-requests 1 --retries 5`.
  - Truncated Gemini JSON caused a silent 0-moment "success" → add `responseSchema` (typed array) + `maxOutputTokens:2048` + `thinkingBudget:0`; parse node repairs truncation and **fails loudly** if <1 moment; prompt pins start/end within `[0,duration]`.
  - n8n "invalid syntax": build the full Gemini request body in a Code node, send `={{ JSON.stringify($json.geminiBody) }}` (don't inline a big object literal in an expression).
  - **2-vCPU contention death-spiral**: n8n's HTTP node fires the 3 `/clip` requests concurrently → 3 ffmpeg fought 2 cores, timed out, orphaned, thrashed (load 17×); `smartblur` made it ~24 min/clip. Fixes in `media-worker/server.mjs` + `build-workflow.mjs`: encode **mutex** (one ffmpeg at a time) [key fix], **orphan kill** at each `/download`, dropped smartblur for a lighter chain (bicubic scale + hqdn3d + cas + grade, veryfast, CRF 20 ≈5 min/clip), retries on AI+Download nodes, 30-min timeout on Clip/Download. Constraint: on 2 vCPU the enhancement must stay light + serialized.
- n8n credentials (VPS era, in that n8n's encrypted vault): `RF media-worker` (httpHeaderAuth `x-worker-secret`) id `GcSCWEKaNHBNCpew`; `RF Gemini` (httpQueryAuth `?key=`) id `uWjDpgJwwaNaqLXV`; `RF Supabase` (httpCustomAuth) id `z4lsCKzUHC8cEwDU`. n8n API key + webhook secret stored encrypted in `n8n_connections`; decrypt helper **`n8n/workflows/getn8n.mjs`** (the old `scratchpad/db/` path in this line was stale — that directory does not exist). It reads both `v1` and `v2.<keyId>.…` envelopes through `n8n/workflows/envelope.mjs` (`CL-20`, 12 tests) and writes the values to a mode-`600` file instead of printing them (`CL-19`). Webhook `POST /webhook/clip-job` header-auth `x-rf-secret` (unauth → 403).
- Server containers (gone with the VPS): `rf-media-worker` (`http://rf-media-worker:8080`), `bgutil-provider` (`http://bgutil-provider:4416`), `rf-browser` (`https://browser.srv1818288.hstgr.cloud`).

### ⚡ CURRENT engines — n8n and Make behind one port (ADR-061 + ADR-065, 2026-10-23)
- **Errors are facts, worded when read (ADR-070):** 401 → `unauthorized`, 403 → `forbidden` with the engine's own line (a missing scope or a plan without API access — never "check your key"); a stored error (`engine_connections.last_error`) is the error as JSON, decoded by the loader (`lib/engines/error-codec.ts`, the zod side) and worded by `lib/engines/errors.ts` (zod-free, client-safe) — the one mapping the toasts use too. A client component that imports a zod schema ships zod; check the route table after a client import. Foreign words inside a sentence are `isolate()`d; `ltr-num` is for values, never for a `t()` sentence (`ME-22`).
- **The port** (`lib/engines/port.ts`): results, never throws; never run payloads; credentials per call; and `resolveBaseUrl(input)` — each adapter decides where its key may go **before** anything is stored (n8n: any http(s) address, path kept; Make: one of six zone hosts, stored as the zone's origin). The action layer still runs `assertPublicHttpUrl`. Wiring is `lib/engines/index.ts` (`Record<BuiltEngineId, …>` — flipping the registry without an adapter does not compile).
- **One request function** for every adapter: `lib/engines/http.ts` (`server-only`; timeout, `redirect: 'manual'`, zod-checked body, error line from a JSON `detail`/`message`). **Every array in an engine's answer is parsed with a ceiling** from `lib/engines/limits.ts` (`.max()` — zod ≥ 4.6.6 stops there instead of keeping an issue per bad element; without it a 4 MB answer cost 1 GB, `SEC-45`). A browser-side import takes constants from a zod-free module (`lib/auth/password-rules.ts`), never from one that builds a schema. Remote vocabularies (run statuses) are `Map`s — an object's `in`/index reads the prototype (`BUG-6`).
- **Make** (`lib/make/`): token header `Authorization: Token …`; zones in `lib/make/zones.ts` (client-safe — the connect form's list) are the **allowlist**, re-checked on every call; a connection is (zone, token) across the token's organizations in that zone, `elsewhere { zones }` when they live elsewhere; runs come from `/scenarios/{id}/logs` (metadata only — `/executions/{id}` is never called), at most 10 scenarios a sync (`W-21`); WARNING = `succeeded` + a `WARNING` note. Scopes the product needs: `organizations:read` + `scenarios:read`; `scenarios:write` is optional and named as such in the connect hint — only switching scenarios on/off from the dashboard needs it (ADR-069), and installs will. Built from Make's reference + `@makehq/sdk` 1.7.1, not yet a live account (`W-22`).
- **A connection takes a new key in place (ADR-071):** `replaceEngineKey` — one field, tried on the connection's OWN address, stored only if the engine accepts it; installs and runs stay. Every engine action starts from `engines/access.ts` (`session(capability)` → `locateConnection` / `reachConnection` in the caller's org, host re-vetted, key decrypted only for the call; `isFailure` guards each step). `engines/actions.test.ts` shows the pattern for testing an action: a fake Supabase that records queries and filters, then break each guarded line once to see its test fail.
- **An engine's own workflows are read live and never stored (ADR-069):** `listEngineWorkflows` (any member) and `setEngineWorkflowActive` (`workflows.manage`; the id must pass `isEngineWorkflowId` before it reaches an adapter). The panel prints the time it read the list, confirms every switch in both directions, and re-reads after. **Controls are offered by role:** client components read `useRole()` (`lib/org/role-context.tsx`) and render only what `can()` allows; the server refuses on its own regardless. A plain-text string that carries a name in the other script goes through `isolate()` (`lib/text.ts`); in JSX use `<bdi>`.
- **A workflow opens read-only as its shape (ADR-075):** `viewEngineWorkflow` (any member) → `getWorkflow` on the port → `EngineWorkflowGraph` (steps + links, ≤ 200, the version that runs: n8n 2.x's published `activeVersion`, Make's live blueprint). Only what an adapter's schema names crosses — n8n `parameters`/`credentials` and pinned data (`excludePinnedData=true`), Make `mapper`/`parameters`/filter conditions never leave the engine — and each step is built field by field; a test plants secrets in all of them and searches the result. `outlineOf` (`lib/engines/outline.ts`, client-safe) draws it as lanes of numbered steps; `/design-preview/workflow` shows it on a fixture. A list that names workflows opens one through `useWorkflowViewer()` (the connection panel, the installed list and the Runs page do); the button that opens it never disables itself — the dialog is the busy state, and a disabled button loses focus (`CL-71`). Every engine answer is capped at 4 MB in `http.ts`, measured on the stream. Way names are inferred from node types (`W-28`).
- **Engine names in copy** come from `lib/engines/names.ts` (`joinNames`, `engineNameParams` → `{built}` `{builtOr}` `{soon}`); `messages.test.ts` fails on a message that types two engine brands. Import it by path — the `@/lib/engines` barrel carries the server-only adapters.
- **Servers are ordered through the hosting port (ADR-081), never through a provider:** `lib/hosting/port.ts`; the first adapter is `lib/contabo/adapter.ts` (an OAuth password grant per operation, a fresh `x-request-id` per call, `period: 1`, products and regions allowlisted in `lib/contabo/products.ts`, on the shared `requestEngine`, which sends a `form` for token endpoints). The four credentials are Worker secrets named once in `lib/contabo/secrets.ts` and read by `contaboSettings()`; the platform page only checks them (`checkHostingProviderAction`, platform administrators, ADR-087). Built from Contabo's reference, not a live account (`W-31`).
- **The content-repost clips run (ADR-105) never puts the control plane in front of the media service.** The service's second kind, `clips` (`addons/media/uwu_media/kinds/clips.py`, its steps in `uwu_media/clips/`), reaches YouTube only through `UWU_EGRESS_PROXY` and keeps the finished clips in the run's folder on the customer's server. The dashboard asks the engine instead: the runs-and-clips workflow (`lib/templates/content-repost/n8n-files-workflow.json`) answers where a run is and hands out one clip, behind a token signed with the run key, which is HMAC-SHA256 of the connection's own webhook secret written into n8n's credential by `setUpClips` (`workflows/clips-actions.ts`). A clip is streamed through `/api/clips/{run}/{name}`, never held whole. The card shows a connection only when its engine holds the run workflow (`checkClipsReady`; the template stays `soon` for everyone else), and after "Set up" the dashboard is the run key's one writer: `install.sh` gives the engine `run.key` only while it holds none, or with `--new-keys`. A port of a prototype module is checked against the prototype itself, not only against its tests. **A section keeps its video's clock (ADR-109):** it is fetched with ffmpeg's `-copyts`, `clips/clock.py` reads the second of the video its file begins at and checks it against the asked end, and a section whose clock cannot be read drops its clip (`no-clock`); nothing places a word by estimate. A stream's start is read from its first packet, never from ffprobe's stream field, which repeats the file's start past five seconds. Each run keeps `clips.json`, every clip's numbers, on the server. **Since media 0.3.0 the service is two containers of one image (ADR-111, ADR-112):** the voice cleaner runs another's program (`deep-filter`, pinned by checksum), so it has no network, no key and one folder shared with the service, and what it hands back is bounded before it is read (a file of its own, no larger than the sound it answers, under a name a sound was left under, within five minutes of that sound being left). A clip's sound is mastered once, ahead of its render, on its own thread; the encode writes the clip's small copy (`clip-<n>-preview.mp4`), which a page plays in a dialog and the clips route answers in parts by holding it whole (a clip itself is never held); a run takes `quality` (`max` or `fast`). **A change to a run's speed is measured on the server by turns** (A, B, A, B: its own speed drifts by a fifth), and a change under `addons/media` runs `npm test` in `app` too (two suites read the service's sources).
- **Publishing leaves from the control plane (ADR-108), Facebook and Instagram first.** A destination is a `publishing_accounts` row (a Page, or the Instagram account that hangs from it, the Page's token sealed), a publication a `publications` row (once per clip per account), both the server's only (`0020`: no grant to the API roles at all). Meta's sign-in returns to `/auth/facebook/callback` with a state sealed in a cookie for that person in that organisation; a user token is never stored, only the chosen Page's. A clip goes from the engine's clip door straight into Meta's upload as a stream of a known length, never through a public URL: the door's own Content-Length, or the size the run reported for that file when the door gives none, which n8n 2.x never does (`BUG-30`); why a clip could not be opened goes to the server's log. Every Graph call goes through `lib/meta/graph.ts` (`appsecret_proof`, a write never retried, Meta's codes read as kinds); every platform's own lines go to the server's log, always through `platformLogLine` (`lib/publishing/platform-error.ts`: its words, the HTTP status and its code; a request that never reached it by its kind only, `BUG-32`), and a page reads our words. A Page Reel is up once its publishing phase is done (`complete` or `completed`): `publish_status` is what the finish call asked for, not what happened (`BUG-31`). **The app is "UwUMat9 Publishing"** (a use-case app with Facebook Login for Business; its id and configuration id are plain vars in `wrangler.production.jsonc`, its secret the Worker secret `META_APP_SECRET`), because Instagram's resumable upload needs Facebook Login for Business and the older "UwUMat9" app cannot add it (`PRD-26`). **The app must stay Live ("Published"):** in Development mode its posts carry the public globe and reach only people with a role on the app (`INF-21`); whether a post reaches people is checked with Facebook's public video player, no token needed (ISSUES §3). Built from Meta's pages; a Page Reel has gone up from the Worker and reached people. An Instagram file Meta refuses at the upload (`ProcessingFailedError`) is opened again and sent once more to the same container, and a container whose file is refused twice stays `processing` for its own status to decide (`W-70`, `BUG-32`).
- **A clip is published with each platform's own options, and the Worker's minute publishes what waits (ADR-117).** What a platform takes is one catalogue (`lib/publishing/options/catalogue.ts`: `built`, `soon` or `not-in-api`; a platform not built has no `built` field), checked as it is typed (`compose.ts`) and again on the server (`schema.ts`, `limits.ts`). The window (`workflows/publish/`) is three steps as YouTube's upload (redrawn by ADR-122, below): one account's options at a time with its own switch, the professional ones under "Advanced"; the words are per platform. A publication keeps `options`, `scheduled_for` and `ab_test_id` (`0023`). Meta holds a scheduled Facebook Reel; the control plane holds an Instagram one and the Worker's minute starts it through the queue, beside the health check (`runEach`, `splitQueued`, `/api/internal/publishing`). **A row a platform holds is asked about once at a time** (`claimCheck`, `updated_at` as its version): a new path that asks Meta about a publication goes through it. Shared parts born here: `Switch`, `Pills`, `Button` `paper` (a control on moving content), `useTabKeys`, `Segmented` `caps` and `mark`, `inOwnClock`; `isFailure` comes from `@/lib/action-result`, and a module server actions import never re-exports an imported binding (ISSUES §3). **The genie** (`Modal` `genie`, `lib/genie.ts`, `components/motion/genie.ts`) warps a picture of the window strip by strip with its exact homography computed on every frame, never by keyframes between two `matrix3d` (ISSUES §3); the picture is inert, `aria-hidden`, without ids, names or blur, and nothing folds under reduced motion. Each strip copies only what reaches its band (`planOf`, `bandCopy`: a whole copy in every strip had the browser work out the window's look fourteen times before the first frame), and the motion keeps its own clock (`genieClock`: a late frame is one step, a stall is a pause). **Motion is measured, never judged by eye from a tool's browser:** `npm run genie:measure [url]` opens a Chrome of its own on the build that ships and counts the frames; the Playwright MCP browser and the built-in pane draw about once a second (`visibilityState: hidden`), and a first opening is measured apart from the average (`ME-144`, `ME-145`).
- **A clip plays through the product's own controls, never a video's `controls` (ADR-134, `BUG-41`):** `ClipVideo` (`workflows/clip-video.tsx`, its rules in `clip-video-model.ts`) is the clip's player and the publish window's preview alike: play and pause in the middle, the sound in the top corner, and under the picture the page's own range input (a second a step, its place in words) and its clock, left to right in both languages, with nothing over the picture's lower part where the captions are burned in. Inside the browser's own controls Chrome keeps every key, so Escape never reached the window holding the clip; the UI gate's dialog walk now fails any Tab press the page does not hear.
- **The publish window stands the clip beside every step, and sends it one account at a time (ADR-122).** The clip is played in place with the shown account's words over it (`clip-preview.tsx`); that one video also shows a cover's moment and draws its frames, and its askers take turns (`inTurn`; `seekTo` answers true or false within 8 seconds, never waits on an event a video says once). Where it goes is one row of faces (`destinations.tsx`: an account is its platform's logo, grey until on, a Page and its Instagram account one overlapping pair, `groupedAccounts`) and one "Connect" that opens sideways. **A cover is the clip's, chosen once** (`cover-model.ts`: each platform is given what its API takes, a picture, a moment or nothing, and `coverSaying` says which and why; one platform may have its own), and it stays with the clip in the page's memory (`cover-shelf.ts`, `useClipCovers`; keeping it longer is `PRD-32`). **The window sends a request for each account** (`send-model.ts`: `perAccount`, its platform's options only; `pressGate`, since a guard on state written after an `await` guards nothing), and shows the share of accounts that have answered, never a clock (`send-progress.tsx`); the page carries that loop (`W-112`). One table says how a publication stands everywhere it is named (`publication-words.ts`: under a clip, in the window, on Processing). **Every write that changes a publication's status calls `publishLive(org, 'runs')`**, the Processing page lists publishing from the same rows (`recentPublications`, `runs/publishing-feed.ts`), and a clip's card reads its publications again whenever the dashboard does (`useRunPublishing`). In the UI gate the window's faces are `PUBLISH_FACES`; a new face of it gets a line there.
- **A platform is a channel (ADR-118): Facebook, Instagram, YouTube and TikTok today.** `lib/publishing/channels/` holds one per platform, registered in `CHANNELS` over every platform `publishing_accounts` keeps; `publisher.ts` keeps what they share and never branches on a platform, and a new platform is a channel, its schema and limits, its sign-in, its panel and its line in the review (`LINES`, `panels`), never an `if`. **Each platform reads its own app**: no caller hands the publisher a secret, and a missing app stops only its own platform. A short-lived sign-in (Google, TikTok) renews itself inside `reachAccount` five minutes before it ends, written only over the refresh token it came from (`refresh_ciphertext`, `0024`); a sign-in opens with a state sealed in a cookie scoped to its callback path, Google's with PKCE, and is refused without its upload scope. **YouTube** waits with the control plane like Instagram and TikTok, uploaded at its time with the visibility chosen, because neither scope the sign-in asks for may call `videos.delete` (ADR-129, `CL-138`); **TikTok** is Direct Post, its panel built to its content sharing guidelines (the creator's settings read when the window opens and again before the post, a visibility with no default, interactions off until turned on, the disclosure holding the press while it says nothing, TikTok's own pages linked before the post), and a TikTok post id is kept as text only (ISSUES §3); a TikTok post can instead go as a draft to the creator's inbox with the file alone (`video.upload`, ADR-126): its words, cover and visibility are chosen in TikTok and the window says so (`finishedInApp`), and a draft is written up as `draft` once it is there, then not followed (`W-122`). A scope a sign-in asks for is added to the platform's app on its portal before the deploy that asks for it, or every connect fails at the platform's own dialog (`INF-29`). TikTok's web sign-in sends no PKCE: its token page asks a `code_verifier` of mobile and desktop apps only (read 2026-11-18), whatever the archived OAuth notes below say. Every YouTube and TikTok call is built from their pages and unmeasured live (`W-96`, `INF-23`).
- **Snapchat, X and Pinterest are channels too, and a sign-in is one provider per platform (ADR-119…ADR-121).** `lib/publishing/sign-in/` holds a provider per OAuth platform (its settings, PKCE or not, its dialog, its finish, its revoke or `null`), registered over `SignInPlatform`; renewal (`RENEWERS`) and the Publishing page's tables (`platform-kinds.ts`) are records over the same type, so a new platform does not compile until each has its entry, and the page action hands every platform's options on as a group. **Snapchat** (allowlisted by Snap): the clip encrypted with AES-256-CBC a 16 MiB part at a time, each part's IV the last cipher block of the one before and its padding dropped, so the parts join into the whole file encrypted at once; an address under a profile only through `profileUrl`. **X**: a post is made only once X has processed its video, and the row leaves `processing` before X is asked for it, so nothing is posted twice; words are weighed as X weighs them (`xWeight`); every post spends the installation's credits ($0.015, $0.20 with a link, `W-105`). **Pinterest**: a video Pin carries its cover in the same request and a publication keeps no image, so a Pin is made in one send (the clip streamed into Pinterest's S3 bucket with `clipForm`, a bounded wait for processing) and a Pin for later is refused; each account's board is read as the window opens (`useAccountReads`). **A platform no workflow page themes is drawn from its owner's mark** (`lib/platforms/marks.ts`: the path its owner serves or Simple Icons', the colour measured from the owner's page, ADR-135), **and one with neither wears its initial** (`brandOf`, `PlatformLogo`, `W-38`); a file or a mark is fetched only at the owner's word, and `marks.test.ts` fails a listed platform drawn no way or two. **A service is reached through its owner's documented API or not at all** (ADR-135): no scraper, headless browser or private endpoint, for any platform; Medium, Quora and Kwai, which have no official way to post, are listed nowhere a customer looks. A cover is 390 KB at most, so five fit a server action's 2 MB. Every Snapchat, X and Pinterest call is built from their pages and unmeasured live (`W-99`, `W-103`, `W-106`; the owner's steps `INF-24`…`INF-26`). In the UI gate a dialog's line may also say `inside` (controls pressed once it is open, before it is measured): the publish window's platform panels are opened that way, each turned on. A control there marked `hold` is held down with Space until it leaves the page (`pressControl`), the way the window's send is; a control the gate presses is looked up in `scripts/ui-check.mjs` before it is replaced (`ME-151`).
- **A workflow has a page made for it, and one workflow in n8n (ADR-114, ADR-115).** Its page lives at `/workflows/<its name>`, and the address is written once in `lib/templates/pages.ts` (`pages.test.ts` holds it to the tree); Long to Shorts is `/workflows/long-to-shorts` and `/workflows/clips` redirects there. The Workflows list draws its rows from `workflows/workflow-list.ts`. **A step of the setup window offers only what works** (`long-to-shorts/setup-model.ts` holds the steps and the draft): where a video comes from (`content-repost/sources.ts`), how the clips are made (`content-repost/options.ts`, a choice is `built` only when the media service's own source reads its member), where they are meant to go (`lib/publishing/platforms.ts`); each is a registry held to the tree by a test, and a "Soon" badge asks it by id (`SoonBadge.tsx`), never a page. **A run keeps what it was asked** (`workflow_runs.request`, `content-repost/request.ts`): the video's id, its public title and channel, the choices and the accounts its clips are meant for; never the link as it was pasted, and never the person's word that the video is theirs, which `startClips` asks again for every start. **A page never talks to the video's platform:** the title is read on the server (`video-facts.ts`) and the picture through the control plane by the run (`/api/clips/[run]/picture`, `video-picture.ts`), handed on only when it is a small JPEG by its first bytes. **The tour is one component** (`components/tour/`): a page hands in steps that find their part of the page; the dimming and the light are two elements keyed apart, and they glide only after the first placing has been painted. **One n8n workflow per template** (the owner's order of 2026-11-16, ISSUES §3, `PRD-30`, `ME-116`): a change to a template goes into its existing workflow, and anything he will see inside n8n is named to him in the same reply. **A CHECK on a JSON column wraps each member's test in `coalesce(..., false)`:** a comparison with a missing member is NULL, and a CHECK passes on NULL (`CL-113`). In the UI gate a dialog's line may say `tab` (a tab to open first) and `type` (words to type before the trigger); under an open dialog `target-size` is judged inside the dialog only (`W-81`). Its `contrast` group stops a line of the page at the top of the phone's dock (a layer fixed to the window's bottom across most of its width), since the margin under the dock holds only its shadow; a finding names the colour measured behind the words, and that colour is read before a token is changed.
- **A workflow page wears the platforms its clips go to (ADR-116).** `lib/platforms/brand.ts` is the one registry (six platforms, each with its official logo and colours measured from its own files: a four-stop grade, an ink at 4.5:1, a glyph colour, a tone, the logo's ground), and `PlatformTheme` wears one at a time, its colours registered in `globals.css` (`--platform-1…4`, `--platform-ink`, `--platform-on`, `--platform-ground`) so the grade glides; the header's tile pauses it. **The pictures are Blender renders from `app/scripts/lts-art/render.py`, one per platform, and no logo is ever rendered in them:** a plate square to the camera, its place written by the render to `lts-art.json`, the official file laid on it by `art.tsx` (the place mirrors in Arabic, the logo never does). The owner's Blender is driven over the BlenderMCP add-on's socket with `bridge.mjs`, a piece per call, in scenes of their own, cleaned up after (ISSUES §3); a change to a piece's camera, plate or size re-renders all its platforms and the JSON, and `brand.test.ts` holds `render.py`'s colours to `brand.ts`. A workflow page's parts: `.surface-paper`, `Button` `ink`/`xl`/`tile`, `Segmented look="page"`, `WorkflowHeader`; its picture and three-column bands from 1400 px. In Tailwind 3 a `scale-*` lives in `transform`, so a swap transitions `transform` (`ME-125`).

### ⚡ CURRENT hosting — Cloudflare Workers (ADR-054, 2026-10-16; checked 2026-10-22)
- `app/` (public site **and** dashboard, one Worker named `uwumat9-app`) runs on **Cloudflare Workers** through `@opennextjs/cloudflare` (`app/open-next.config.ts`, `app/wrangler.production.jsonc`). **Its entry is `app/worker/index.ts`** (ADR-091): it answers the live socket (`/api/live/socket`), refuses `/api/internal/*` from outside, runs the minute's health check (a Cron Trigger and the Queue `uwumat9-engine-health`, which must exist on the account before a deploy, `INF-12`), exports the rooms' Durable Object (`Room`) and hands everything else to `.open-next/worker.js`; what it imports from `src/` is framework-free, and `npm run typecheck` checks it too (`typecheck:worker`, generated types not committed). **Publish after every write that changes a status** (`publishLive`, ISSUES §3). Routes: `uwumat9.com/*`, `www.uwumat9.com/*`, `dashboard.uwumat9.com/*` on zone `uwumat9.com`. Plain vars in `wrangler.production.jsonc`: `APP_URL=https://uwumat9.com`, `APP_DOMAIN`, `DASHBOARD_URL=https://dashboard.uwumat9.com`, `COOKIE_DOMAIN=.uwumat9.com`. Secrets are Worker secrets — write-only once set, so keep an offline copy. Local dev secrets live in `app/.dev.vars`.
- **The account (ADR-095, 2026-11-04):** production lives on "Support@uwumat9.com's Account" (`453f163f870a488f15968e131648c1c2`, `account_id` in `wrangler.production.jsonc`), compact: one Worker, one Queue, and a Cloudflare Tunnel per engine server (a Tunnel serves only DNS records on its own account). Five Worker secrets: the two Supabase URLs/keys, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY`, `PLATFORM_ADMIN_USER_IDS` (plus `CONTABO_*` ×4 once they exist); `GOOGLE_API_KEY` and `R2_*` are not read by any code. The personal account (`3a2f73a9…`) still holds the old Worker (its cron emptied on 2026-11-05, so the minute's check runs only on production), its Queue and Durable Object namespace and the Tunnel `customer-zero`, to be deleted only after the owner's yes, and the R2 bucket `reels-clips`, which stays (`INF-13`, `INF-14`). **Never deploy by hand:** OpenNext bakes the local `.env*` files into the bundle (`SEC-48`).
- **Every response leaves through our copy of OpenNext's wrapper (ADR-106):** `lib/net/stream-wrapper.ts`, set by `withBackpressure` in `app/open-next.config.ts`. OpenNext's own never waits for the browser, so a large streamed body (a clip) was pulled whole into an isolate of 128 MB; ours holds about 1 MiB and makes the route wait. `next start` never shows this: Node waits by itself. A route that streams a large body is measured on workerd with a slow client (`curl --limit-rate`) before it ships, and an OpenNext upgrade is diffed against the wrapper (its test holds a digest of the original, `W-65`).
- **Both Wrangler files keep the Worker's logs and carry the error tracker's flag (ADR-130):** `observability` with `invocation_logs` and `redact_query_string` (seven days at Cloudflare), no Logpush and no export (ADR-133: the owner declined Logpush, which binds the card to usage; inserting into ClickHouse would have kept the service awake for about $650 a month, `ME-180`), the code reading the logs through the Cloudflare connector's `workers/observability/telemetry/query` once the owner's personal user is a member of the production account with «Observability Write», and `enable_nodejs_http_modules` for the SDK's `https.request`, so the compatibility date stays 2025-03-25. On the owner's PC the Worker runs under workerd with the launch config `app-worker-local` (port 8790: 8787 may be taken by another local server).
- **The Worker runs in the sandbox for checks** (never for deploys): `cd app && npm run cf:build` with the font-mock env, then `npx wrangler dev --local --config wrangler.production.jsonc --port 8787 --var DASHBOARD_URL: --var APP_URL: --var COOKIE_DOMAIN: --var UWU_DESIGN_PREVIEW:1` — the OpenNext bundle under workerd. Use it when a change leans on the adapter (middleware headers, caching).
- **Deploy = the `Deploy` workflow on `main`** (`.github/workflows/deploy.yml`, ADR-059): `workflow_dispatch` with a typed `confirm=deploy`, runs every gate on that commit (since ADR-128 it is the one place they run by themselves: the secret scans, the memory gate, Semgrep, the tests, the build, and the UI checks when a page can have changed), `cf:build` + `cf:deploy` on a GitHub runner, then smokes both hosts. CI runs only when asked (`gh workflow run ci.yml --ref <branch>`). Needs four repository secrets (OWNER_TASKS د-٦). The account it lands on is `account_id` in `wrangler.production.jsonc`, which wrangler 4.151.1 prefers to `CLOUDFLARE_ACCOUNT_ID` (read in its code, not measured by a run); the token set on 2026-10-22 predates ADR-095, which wants one scoped to that account and its zone (OWNER_TASKS د-٢٩, `INF-14`). The laptop path (`npm run cf:deploy`) stops off a GitHub runner since ADR-101; it would ship the working tree, committed or not, and bakes the local `.env*` files into the bundle (`SEC-48`), so since ADR-095 it is never used (above). **Never deploy from the cloud sandbox:** Google Fonts is unreachable there and `next build` only passes with `NEXT_FONT_GOOGLE_MOCKED_RESPONSES`, so its bundle carries fake font files.
- **Two environments (ADR-101, 2026-11-12).** Production is the Worker above. The development environment is a second Worker, `uwumat9-app-dev`, on one workers.dev host (`https://uwumat9-app-dev.frosty-tree-6e8c.workers.dev`), with its own queue, rooms, rate-limit counters and secrets, and no database (ADR-102: what needs data is tried on the machine, and a migration is proven on the SQL harness and applied before the deploy that reads it): any commit is tried there before a merge with `cd app && npm run cf:deploy:dev`, from a checkout with no `.env` files. **`app/wrangler.jsonc` is the development Worker, the file every command in `app/` reads by default; production's is `app/wrangler.production.jsonc`, and a command that means production names it, reads included** (`secret list`, `deployments list`, `tail`). `app/scripts/environments.mjs` is what the development file may not share with production (`npm run deploy:test`). No source file names a production address outside `lib/seo/crawlers.ts` (`src/test/production-addresses.test.ts`); a site button asks the deployment where sign-up is (`useSiteLinks`); every host that is not the site's own is kept out of search engines. Both files have wrangler run `scripts/wrangler-gate.mjs` before any build (`build.command`): a deploy typed by hand stops, production publishes from a GitHub runner only, development from `cf:deploy:dev` only, and a local `wrangler dev` goes through.
- Host split (`app/src/middleware.ts`, paths in `lib/site-paths.ts`): the apex serves the public site (`app/(site)/`) and `/auth/callback`; `/login`, `/signup`, `/forgot` and every dashboard path redirect to `dashboard.`; the dashboard sends marketing paths back to the apex. Platform OAuth callbacks (`/auth/<platform>/callback`) are exempt on every host.
- Runtime facts that differ from the VPS: **every page is rendered per request** — OpenNext runs on its default "dummy" incremental cache (`open-next.config.ts`), so a page `next build` lists as `○` is rendered on each visit too (ISSUES §3); in-memory state is per isolate, never global — limits that must hold across isolates go through the rate-limit binding; `lib/net/safe-url.ts` resolves hosts through DNS-over-HTTPS (`1.1.1.1`) instead of `node:dns`, and judges every address — literal or DNS answer — by its value: an IPv6 literal is parsed into eight groups (`ipv6Groups`) so IPv4 mapped/embedded in any spelling is caught (`SEC-44`).
- Gone with the Hostinger VPS: `n8n`, `media-worker`, Traefik, `rf-browser`, `bgutil-provider`. Supabase (DB, Auth, vault) is unchanged. R2 is no longer read by any code (ADR-095), and its bucket `reels-clips`, empty on 2026-11-05, stays on the personal account by the owner's decision.

### docs/deployment.md + docs/DEPLOY_DASHBOARD_STEPS.md + docs/GO_LIVE.md — deploy & hosting — ⛔ SUPERSEDED by Cloudflare Workers above (VPS era, kept as history)
> **History.** The VPS these bullets describe stopped around 2026-10-16 and the app moved to
> Cloudflare Workers (above). Even before that, Caddy was gone (ADR-025, 2026-07-15) — the root
> `Caddyfile` is deleted and `docker compose up -d --build web caddy` fails; the VPS proxy was
> **Traefik**, shared with n8n. Kept because the next customer server will face the same gotchas.

- Two separate deployables: the **marketing site** `uwumat9-site/` (static HTML/CSS/JS) → **Cloudflare Pages** at `uwumat9.com`; the **dashboard** `app/` (live Next.js server) → **VPS behind the existing Traefik** at `dashboard.uwumat9.com` (same box as n8n, `srv1818288.hstgr.cloud`, IPv4 `76.13.3.213`). The dashboard CANNOT run on Cloudflare Pages (needs Server Actions, Supabase sessions, server secrets, API routes); built with `output:'standalone'`. Alt host = Vercel (Root Directory = `app`).
- Deploy: `.env` at repo root on the server (from `.env.example`): `APP_DOMAIN`, `APP_URL`, `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY` (32-byte base64), `R2_*`. `NEXT_PUBLIC_*` must exist at BUILD time (baked into the bundle; compose passes them as build args). The `web` service joins Traefik's external network `n8n_default` and declares router labels (`rule=Host(...)`, `entrypoints=web,websecure`, `tls.certresolver=mytlschallenge`, `loadbalancer.server.port=3000`) — it only `expose`s 3000 and publishes no host port. Build/run: `docker compose up -d --build web`; watch `docker logs -f <traefik>` for TLS issuance. Update: `git pull && docker compose up -d --build web`. One-command deploy from Windows: `powershell -File scripts/deploy.ps1` (~63s).
- The **dev** surface is a separate compose project: `docker compose --env-file .env.dev -f docker-compose.dev.yml up -d --build`. The `--env-file` flag is load-bearing — compose resolves `${...}` from the project env file, which defaults to the **production** `.env`. It is gated by Traefik basic auth that compose refuses to start without.
- Gotchas: the `dashboard` DNS A record must point at the VPS IP with **Proxy = DNS only (grey cloud)** so Traefik can complete the ACME **HTTP-01** challenge — behind an orange cloud Cloudflare answers the challenge instead of us, it fails, and repeated failures **burn the Let's Encrypt rate limit for a week**. In Supabase → Auth → URL Configuration set Site URL `https://dashboard.uwumat9.com` and add Redirect URL `https://dashboard.uwumat9.com/auth/callback` — else login fails after deploy. Health check `/api/health` = 200. Release runbook: local `typecheck`+`build` green → apply new migrations → push/deploy → smoke `/`, `/login`, login, `/overview`, `/api/health`.
- Hosting split rationale (owner Q): Supabase owns DB (real Postgres + RLS + 7 migrations) + Auth (sessions/OAuth/reset) + encrypted secrets vault; Cloudflare owns R2 clip storage (10GB free + free egress), the static site (Pages), and DNS/CDN. Not moving DB+Auth to Cloudflare D1 (SQLite — would lose RLS + require rewriting everything, and CF has no ready-made auth); revisit only as a separate epic if ever needed.
