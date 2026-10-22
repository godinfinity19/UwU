# Phase 0 — Completion Plan
## From the first missing detail to the last. Work through it in order.

> **Status, 2026-10-22 (added at merge time):** `phase0-security` was merged into `main` on
> the owner's order **before STEP 9**, because no `n8n` host exists to run the proof
> (`ISSUES.md` `INF-9`) and `main` had no secret gate meanwhile (`SEC-33`). STEPs 1–2 are done
> (ADR-050…053; `SEC-27` → `CL-19`, `SEC-12` → `CL-20`); STEPs 3–9 are not. Read "do not merge
> until STEP 9" below as history — the STEP 9 proof is still Phase 0's definition of done.
> Work now happens on `main`; there is no `phase0-security` worktree to keep in sync.

> **Branch:** `phase0-security`. **Do not merge until STEP 9.**
> `main` is 19 commits behind and `phase0-security` already contains
> `design-transplant` in full — one reviewed merge at the end brings everything.
> *(Owner delegated this decision; it is settled, do not re-open it.)*
>
> **Respond in English.** Append to `SESSION-LOG.md` at every checkpoint.
> **When you need the owner, write the line exactly as: `ZAC — ACTION REQUIRED: …`**
> so it is impossible to miss in a wall of output.

---

## How every step in this document is written

Each step carries five things. If any is missing from a step, that is a defect in this
document — say so and stop.

| | |
|---|---|
| **WHY** | the decision this step serves |
| **AGREED** | the binding decisions that constrain it |
| **NEED** | the outcome, in the owner's terms |
| **ROUTE** | how we decided to get there, and why this route |
| **NOT** | what this step must **not** touch — and which decision says so |

The **NOT** field exists because of a real failure: an instruction to pin a model inside
`build-unified.mjs` was issued while a settled decision said that call is being removed
from that file entirely. The instruction was architecturally wrong before it was
technically wrong, and nothing written down could have caught it. That is what **NOT**
is for.

---

## Phase 0 boundary — settled, so scope cannot drift

**IN:** every tenant-isolation defect · every silent failure · every rotation blocker ·
observability · the scanner backlog triage.

**OUT, deliberately:** `SEC-5` `SEC-6` `SEC-7` `SEC-9`, all `W-*`, all `PRD-*`.
They are real and registered; none of them blocks a second paying customer.
**Record this as an ADR** so the exclusion is a decision and not an oversight.

**Phase 0 is complete when:** two organisations can run the full pipeline concurrently
and neither can read, overwrite, or publish on behalf of the other — **proved by
execution, not by reading** — and every failure on that path is named and visible.

---

# STEP 1 · Record the settled architecture — before any code

**WHY** — Fifteen decisions were settled with the owner and written into planning
documents and an external journal. **Zero reached `DECISIONS.md`.** A decision that
lives only in a plan is advisory: the executor has no reason to treat it as binding, and
it dies when the plan is superseded.

**AGREED** — Constitution: *a settled decision goes to `DECISIONS.md`*.

**NEED** — Nothing built in STEPs 2–8 may contradict a settled decision, and a future
session reading only the canonical register must find them.

**ROUTE** — Write them as ADRs now, first, while `build-unified.mjs` is still untouched.
You are **recording** these, not deciding them.

**NOT** — Do not re-litigate any of them. If one appears wrong, say so and stop; do not
quietly adjust it.

### The ADRs to write

**1 · Two AI paths, both ours, separated at the seam.**
Today one Gemini call in `build-unified.mjs` does moment-selection *and* caption in a
single request, on the customer's workflow, with our key. That conflates two products.

| | clip writer | dashboard assistant |
|---|---|---|
| input | transcript text | a user sentence |
| runs on | **our platform** | our platform |
| reachable by | every customer | **subscribers only** |
| shape | one call per video | many per conversation |

