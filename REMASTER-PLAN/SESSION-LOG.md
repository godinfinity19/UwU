# SESSION-LOG.md — append-only judgement feed

> **This file is not prose and it is not one of the nine canonical docs.** It is a
> feed for a journal kept **outside this repository**, which is why its shape is
> fixed and its history is immutable.
>
> **THE ONE RULE: APPEND ONLY.** Nothing here is ever edited, reordered,
> deduplicated or deleted — not even when a decision recorded here is later
> reversed. A reversal is appended as its own entry, with its own `why`, and the
> original stays exactly as it was written. A log you may edit is a log that
> cannot tell you what was believed at the time, which is the only thing it is
> for.
>
> **Shape.** One fenced `yaml` block per session, appended at the end of the
> file, under an `## <date> · <branch> · <short title>` heading. Inside it, a
> `entries:` list. Each entry:
>
> | field | meaning |
> |---|---|
> | `kind` | `decision` · `rejected` · `measurement` · `mistake` · `deviation` |
> | `what` | the judgement, in one line |
> | `why` | **may never be empty.** The reason, not a restatement of `what` |
> | `evidence` | how it is known — a command, a file:line, a status code |
>
> **Every non-trivial judgement gets an entry, including the ones that went
> nowhere** — a rejected option with its reason is worth as much as an accepted
> one, and it is the part a summary always drops. `kind: mistake` is
> **mandatory** whenever something was got wrong, alongside its `ME-*` row in
> `ISSUES.md`: the register keeps the lesson, this file keeps the story.
>
> Written in **English**, because it is translated on the way out.

---

## 2026-08-05 · phase0-security · STOP ② — TruffleHog, Semgrep, and a scanner that tested itself

