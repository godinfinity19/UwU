# STOP ② — Live-secret triage and static analysis

> Reference documents already in the repo — read them, do not re-derive:
> `REMASTER-PLAN/SESSION-BRIEF.md` · `PHASE0-LOGIC-SPEC.md` ·
> `PROMPT-security-tooling.md` · `PHASE0-CH2-CH3-DESIGN.en.md`
>
> **Respond in English.** The owner reads Arabic in the docs; the terminal renders it badly.
> Arabic belongs in user-facing strings and in `ISSUES.md` / `WORKLOG.ar.md` only.

---

## 0 · Housekeeping first (2 minutes)

A parallel analysis session left artefacts on `design-transplant`. Clear them:

```bash
git -C . checkout design-transplant -- . 2>/dev/null || true
# On design-transplant: ISSUES.md and package.json carry uncommitted edits that
# were superseded by your own commits. Discard them.
git checkout -- ISSUES.md package.json
# scripts/memory-check.mjs is untracked there but committed on phase0-security —
# safe to delete the loose copy.
```

Then confirm: `git status --short` shows no modified tracked files on `design-transplant`,
and `git config core.hooksPath` returns `scripts/hooks`.

**Report what you removed.** If anything differs from the above, stop and say so.

---

## 1 · Two standing rules — added to your permanent instructions

### 1.1 Graphify: cite what it told you, not that you ran it

Running `graphify update .` is necessary and not sufficient. From outside, a session
that consulted the graph and one that ignored it look identical.

**From now on, every report must include a `Graph findings` section stating:**

- which hyperedge(s) you pulled for the area you touched, by `id` or `label`
- which files that hyperedge named that a plain text search would **not** have found
- whether the post-change graph shows **new edges you did not intend** — an unintended
  edge is coupling that just leaked in, and it is fixed before the chapter closes
- `EXTRACTED` vs `INFERRED` for anything you relied on; an `INFERRED` edge is a guess
  and may not be cited as fact without opening the file

If the graph told you nothing useful for a given change, **say that explicitly**.
"I ran it" without a finding is not an answer.

### 1.2 Session log: one append-only block per session

The owner keeps a thinking journal outside the repo. It is fed from the repo, so the
repo must emit it in a fixed shape.

**At the end of every session, append one block to `REMASTER-PLAN/SESSION-LOG.md`**
(create the file if absent). Nothing is ever edited or deleted there — append only.

````markdown
## <ISO date> · <short session title> · <commit range>

```yaml
entries:
  - title: One sentence, no jargon
    kind: decision | discovery | reading | idea | advice | mistake
    area: security | ai | business | architecture | tooling
    status: settled | rejected | deferred | open
    summary: The outcome in one line.
    why: >
      The reason. This is the field that matters — it is what stops the same
      argument being re-litigated in two months. Write it even when the outcome
      seems obvious.
    ref: file:line, a commit sha, or a URL. Omit if there is none.
```
````

Rules for the block:

- **Every non-trivial judgement gets an entry**, including ones that went nowhere.
  A rejected option with its reason is worth as much as an accepted one.
- **`kind: mistake`** is mandatory when you got something wrong, alongside the
  `ISSUES.md` `ME-*` row. The journal keeps the story; `ISSUES.md` keeps the lesson.
- **`why` may not be empty.** An entry without a reason is noise.
- Write it in **English**. It is translated on the way to the journal.

---

## 2 · TruffleHog — which of the seven exposed keys is actually alive

The owner has seven production keys that were exposed outside git (screenshots, setup
chats). `gitleaks` cannot help: it answers "does this look like a key", and every one of
these **is** a key. The question is **which are still live**.

```bash
trufflehog git file://. --only-verified --no-update
```

`--only-verified` makes TruffleHog call each provider and ask whether the credential
still authenticates. That converts a list of suspicions into a list of facts.

**Required:**

