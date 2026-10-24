# Issue tracker: ISSUES.md

Issues for this repo live in `ISSUES.md` at the root: the living register that `CLAUDE.md` §0 makes every session read first and update last. There is no GitHub Issues or `.scratch/` tracker for this repo; do not start one.

## Conventions

- Every row has a permanent id that is never reused. Read the next free ids in the banner at the top of `ISSUES.md` before assigning one, and advance them in the same edit.
- Sections and prefixes: §1 `SEC` (security) and §2 `PRD` · `INF` · `BUG` are open defects; §3 holds traps that never close (no id); §4 `W` is weak logic; §5 `ME` is a mistake actually made; §6 `CL` is closed.
- A row says what the problem causes, not only what it is, with its evidence (`file:line`, a command, a commit). Rows are written in Arabic, the file's language.
- Closing moves the row to §6 as a `CL-` row naming the commit that closed it. Nothing is deleted; a finding already registered is merged into its row, never filed twice.
- The header's counts are derived: run `npm run memory` after editing; it fails when they disagree.
- Only the session holding the branch writes `ISSUES.md` (ADR-047). A finding from a parallel session arrives as a prompt.

## When a skill says "publish to the issue tracker"

Add a row to the matching section with the next free id, its triage role first in the description (see `triage-labels.md`), and the evidence. A spec or ticket body too long for a row goes in `REMASTER-PLAN/<NAME>.md`, where this repo keeps its plans and specs, and the row links to it.

## When a skill says "fetch the relevant ticket"

Search `ISSUES.md` for the id the user gives (for example `PRD-16`), read the row, and read any file it links.

## Wayfinding operations

Used by `/wayfinder`. An effort's map and its child tickets live together in `REMASTER-PLAN/<effort>/`:

- **Map**: `REMASTER-PLAN/<effort>/map.md` (Notes, Decisions so far, Fog).
- **Child ticket**: `REMASTER-PLAN/<effort>/issues/NN-<slug>.md`, numbered from `01`, with a `Type:` line (`research`, `prototype`, `grilling`, `task`) and a `Status:` line (`claimed`, `resolved`).
- **Blocking**: a `Blocked by: NN, NN` line near the top; a ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: the open, unblocked, unclaimed files in `issues/`; the lowest number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under `## Answer`, set `Status: resolved`, and add a pointer (gist and link) to the map's Decisions so far.

A resolved ticket that leaves a defect behind gets an `ISSUES.md` row; one that settles an architectural question gets an ADR in `DECISIONS.md`.