The customer's server stops calling any model: it ends the "whose key" question, and it
is the difference between selling a service and handing over a workflow that runs
without us. **Consequence: the Gemini node is scheduled for deletion — do not harden,
refactor, or pin it.** Note `W-13` (`gemini-flash-latest` → `gemini-3.6-flash`) and that
pinning is deferred until the call moves.

**2 · The assistant is a gated capability, not a chat window.**
`gemini-2.5-flash-lite`, paid. **Subscribers only — the reason is security, not price:**
it holds write tools, and a free trial account with an executing agent is an open door
for anyone with a throwaway email. Three layers: buttons (no model call, covers most
intents) → small model for routing → large model only for open questions; the cost
driver was call count, never model size. Free users see *"available with a
subscription"*, never a dead control — follow the existing `<Capable>` / `NotBuilt`
pattern on `/assistant`. Quota is counted in **tokens, not messages**, and exists for
runaway loops and abuse, not cost; **buttons keep working at 100%**, so the customer
loses free-form chat, not function.

**3 · The clip writer takes a time budget, not a character budget.** (`BUG-2`)

**4 · The Phase 0 boundary above**, including the deliberate exclusions.

**VERIFY** — `DECISIONS.md` contains all four; `ROADMAP.md` reflects the boundary.
**CHECKPOINT → continue.**

---

# STEP 2 · `getn8n.mjs` — the file blocking three rotations

**WHY** — The owner cannot rotate a single credential safely until this is fixed.

**AGREED** — *Fail loudly, never silently.* *A secret that was printed anywhere is burned.*

**NEED** — ZAC can rotate his keys without breaking deployment and without the act of
reading a key burning it again.

**ROUTE** — Two defects, one file, one commit:

1. **`SEC-27`** — it decrypts and prints two live credentials:
   ```js
   console.log('N8N_API_KEY='   + decrypt(r.api_key_ciphertext))
   console.log('SHARED_SECRET=' + decrypt(r.secret_ciphertext))
   ```
   Every run writes both into shell history, scrollback, and any screenshot.
   → Write to a file with mode `600`; print the **path** only.
   **Reuse the shape `deploy.sh` already got in `fe5b8b5`** — do not invent a second one.

2. **`SEC-12`** — it parses `v1` only (4 parts); `v2.<keyId>` has 5. The first
   `TOKEN_ENCRYPTION_KEY` rotation therefore breaks deployment **silently**.
   → Parse both. An unrecognised envelope **throws naming the version it saw**; it does
   not fall through to a v1 attempt.

**NOT** — Do not touch any other script in `n8n/workflows/`. The builders are being
audited for deletion in STEP 8 (`W-14`); moving them now confuses two changes.

**VERIFY** — Run it. Paste the output. No secret in it. `stat` the file → `600`.
Round-trip a `v1` and a `v2` value; a corrupt envelope throws.

**THEN, in the report:**

```
ZAC — ACTION REQUIRED: rotate these two FIRST, they were printed in plaintext
  1. n8n API key
  2. N8N_SHARED_SECRET
Both were burned by every previous run of getn8n.mjs. Rotating them before this
fix would have been pointless.
```

**CHECKPOINT → continue.** Do not wait for the rotation; nothing downstream depends on it.

---

# STEP 3 · `SEC-8` — make the rotation itself safe

**WHY** — `TOKEN_ENCRYPTION_KEY` rotation is on the owner's list. The rotation tool
carries a hand-maintained list of encrypted columns.

**AGREED** — *Derive facts, never hand-maintain them.* Every hand-maintained list in
this repo has lied: `TARGETS`, the capability register, the platform colours, and the
`ISSUES.md` counters.

**NEED** — Rotation cannot silently skip a column and leave data nobody can decrypt.

**ROUTE** — `TARGETS` in `lib/crypto/rotate.ts` is maintained by hand. A new
`*_ciphertext` column that nobody adds is **skipped silently**, keeps working while the
previous key is still present, and becomes unreadable garbage the moment it is removed —
two days after everyone believed the rotation succeeded.
→ **Derive the target list from the live schema**, or add a test that fails when schema
and list disagree. Prefer derivation; a test is acceptable if derivation needs a
migration.

