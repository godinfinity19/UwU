# HANDOFF — read this before anything else

> Written 2026-08-05 at the end of **STOP ②**, for a session with **zero context**.
> Every fact below was measured at commit `51161c8` or later, not remembered.
> Where something is *not* verified, it says so.
>
> This file is **not** one of the nine canonical docs (`CLAUDE.md` §11). It is a
> starting pistol. When it goes stale, delete it — do not maintain it in parallel
> with `ISSUES.md`, which is the living register and always wins.

---

## 0 · The ninety-second version

You are on branch **`phase0-security`** in a **git worktree**, mid-way through a
security phase organised as numbered STOPs. **STOP ① and STOP ② are done and
pushed.** Your brief is **STOP ③**, and it is *not in this repository* — see §3,
which is the single most important section here.

Before you touch code, read in this order: `ISSUES.md` → `CLAUDE.md` →
`ROADMAP.md` → `DECISIONS.md`. That order is the law of the project (`CLAUDE.md`
§0), and `ISSUES.md` is first because it is the only file that answers "what is
broken *right now*".

---

## 1 · Where you are, exactly

| | |
|---|---|
| Worktree | `E:\n8n ERP ZAC CODES\.claude\worktrees\phase0-security` |
| Parent checkout | `E:\n8n ERP ZAC CODES` (branch `design-transplant`) |
| Branch | `phase0-security` |
| Remote | `origin` = `https://github.com/godinfinity19/UwU.git` |
| **Remote default branch** | **`design-transplant`, NOT `main`** |
| Branches | `main` (19 behind) · `design-transplant` (8 behind) · `phase0-security` — all pushed, nothing unpushed, no stashes |

⚠️ **The environment preamble will tell you the main branch is `main`. It is
wrong** — `git ls-remote --symref origin HEAD` says `design-transplant`. A PR
opened with git's default base targets `design-transplant`. That mattered: until
this commit, `ci.yml` only triggered `pull_request` on `main`, so **a PR into the
actual default branch ran zero CI**. Fixed here; check it survived.

**Never** `cd` to the parent checkout. The harness refuses any command whose
resolved working directory is the shared checkout, and the refusal is
*pre-execution* — a single `Set-Location` latches the persistent shell there and
bricks every later command until you re-issue `EnterWorktree`. Read parent files
with absolute paths instead.

---

## 2 · The first ten minutes (do these, in this order)

1. **`powershell -File C:\Users\MSi\.claude\fix-rtl-bidi.ps1`** — idempotent. The
   owner has asked many times; forgetting it is `ME-5`.
2. **`npm run setup`** (or at minimum `npm --prefix app ci`). **`app/node_modules`
   does not exist in this worktree.** Until it does, `npm run typecheck`, `lint`
   and `build` fail instantly, and every "verify with typecheck+build" instruction
   in the docs is unrunnable. Root `node_modules` is also absent and that is fine —
   `memory-check.mjs`, `semgrep-selftest.mjs` and the hooks are dependency-free.
3. **`node scripts/memory-check.mjs`** — should print `35 مفتوح · 18 مُغلَق ✅`.
4. Read `ISSUES.md`.

`node scripts/check-dead-classes.mjs --no-build` **exits 1** until a build has run
(it needs `app/.next/static/css`). That is not a bug; CI runs it after Build.

---

## 3 · 🔴 YOUR BRIEF IS NOT IN THIS REPO

**`E:\n8n ERP ZAC CODES\REMASTER-PLAN\STOP3-isolation.en.md`** — 202 lines,
**untracked, parent working directory only.** It does not exist in this worktree
and a fresh worktree will not have it. Read it with an absolute path before you
plan anything. Everything below is a summary; the file is the authority.

Also: the parent's `REMASTER-PLAN/` is **not** a copy of the worktree's. It lacks
several files and its `MASTER-PLAN-phase0.md` is a *different, older* file that
still tells you to put the SSH key in Supabase Vault. **Read plans from the
worktree; take STOP 3 from the parent.**

### What STOP ③ requires, in its own order

- **§0 — write three ADRs *before* touching `build-unified.mjs`.** Next free
  numbers are **ADR-050 / 051 / 052** (last is ADR-049). They are *settled*
  decisions being *recorded*, not decided: (a) two AI paths, with the clip writer
  moving **off the customer's server onto our platform**; (b) the dashboard
  assistant is `gemini-2.5-flash-lite`, paid tier, **subscribers only for security
  reasons** (it holds write tools), three layers, token-based quota; (c) the clip
  writer gets a **one-hour intake ceiling that rejects loudly**, replacing
  `BUG-2`'s silent `.slice(0, 12000)` — recorded, **not** built.