1. Run it across the **full history**, not the working tree. Paste the complete output.
2. Cross-reference against the rotation register in `docs/OWNER_TASKS.md`. For each of
   the seven, record one of: `VERIFIED_LIVE` · `NOT_FOUND_IN_HISTORY` · `DEAD`.
   ⚠️ `NOT_FOUND_IN_HISTORY` is **not** "safe" — these leaked outside git, so absence
   here is expected and proves nothing. Say so in the register rather than implying safety.
3. Wire it into CI with `--since-commit` (diff only; a full-history scan on every push
   is too slow to survive).
4. Keep `gitleaks` as-is. Fast gate at commit; this is the deeper audit. Not a replacement.

⚠️ Verification performs a real authenticated request per candidate. Read-only and safe,
but **tell the owner it happens** — it is his credential being probed.

---

## 3 · Semgrep — the checks that read logic, not strings

`gitleaks` would have walked past `SEC-24` without a word, because a missing `org_id`
filter is not a secret. It is absent logic. That class needs a different tool.

Install the OSS CLI (no account, runs locally) and run the public packs:

```
p/typescript · p/javascript · p/nextjs · p/secrets · p/owasp-top-ten
```

**The real deliverable is `.semgrep/rules.yml` — project-specific rules. Six to start,
each one turning an `ISSUES.md` row into something that fails the build:**

| id | catches | closes |
|---|---|---|
| `no-admin-client-without-org-filter` | `createSupabaseAdminClient()` reaching a query with no `org_id` predicate | `SEC-24` + the permanent trap |
| `no-raw-process-env` | `process.env` outside `lib/env.ts` | `SEC-5` |
| `no-token-in-outbound-body` | a field named `token` / `platformToken` inside a `JSON.stringify` bound for an outbound request | `SEC-13` |
| `no-secret-in-console` | `console.*` receiving an identifier named `secret` / `token` / `key` / `password` | the `deploy.sh` class |
| `no-hardcoded-uuid` | a literal UUID in a workflow or pipeline path | `SEC-26` |
| `no-delete-before-confirm` | `.delete()` inside an `if (res.ok)` branch | `BUG-1` |

**Required:**

1. Run the packs across the tree. **Paste the full result**, including findings you do
   not intend to fix now. A finding you hide is a finding that returns.
2. For each of the six custom rules: write a deliberately violating line, show it being
   caught, then remove it. **Paste that output.** A rule nobody has seen fire is a rule
   that might not work.
3. Add to `ci.yml` as a **failing** job, not a warning.
4. `npm run scan:code` (full) and `scan:code:diff` (changed files only).
5. Known-open items get an inline suppression **carrying the issue id**, and the
   suppression is removed when the issue closes. A bare suppression is a silent skip.

---

## 4 · Do NOT install Sentry in this session

It captures request bodies by default, and `SEC-13` means platform tokens are currently
in plaintext across six sites. Installing it now ships customer tokens to a third party —
that relocates the leak and widens it. **Sentry comes after `SEC-13` is closed.**

---

## 5 · One-line fix while you are here

`build-unified.mjs` calls the model through the moving alias `gemini-flash-latest`.
Your own comments at `:24-26` and `:132` record that alias moving twice and killing
every clip job both times. Rate limits and behaviour are published per concrete model,
not per alias.

**Pin `gemini-2.5-flash` explicitly.** Log it as a `W-*` row if you would rather batch
the change with Chapter 2 — but do not leave it undocumented.

---

## 6 · Report

Sections 1–6 of the standard report, plus:

7. **Graph findings** — per §1.1 above.
8. **Live-key table** — the seven, each with its verdict and where that verdict came from.
9. **Semgrep custom rules** — each rule, plus the output proving it fires.
10. **What you did not run, and why.** Silence about a skipped step is the silent
    failure the constitution exists to prevent.

Then append the session block per §1.2 and stop.

---

> If the code differs from what any of these documents claim — **say so and stop.**
> Do not assume. Do not fix silently. Do not report "done" without evidence.