**NOT** — Do not run any rotation. That is the owner's action and needs his key.

**VERIFY** — Add a column in a scratch migration → the guard notices. Paste it.

```
ZAC — ACTION REQUIRED: after this lands, the encryption-key rotation is safe to run.
Order: (1) new key as current, old as PREVIOUS → (2) re-encrypt → (3) verify one real
token decrypts → (4) only then remove PREVIOUS.
```

**CHECKPOINT → continue.**

---

# STEP 4 · `SEC-13` — tokens out of the n8n execution log · *additive*

**WHY** — A 60-day platform token sits readable in n8n's execution history for two
months. Anyone holding the n8n API key — one of the exposed twelve — can read every past
publish.

**AGREED** — Chapters 2 and 3 ship in **one activation window**; order inside it is
**3 then 2**, so if the window aborts midway the highest-value leak is already closed.

**NEED** — n8n never sees a platform token, in any node, at any point.

**ROUTE** — Your own design in `PHASE0-CH2-CH3-DESIGN.en.md`. Non-negotiables:

- The ticket is **bound to `(orgId, clipId, platform)`**. Unbound = a short-lived
  universal key, which is worse than the problem it replaces.
- Store a **hash**. Storing the ticket moves the secret from n8n's log into our table.
- Redemption is **atomic** — one conditional update returning the row. Two concurrent
  redemptions must not both succeed.
- **Both** expiries apply: single-use **and** wall-clock.
- Rejection is a **named error** plus a visible clip state. Never a silent skip.
- Remove `platformToken` from **all six sites** — the `Guard` node and each per-platform
  guard re-emit it into their own stored output. Clearing the webhook body alone
  changes nothing.

**NOT** — Do not touch the Gemini node (ADR 1). Do not install Sentry yet (STEP 7) —
until this step lands, Sentry would ship these very tokens to a third party.

```
ZAC — ACTION REQUIRED: one Supabase migration to paste. I will give you the exact SQL
in the report; I cannot run DDL.
```

**VERIFY** — Run a real publish. Open the execution. Search **every node** for the
token. Screenshot. Then prove: reuse rejected · expiry rejected · org A's ticket cannot
redeem org B's token.

**CHECKPOINT → continue.**

---

# STEP 5 · `SEC-24` — the tenant filter · **before the key, not after**

**WHY** — This is the deepest hole and it is **not** a consequence of the universal key.
`Get clip` reads `clips?id=eq.{{clipId}}` with **no `org_id` predicate**, and `Guard`
then takes `orgId` **from the row it just read**. The system establishes tenant identity
by asking the data it is being attacked with. **Remove the key and the hole stays open,
because the filter is simply absent.**

**AGREED** — Tenant isolation is sacred and must be **tested, not assumed**.

**NEED** — A caller with a `clipId` that is not theirs gets nothing and changes nothing.

**ROUTE** —
1. Org identity comes from the **authenticated per-org secret** (`pipelineWebhookSecret`
   already exists — use it), never from a row.
2. Every read and every update carries an `org_id` predicate — the seven sites:
   `539` read, `382`, and the five `mark clip published` updates.
3. Out-of-tenant returns **`404`, not `403`** — do not confirm that another tenant's
   resource exists.
4. Make it structural: a wrapper that will not compile without an `org_id`. A convention
   decays; a type does not.

**NOT** — Do not remove the universal key in this step. One change, one blast radius.

**VERIFY** — Two orgs. Call `/publish` with A's secret and B's `clipId` → `404`, and
**zero** rows of B modified. Search the workflow → zero `?id=eq.` without `org_id`.

**CHECKPOINT → continue.**

---

# STEP 6 · `SEC-14` `SEC-15` `SEC-16` `SEC-26` — remove the universal key · *replacing*

**WHY** — In BYO this key lands on the customer's machine. Any customer who opens their
own n8n reads every customer's data. Not a vulnerability — a door.