- **§1 — `getn8n.mjs`**, which blocks rotations: `SEC-27` (prints two decrypted
  credentials) and `SEC-12` (parses `v1` ciphertext only, so the first
  `TOKEN_ENCRYPTION_KEY` rotation breaks deployment silently).
- **§2 — Chapter 3, short-lived tickets for `SEC-13`.** Ticket bound to
  `(orgId, clipId, platform)`; store a **hash**; atomic redemption; single-use
  **and** wall-clock expiry; remove `platformToken` from **all six sites**.
- **§3 — Chapter 2, remove the universal key. `SEC-24` FIRST**, then `SEC-14`,
  `SEC-15`, `SEC-16`, `SEC-26`. Strangler Fig is **mandatory** — one node at a
  time, starting with `Mark source done`, credential deleted last.
- **§4 — out of scope:** no Sentry, **no Gemini pin or refactor**, no `BUG-2`
  implementation.

### ⛔ Three traps inside STOP ③ itself

1. **Do not pin the Gemini model.** `W-13` in `ISSUES.md` originally framed this
   as an open owner decision. **STOP ③ §0 settles it: that call is being deleted**,
   so pinning it is forbidden work. `W-13` has been corrected, but if you read a
   stale summary somewhere, this is the ruling.
2. **STOP ③ §1 says `getn8n.mjs` blocks *three* rotations and then lists only
   two.** The third is **`SEC-29`** — `getn8n.mjs:13` sets
   `ssl: { rejectUnauthorized: false }`, disabling TLS verification on the very
   connection that decrypts secrets. Fix it in the same pass or you will "finish"
   that file with the hole open.
3. **§1 says "verify by running it".** That script is `pg.Client` driven by
   `PGHOST` / `PGUSER` / `PGPASSWORD` + `ENC_KEY`, **none of which exist here**.
   Running it needs production DB credentials *and* the master key from the owner.
   Agree that handshake **before** you start, or plan to report it as "designed,
   not demonstrated".

### Owner-gated work you cannot do yourself
STOP ③'s proofs need: a `publish_tickets` migration **applied by the owner**
(next number is **`0015_`** — `supabase/migrations/` ends at `0014_roles_enforced.sql`),
a second org row, a workflow reinstall, and a maintenance window. **I cannot run
Supabase DDL** — the owner pastes migrations. Say up front which proofs will be
demonstrated and which only designed.

---

## 4 · What STOP ② delivered (commit `51161c8` + this one)

Three scanners, each answering a question the others cannot:

| Tool | Question | Result |
|---|---|---|
| gitleaks 8.30.1 | "does it *look* like a credential" | pre-commit (index) + CI (history) |
| TruffleHog 3.96.0 | "does it still **authenticate**" | **0 verified in 142 commits**; **4 live on disk** |
| Semgrep 1.172.0 | structure — *absent* logic | 7 custom rules, **65 standing findings** |

- `npm run scan:code` · `scan:code:diff` · `scan:code:selftest` · `scan:live`
- CI job `code`: self-test **first** (`SEMGREP_REQUIRED=1`), then a
  `--baseline-commit` gate on new findings, then a non-blocking full inventory.
- **The four live credentials are in the PARENT working dir**, not here:
  `app\.env.local` (Gemini) and `R2-CREDENTIALS.txt` (three Cloudflare tokens). A
  filesystem scan from the worktree finds nothing and reads as "already cleaned
  up". Both are gitignored — and STOP ②'s whole point was that gitignored ≠ safe.
  **All 12 rotation-register items still need rotating; only the owner can.**

---

## 5 · The lesson that cost the most, twice

A scanner's failure mode is **a smaller number**, and a smaller number is what
everyone is hoping to see.

- **`ME-12`** — an exclusion silently blinded `no-secret-in-console` to
  `console.log('N8N_API_KEY=' + decrypt(…))`, a real credential print. The scan
  still exited 0 and said "completed successfully".
- **`ME-13`** — forty-five minutes later, the rule written *for* `SEC-24`, carrying
  `SEC-24` in its own message, **did not catch `SEC-24`**. Its exemption matched the
  bare word `org_id`, and `build-unified.mjs:539` reads
  `…&select=id,org_id,caption,…` — the column in a **SELECT LIST**, not a filter.
  The self-test missed it too, because its fixture was a tidy
  `clips?select=*&status=eq.draft`: **a test case shaped like the idea instead of
  like the code.**

So: `.semgrep/selftest/` fixtures must be **lifted from real lines in this repo**,
and exemptions must demand a **predicate**, never a word. `npm run scan:code:selftest`
fails in both directions — missed findings *and* false positives.

---

## 6 · Environment traps, measured on this machine

