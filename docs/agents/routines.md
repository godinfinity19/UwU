# Weekly routines

Upkeep that runs by itself, so that quality does not wait for somebody to remember it.

> **State: a proposal. Nothing here is switched on.** It is switched on by the owner's word, after the four conditions at
> the end hold. Whoever switches one on or off changes this line in the same commit.

A routine is a cloud session of Claude Code that starts on a schedule with a saved prompt
(https://code.claude.com/docs/en/routines, read on 25 December 2026; the feature is in research preview, so read that
page again before you switch one on). It begins with an empty memory: it knows what this repository says and what its
prompt says.

## The set

| Routine | When (Cairo) | It leaves behind | It may write |
| --- | --- | --- | --- |
| **A. Upkeep** | Friday, 6:00 AM | One pull request at most, and a short report | A `claude/` branch |
| **B. Patch watch** | Monday, 6:00 AM | A report, only when something needs a hand | Nothing |
| **C. Crash hunt** | Not yet: it needs a new development dependency, so the owner's word first | | |

Two are enough to begin with. Boris Cherny's list (dead code, crashes, finished experiments, unstable tests, the speed
of checks, the size of the bundle, docs that match) is covered by A, except for the crashes, which are C.

## Standing limits, in every prompt

- It never merges, deploys, starts a GitHub Action, runs a migration, touches a server or production data, sends a
  message to anybody outside, or changes a security setting.
- It never adds a dependency, a tool or a skill, and never changes words that a customer reads.
- **One writer (ADR-047).** If the task log in `ROADMAP.md` shows an open task, or a `claude/` branch had a commit in the
  last 24 hours, it writes nothing and reports only.
- It never silences a check: no skip, no retry, no ignore line, no raised limit.
- A week with nothing worth changing ends with one line that says so. That is a good week.

## A. Upkeep

```text
Goal: this repository is a little simpler and a little truer than last week, and nothing a customer sees has changed.

Read CLAUDE.md, then docs/agents/routines.md, "Standing limits": they bind you. If somebody else is writing, report only.

Look for, in this order, and take the most valuable first:
1. What only a finished trial or move still needs: DOOR_TRIALS, settings that no code reads, and the open rows of
   ISSUES.md that list what has to leave (W-324, W-329). Remove what its row says is finished. Anything that deletes data
   is reported, never done.
2. Code, exports, message keys, styles and test helpers that nothing uses. Prove each one unused before it goes.
3. Tests that pass and fail without a change, or that depend on the clock, the order or the machine. Fix the cause.
4. Docs that no longer match: a path, a script, an ADR or an id that does not exist, a sentence about the present that
   has become the past. Begin with CLAUDE.md, AGENTS.md, docs/PRODUCT.md, docs/DESIGN.md and docs/SECURITY.md. Prefer
   cutting to adding.
5. What grew: the slowest tests, the size of the Worker bundle, the length of CLAUDE.md. Report the figure and last
   week's; act only where the cause is plain.

Limits: one pull request, small enough to review in ten minutes, one kind of change to a commit. What does not fit is a
row in ISSUES.md or a line in the report.

Done when: the tests, the types, the lint and `npm run memory` pass on the branch, the pull request says how each removal
was proved unused, and the report has five lines at most, in simple Egyptian Arabic: what left, what was fixed, the three
figures, what needs the owner.
```

## B. Patch watch

```text
Goal: no known security flaw in what we run stays unknown to us for more than a week.

Read docs/SECURITY.md first: it says what we protect, what is accepted, and what is not a finding. You write nothing.

Cover everything that runs, not only what Dependabot sees: the packages of app/, runtime/ and addons/media/, the images
pinned by digest in infra/database/stack/compose.yaml and in the media service, n8n, Next.js and its Cloudflare adapter,
and PostgreSQL with the services beside it. Take the versions from the repository, and the flaws from each project's own
advisories.

For each flaw that applies to our version, answer one question: can an attacker from the table in docs/SECURITY.md reach
it here? Say how you know, from the code.

Done when: every component above has a line in your notes. Send a report only if something reaches us, or if a fix is
older than two weeks: the component, the harm in one sentence, the version to move to, and what the move could break.
```

## What it costs

- **No GitHub minutes.** Checks here start only by hand (ADR-128), and neither routine starts one.
- **Subscription usage, like any session of ours.** The real figure is not known until one has run. The first run of each
  is started by hand with "Run now", with the usage page read before and after, and the figure goes in this file.
- **What was measured on 25 December 2026,** in a cloud container: installing the app's packages takes 17 seconds, and
  the whole of its test suite (440 files, 5,651 tests) 2 minutes 50 seconds. Checking a change is cheap; the reading is
  what costs, and CLAUDE.md alone is 189 KB at the start of every session.
- **The brake.** If the two together take more than about a twentieth of the week's allowance, B becomes monthly first,
  and then A every two weeks.

## Before either is switched on

1. The move of the infrastructure is finished and its temporary parts are gone (`W-329`).
2. No other thread is writing to the repository.
3. The connectors are taken off the routine: by default it is given all of them, and it needs only the repository.
4. The owner has said yes to that routine by name.

Then: "Run now" once, read what it did, correct the prompt, and only then turn the schedule on.
