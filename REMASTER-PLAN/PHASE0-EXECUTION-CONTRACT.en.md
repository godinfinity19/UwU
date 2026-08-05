# Phase 0 — Security Foundation · Execution Contract

> **Why this file exists.** The audit-corrected version of the Phase 0 brief lived
> only in a chat message. A chat message is not a durable artefact: it cannot be
> diffed, it cannot be cited by a commit, and the next session starts without it.
> Everything binding about how Phase 0 is executed is written here instead.
>
> This is the **contract** (what may be done, by whom, in what order).
> `MASTER-PLAN-phase0.md` is the **plan** (what the chapters contain).
> Where they disagree, **this file wins** — the plan predates the audit.
>
> Status: Chapters 1 and 4 delivered 2026-08-05. Chapters 2 and 3 designed, not built.

---

## 1. Execution order is 1 → 4 → 3 → 2, not 1 → 2 → 3 → 4

The chapters are numbered by topic, not by safety. Executed in numeric order,
Chapter 2 would harden the n8n and media-worker access path **before** Chapter 4
had established a working alternative way in — and the failure mode of that
mistake is not a bug, it is being locked out of the box that holds production.

So: repo-only work first (1), then the access recipes (4), then the network and
runtime changes (3, 2) which are the ones that can actually cut the wire.

---

## 2. ⛔ Owner-only — never attempt these

These four are not "ask first". They are outside what may be done at all.

1. **Rotate the exposed live production credentials** at their providers.
   Only the account holder can. The register is `docs/OWNER_TASKS.md` §د-١.
2. **Apply any migration.** There is no `DATABASE_URL` available; migrations are
   pasted and run by the owner. A migration written but not applied must be
   reported as *not applied*, never as done.
3. **The YouTube GUI login.** A human action in a real browser. It cannot be
   automated, and the persistent-Chromium container exists precisely so it only
   has to happen once.
4. **Running a modified `deploy.sh` on `/docker/media-worker`.** Editing the file
   in the repo is in scope. Executing it against the live server is not.

**Anything that changes live production — Traefik labels, `deploy.ps1`,
`redeploy-worker.sh` — requires explicit approval before it is touched.**

---

## 3. Standing constraints

- **No code before the plan for the chapters in scope is approved.**
- **Do NOT restore `SECURITY.md`** (decision §11). The disclosure policy is a
  README heading. One place that is read beats a second file that drifts.
- **Supabase Vault is rejected (ADR-044).** Use the existing AES-256-GCM path for
  every secret, including the client server SSH key. Vault would put the key in
  Supabase's hands, which defeats the reason the encryption exists.
- **`.gitleaksignore` must not contain a bare path.** A path blinds the
  pre-commit hook for every future commit. Fingerprints
  (`commit:file:rule:line`) cannot, because staged content hashes differently.
  *(This was the one documented deviation — see §6.)*
- **Chapter 2 covers BOTH n8n and the media-worker.** Non-negotiable; hardening
  one and leaving the other is a door with two locks and one of them fitted.
- **Chapter 4 bundles hardening WITH a working access recipe.** Never hardening
  alone. A hardening step that breaks the workflow it protects gets reverted in
  a hurry, usually by disabling something else as well.
- **Verification is HTTP *and* HTTPS, checked separately.** Browser and
  screenshot verification are banned; verify by status code and by build.
- **Report in English.** Progress explained to the owner in simple Arabic
  (project CLAUDE.md §14). Both, not either.

### The golden rule

**If the actual code differs from what the plan describes, say so before
continuing.** Do not assume, do not silently fix. The plan is a statement of
intent written at a point in time; it is not a measurement. Every claim in it
that asserts a *result* must be re-measured before anything is built on it.

This rule earned its place twice during Chapter 1 — see §6.

---

## 4. Definition of done, per chapter

A chapter is complete when all four hold:

1. Every item in its Success Criteria is satisfied, or explicitly reported as not.
2. The verification was **run**, and its actual output is quoted — not described.
3. The memory loop is updated in the same commit (`ISSUES.md`, `ROADMAP.md`,
   `CHANGELOG.md`, `DECISIONS.md`, `docs/MASTER_OVERVIEW.md` as they apply).
4. Anything found but not fixed is written into `ISSUES.md` **with its impact**.
   An item that says what is wrong but not what it causes is not an item.

---

## 5. What Chapter 4 turned out to be

The chapter as written assumed the browser container was exposed without
protection. It is not: `deploy.sh` generates a 96-bit random password and the
Traefik route uses the `websecure` entrypoint, so the credential is neither
guessable nor sent in the clear. **The premise was wrong, and building to it
would have produced a fix for a hole that did not exist** — while four that did
exist sat next to it untouched.

Re-scoped, with approval, to the real findings:

| # | Finding | Status |
|---|---|---|
| 1 | `ytBase()` fell through to an anonymous yt-dlp call with no `else` | fixed — 503 naming both checked paths, boot warning, `/health` flag |
| 2 | `deploy.sh` echoed the browser password on every run | fixed — prints the path, not the value |
| 3 | `docker-compose.dev.yml` read the production `.env`; public, unauthenticated `next dev` on the production database | fixed — `.env.dev` + Traefik basic auth that refuses to start without a hash |
| 4 | Flat `n8n_default` network, zero segmentation | **logged, not fixed** (SEC-10) — a live production change, needs approval |

The browser container additionally gained a loopback publish and an SSH-tunnel
recipe **in addition to** the Traefik route, not instead of it (§3, Chapter 4).

---

## 6. Corrections to the plan, found by re-measuring

| Plan says | Reality |
|---|---|
| the history scan "returns clean" | It returned **one** finding. Read by hand, confirmed a placeholder in `docs/DEPLOY_DASHBOARD_STEPS.md`, suppressed by fingerprint. |
| use `gitleaks detect` / `gitleaks protect` | Both **removed** in gitleaks 8.x. The subcommands are `git` and `dir`. |
| do not create a `.gitleaksignore` | Kept in spirit, deviated in letter: the file exists with **one fingerprint** and a comment explaining why a fingerprint cannot blind the hook while a path would. The intent of the instruction — do not go blind — is preserved. |
| store the client SSH key in Supabase Vault (`MASTER-PLAN-phase0.md:216`) | Contradicts ADR-044. Annotated in place rather than deleted, so the contradiction stays visible. |
| `docs/OWNER_TASKS.md` §د-١ lists 5 credentials, filed "any time" | **12** credentials, with provenance, reordered by blast radius and moved to "now" — every other control in this phase closes the door on a *future* leak, while these are already out. |