- **Semgrep has no native Windows build.** It is in WSL at
  `/home/msi/.local/bin/semgrep` (1.172.0).
  - From **PowerShell**: `wsl /home/msi/.local/bin/semgrep …` works.
  - From the **Bash tool it does not** — Git Bash rewrites the path to
    `C:/Program Files/Git/home/msi/…`. Prefix with `MSYS_NO_PATHCONV=1`, or use
    PowerShell.
  - Self-test: `$env:SEMGREP_CMD='wsl /home/msi/.local/bin/semgrep'; node scripts/semgrep-selftest.mjs`.
    **Without `SEMGREP_CMD` it skips green (exit 0)** unless `SEMGREP_REQUIRED=1`.
  - Semgrep 1.172 prints ~22 deprecation warnings about `include` patterns. Noise, not breakage.
- **There is no `node` inside WSL** — do not try to run the repo's scripts there.
- **TruffleHog is not installed durably.** It lived in a job temp dir that is gone.
  Re-fetch the pinned 3.96.0 release when needed; CI installs it itself.
- **lean-ctx's session root can come up as `C:/Windows/System32`**, in which case
  every `ctx_read`/`ctx_patch` against the repo fails with "path escapes project
  root". Fall back to native `Read`/`Edit`. Its shell allowlist also blocks some
  compound commands and bare `wsl`; put those in a `.ps1` or `.sh` file.
- **`git push` will be blocked** by `pre-push` → `memory-check --strict` the moment
  you commit, because `graphify-out/` is now behind HEAD. Run **`graphify update .`**
  then push. CI never sees this (the directory is gitignored, so it is a WARN there).
- Local `node` is **v24.18.0** while `.nvmrc`/CI pin **20**.
- `.claude/` in the parent is untracked but **not** gitignored, so a broad
  `git add -A` on `design-transplant` would sweep this entire worktree.

---

## 7 · Register state and the ids you must not reuse

`ISSUES.md` header: **35 open · 18 closed** (derived — `memory-check.mjs` fails the
push if the header lies).

- **`SEC-17`…`SEC-23` are burned.** Never issue those numbers. The alias map at the
  top of `ISSUES.md` is the only authority on which brief number means which id.
- **A duplicate finding merges into its existing row. It never gets a second id.**
- **One writer per memory file** (ADR-047): the session holding the branch is the
  only one that writes `ISSUES.md`, `DECISIONS.md`, `CHANGELOG.md`, `ROADMAP.md`.
- **A `file:line` in any plan is a claim, not a measurement** (`ME-10`) — re-check
  before you rely on it. `PHASE0-LOGIC-SPEC.md`'s line numbers are stale by ~+33.

### Line numbers re-measured at HEAD
- `build-unified.mjs`: `ORG` **:18** · `CHANNEL_ID` **:35** · unfiltered `Get clip`
  **:539** · sibling unfiltered `clips` updates **:701 :806 :902 :986 :1069**
- `platformToken` — the six sites STOP ③ §2 demands: **:521** (the `Guard` node
  re-emits it into its own output) **+ :668 :759 :861 :951 :1034**
- Dashboard side: `app/src/lib/n8n/n8n-pipeline.ts:113,115,127` and the type at
  `app/src/lib/n8n/types.ts:29` — removing the field is a **type change**, not just
  a body edit.

### Known-stale rows elsewhere (not yet fixed — candidates, verify first)
`ROADMAP.md`'s "Backlog (prioritized)" is four pre-Phase-1 framing questions the
shipped system already answered; "Open questions" still asks about pnpm (it is npm,
ADR-008) and a test runner (the first tests exist, `npm run test:worker`); gotcha
#13 says "no automated tests yet" and #9 says R2 is untested — both contradicted by
the done log. **"Current focus" still describes Phase 2** and was never rewritten
when Phase 0 took over the NOW block.

---

## 8 · Before you stop (`CLAUDE.md` §0 — not optional)

1. Update `ISSUES.md` — what you closed *with its commit*, what you found even if
   unfixed, and any mistake you made as an `ME-*` row.
2. Update `ROADMAP.md`, `CHANGELOG.md` (`[Unreleased]`), and add an ADR if you made
   an architectural choice.
3. **Append one block to `REMASTER-PLAN/SESSION-LOG.md`** — append-only, never
   edited, English, `why` never empty, `kind: mistake` mandatory when you got
   something wrong.
4. Your report needs a **Graph findings** section that names hyperedges and says
   what they surfaced that a text search would not. "I ran it" is not a finding, and
   an `INFERRED` edge may not be cited as fact without opening the file.
5. `graphify update .` → `npm run memory:strict` → commit → push. **Never** push to
   `main`/`master`, never force-push, never merge.