**AGREED** — `Strangler Fig`, **required not optional**. Every cutover behind a flag, so
rollback is config and not a deploy.

**NEED** — Nothing that ships to a customer server can reach another customer's data.

**ROUTE** — In this order:

1. **`SEC-14`** — the 15 nodes (2 reads, 13 writes) collapse to **7 internal endpoints**.
   n8n stops speaking PostgREST and speaks to the dashboard, which writes with a bounded
   role. **Move one node first — `Mark source done`, the least dangerous — verify, watch
   24h, then the rest in batches.** Delete the credential last.
2. **`SEC-15`** — narrow: the key feeds one fallback storage path used only when R2 is
   unset. **Prefer deleting the fallback** and making a missing R2 config fail loudly at
   boot, over silently degrading to a path carrying a universal key.
3. **`SEC-16`** — `orgId` becomes part of the storage key and the working directory.
   ⚠️ **Migration plan before the switch:** read from both shapes during transition,
   write only to the new, delete the old after verification. R2 auto-deletes after 10
   days — that is convenient, **not** a correctness argument.
4. **`SEC-26`** — `ORG` and `CHANNEL_ID` come from the request or a connection row. Add
   a guard that fails the build if a literal tenant UUID reappears.

**NOT** — Do not touch the Gemini node (ADR 1). Do not batch `BUG-1` in here; it is
STEP 7 and a separate file.

**VERIFY — by execution, not by reading:**
- Text search across everything shipping to a customer server ⇒ **zero** hits.
- **Two orgs: A writes, B untouched.** Run it.
- **Two orgs clip the same YouTube URL ⇒ two separate objects**, neither readable by the
  other. This one is no longer theoretical: trials run on our server, so tenants share
  the bucket.
- Node conversion count stated against the register's 15.

**CHECKPOINT → continue.** This is the largest step; report before moving on.

---

# STEP 7 · The silent failures and the eyes

**WHY** — A scheduled post can vanish with no trace, and nothing anywhere would tell us.

**AGREED** — *Fail loudly, never silently* — the constitution's first rule, violated
four times in this codebase.

**NEED** — Every failure on the publish path is visible, named, and attributable.

**ROUTE** —

**7a · `BUG-1`** — `publish-due/route.ts:87` deletes the intent row when `res.ok`, and
`res.ok` means *n8n accepted the request*, not *the platform published*. Drop the
workflow after acceptance and the post disappears with the response still reporting
`published: 1`.
→ No delete before **confirmed publication**. The row moves to `publishing` with a
handoff timestamp; a sweeper flips anything past its deadline to a **visible `failed`**.
The response says `handedOff`, not `published`. Add an **idempotency key** on
`(clip_id, platform)` — without it any network retry publishes twice.

**7b · `SEC-4`** — same file queries with the admin client **before** validating the
secret, and a wrong secret gets `200`, not `401`. A misconfigured schedule looks healthy
while publishing nothing. → Validate first, derive `orgId` from the secret, then query.

**7c · `BUG-2`** — enforce the **one-hour intake ceiling** with a named rejection,
replacing the silent `.slice(0, 12000)`.
⚠️ This is an **intake guard**, not a change to the Gemini node — ADR 1 still holds.

**7d · `SEC-25`** — `pipeline-status/service.ts` caches n8n execution detail, which
contains the plaintext token, in a `Map` that never expires. It never reaches the
browser, but it lives in the dashboard process forever — so **any heap dump or crash
report carries customer tokens.** Fix before Sentry, not after.

**7e · Sentry** — only now, and only with scrubbing proven:
`beforeSend` + `beforeSendTransaction`, deep and recursive, over
`token · access_token · platformToken · refresh_token · apikey · authorization ·
cookie · password · secret · *_ciphertext · SUPABASE_SERVICE_KEY · SB_SECRET ·
WORKER_SECRET · TOKEN_ENCRYPTION_KEY`; `sendDefaultPii: false`; query strings scrubbed
(Instagram and Facebook pass the token as `access_token` in the URL, not a Bearer
header); the scrub list **derived from one source**, never maintained twice.
Add a **correlation id** generated at job start and carried across dashboard → n8n →
worker, sent as a Sentry tag.