```yaml
entries:
  - kind: decision
    what: Ran three secret/code scanners and kept them separate rather than picking one.
    why: >-
      They answer different questions. gitleaks asks "does this look like a
      credential", TruffleHog --only-verified asks "does it still authenticate",
      Semgrep asks about structure. SEC-24 is a MISSING org_id filter — absent
      logic — and no secret scanner can express the absence of a thing.
    evidence: .semgrep/rules.yml header; ADR-049; CI jobs `secrets` and `code`.

  - kind: measurement
    what: TruffleHog over the full history returned 0 verified findings across 142 commits.
    why: >-
      Reported only because the instrument was validated first. Six randomised
      credential shapes were planted and all six detected. A zero from an
      unvalidated scanner is indistinguishable from a broken scanner.
    evidence: 6/6 planted controls detected; 142 commits scanned via mirror clone.

  - kind: mistake
    what: The first instrument control used AWS's documentation key pair and did not fire.
    why: >-
      AKIAIOSFODNN7EXAMPLE is deny-listed by every scanner precisely because it
      appears in documentation. Had it been trusted, the whole history scan
      would have been declared clean on the strength of a control that could
      never have fired. This is ME-6 repeating in a new tool.
    evidence: control fired 0 times; replaced with six randomised shapes, 6/6 detected.

  - kind: measurement
    what: The filesystem scan found 4 VERIFIED_LIVE credentials, none of them in git.
    why: >-
      A Gemini key in app/.env.local and three Cloudflare tokens in
      R2-CREDENTIALS.txt. They leaked outside git, so NOT_FOUND_IN_HISTORY is
      silent about them by construction and must never be reported as "safe".
    evidence: trufflehog filesystem --only-verified; all four already on the rotation register.

  - kind: mistake
    what: >-
      While listing "key names only" from R2-CREDENTIALS.txt I printed a real
      cfat_ token prefix into the transcript.
    why: >-
      "Names only" is a property of a STRUCTURED file, not of the command. That
      file is free-form, so there was no field to select — it had to be read and
      redacted deliberately, or not printed at all. The token is item #9 on the
      rotation register and is now proven live, which makes rotating it more
      urgent, not less.
    evidence: ISSUES.md ME-11.

  - kind: decision
    what: The n8n Semgrep rules are pattern-regex, not structural.
    why: >-
      build-unified.mjs is a BUILDER — it emits the workflow as JSON, so every
      query it contains is a string literal with no AST. A structural rule sees
      nothing there and would report a clean pass over the single most dangerous
      file in the repo. A false all-clear is worse than no rule at all.
    evidence: 8 no-postgrest findings + 5 SEC-13 sites in build-unified.mjs.

  - kind: mistake
    what: >-
      A fix for a false positive silently blinded no-secret-in-console to
      console.log('N8N_API_KEY=' + decrypt(...)) — a real credential print.
    why: >-
      The exclusion was written as "reject any argument whose text starts with a
      quote", which is true of a concatenation that merely BEGINS with a label.
      The scan still exited 0, still printed "Rules run: 7", still reported
      success. A scanner's failure mode is a smaller number, and a smaller
      number is what everybody is hoping to see.
    evidence: getn8n.mjs:19-20, now SEC-27; ISSUES.md ME-12.

  - kind: decision
    what: The Semgrep rules got a committed self-test that runs FIRST in CI.
    why: >-
      Because of the above. A scanner is code, and untested code is not a
      control. Fixtures mark lines that must fire and negative controls that
      must stay silent; both directions fail loudly. Verified by deliberately
      re-breaking the rule and confirming the test caught it.
    evidence: >-
      scripts/semgrep-selftest.mjs; 9 expectations; deliberate regression
      produced "expected no-secret-in-console, got NOTHING — the rule went blind".

  - kind: rejected
    what: Using metavariable-pattern to exclude string literals from $X.
    why: >-
      Measured against the fixtures it returned the ONE line it was added to
      suppress while dropping both real hits — exactly inverted. A second
      metavariable-regex is the correct operator and is evaluated as an AND.
      Recorded because it is the repair the next reader will reach for first.
    evidence: four-variant comparison ruleset; variant B fired on line 21 only.

  - kind: mistake
    what: process.exit() inside the try block skipped the finally that removes the fixtures.
    why: >-
      process.exit terminates immediately and does not unwind. The failing run
      left three fixture files in the tree, and the next repository-wide scan
      counted them as real findings — 70 instead of 60. A cleanup that only runs
      on the success path is a cleanup that runs when it was not needed.
    evidence: main() now returns an exit code; process.exit(main()) at the bottom.

  - kind: deviation
    what: >-
      Did not add inline // nosemgrep suppressions to the 60 standing findings as
      the brief specified; used a CI baseline instead.
    why: >-
      For the n8n half it is not a preference, it is unsafe: those findings sit
      INSIDE template literals that are the workflow JSON being emitted, so a
      comment inserted at that site is not a comment — it is string content, and
      it corrupts the workflow. The baseline gates new defects without editing
      one of those strings, and the standing 60 stay visible in a non-blocking
      inventory step plus ISSUES.md.
    evidence: ADR-049 alternatives; .github/workflows/ci.yml `code` job.

  - kind: decision
    what: >-
      CI fails on findings a change INTRODUCES, and prints the standing backlog
      without failing.
    why: >-
      60 findings are open and registered. Failing on all of them makes CI
      permanently red, and a permanently red gate is one people learn to ignore
      — strictly worse than no gate. Printing the count every run is what stops
      the backlog drifting out of sight.
    evidence: ci.yml steps "findings introduced by this change" / "standing inventory".

  - kind: deviation
    what: Refused STOP2 §5 — did not pin gemini-2.5-flash.
    why: >-
      The concern is real (the floating alias moved once and killed every clip
      job with a 400), but the prescribed target does not work: generateContent
      returns 404 "no longer available to new users" for gemini-2.5-flash with
      this project's own key. Pinning as instructed would have stopped the live
      pipeline. The callable pin today is gemini-3.6-flash, and changing the
      model of a live production pipeline is the owner's decision, not a side
      effect of a security chapter.
    evidence: >-
      gemini-2.5-flash → HTTP 404; gemini-flash-latest → HTTP 200,
      modelVersion=gemini-3.6-flash. Registered as W-13.

  - kind: mistake
    what: >-
      I first concluded from models.list that gemini-2.5-flash was available and
      said the repo's "retired, 404" note was stale.
    why: >-
      Listing a model is not the same as being permitted to call it — the
      recorded error was an ACCESS verdict ("no longer available to new users"),
      which an enumeration cannot contradict. Corrected within the same step by
      probing the endpoint the workflow actually calls, which is what should
      have been probed first.
    evidence: models.list included gemini-2.5-flash; generateContent returned 404.

  - kind: decision
    what: Did not install Sentry.
    why: >-
      It captures request bodies by default, and SEC-13 means platform tokens
      are plaintext across six call sites (plus three newly found in
      media-worker/server.mjs). Installing it now relocates the leak to a third
      party and widens it. It comes after SEC-13 closes.
    evidence: STOP2 §4; SEC-13 and SEC-25 in ISSUES.md.
```