**NOT** — Do not enable performance tracing above a low sample rate; the free tier is
consumed by traces, not errors.

```
ZAC — ACTION REQUIRED: create a Sentry account and give me the DSN.
Free tier is 5,000 errors/month, one seat — enough for now.
```

**VERIFY** — Kill the workflow deliberately after acceptance → the post shows **failed**,
never vanishes. Wrong secret → `401` **and zero queries**. A 61-minute video → named
rejection. Send an error carrying a distinctive fake token → **screenshot Sentry showing
it redacted.** Without that screenshot this step is not done.

**CHECKPOINT → continue.**

---

# STEP 8 · Close the backlog honestly

**WHY** — 60 standing Semgrep findings and a set of registered items must not quietly
become permanent.

**ROUTE** —
- **`SEC-28`…`SEC-32`** — triage each: fix now, defer with a reason, or close as a false
  positive **with the rule corrected**.
- **`W-14`** — the graph named `build-publish.mjs`, `build-resolver.mjs`,
  `build-workflow.mjs` as superseded, and 4 findings sit in them. Confirm against
  `CHANGELOG.md`, then **delete them**. Deletion is a feature, and dead builders sharing
  webhook paths are a hazard, not just clutter.
- **`SEC-25`** closed in 7d — confirm.
- Anything still open gets **one line** saying why it is not Phase 0.

**VERIFY** — `npm run memory` green. `scan:code` baseline reflects reality.
`node --test` green. `hooks:verify` green.

**CHECKPOINT → continue.**

---

# STEP 9 · Prove it, then merge

**ROUTE** —

1. **The isolation test as a committed test**, not a one-off: two orgs, same YouTube URL,
   full pipeline, concurrent. Assert no cross-read, no cross-write, no shared object.
   *(A proof that only ever ran once is a story, not a guarantee.)*
2. Full green: `memory:strict` · `scan` · `test:worker` · `typecheck` · `lint` · `build`
   · `check-dead-classes`.
3. **`graphify update .`** and compare against the Phase 0 starting graph. Any new edge
   you did not intend is coupling that leaked in — fix it before merging.
4. **Merge `phase0-security` → `main`**, one reviewed merge. Then `main` is truth again.
5. `ROADMAP.md`: Phase 0 closed, with what it cost and what it did not cover.

```
ZAC — ACTION REQUIRED: final rotation pass. The full list, in order, with what breaks
if each is missed, will be in the closing report. Nothing else is blocked on it.
```

---

# Standing rules — every checkpoint, no exceptions

1. **Graphify: cite what it told you.** Which hyperedge, what it surfaced that text
   search would not, whether unintended edges appeared, `EXTRACTED` vs `INFERRED`.
   *"I ran it"* is not a finding. `graphify-out/` is gitignored — search tools that
   respect `.gitignore` cannot see it and will tell you it is absent.
2. **`SESSION-LOG.md`** — append the block. `why` may never be empty. `kind: mistake` is
   mandatory when something was got wrong.
3. **Evidence, not assertion.** Command output, exit codes, screenshots.
4. **Scope of search is part of the result** — never say "zero" for a search that did not
   cover the tree.
5. **Regression** — after any infrastructure deploy, check the **live** dashboard and
   site, not only the thing you changed.
6. **`ZAC — ACTION REQUIRED:`** exactly, whenever the owner is needed. Never bury it.
7. **If reality differs from this document — say so and stop.** This document is the
   reference; any deviation from it is a shared decision, not yours alone.

---

## What "done" means

Two organisations run the full pipeline at the same time, on the same public video, and
**neither can read, overwrite, or publish on behalf of the other** — demonstrated by a
committed test. Every failure on that path has a name and a place it shows up.

Anything less is not Phase 0 complete, however much was built.
