# Agent Instructions

**The project's rules are in `CLAUDE.md` — it is the law here, whatever the tool or the model.**
OpenCode reads this file and not `CLAUDE.md`, so `opencode.json` loads `CLAUDE.md` for it; any
other agent reads `CLAUDE.md` itself before anything else, then follows its §0 (ISSUES.md →
ROADMAP.md → DECISIONS.md).

**A new environment or a new model starts at `REMASTER-PLAN/HANDOFF.md`** — where the work
stands, what is open, how to run and check everything, and the rules that are easy to miss.

**The work in hand is named at the top of `REMASTER-PLAN/HANDOFF.md`.** The official YouTube source (ADR-173,
`PRD-58`) is planned in `docs/plans/2026-12-20-youtube-official-source.md`. An agent on a teammate's account
starts from the master prompt `docs/handover/2026-12-20-MASTER-PROMPT.ar.md`; the access the owner gives it is
`docs/handover/2026-12-20-owner-access-setup.ar.md`.

**The product is divided into areas, and each has one document:** its borders, its rules, where its code lives and
how a change is proven. Find yours on the map in `docs/PRODUCT.md`, "The areas", and open it before you work there.

**The V6 plan, Rust first, is `NewVisionRust/`** (on `main` since 779dd64): read its `README.md` and
`MASTER-PLAN.md` in full once. Its R01 to R18, held against the code, with what is kept, changed or put
off, are in `docs/research/2026-12-20-v6-review.ar.md`; the build order is in `ROADMAP.md`.

**Matt Pocock's skills are mandatory before every step (the owner's strict order, ADR-174).** They are
in this repository under `.claude/skills/`; load the ones that match before you plan, and name them in
your report. The n8n workflow is changed through its file and `install.sh`, with the n8n skills
(`czlonkowski/n8n-skills`) loaded, never by hand in the live engine. The other skills, upstream and
house, are routed by the kind of work in `CLAUDE.md` §15 (ADR-175); loading the matching ones is
mandatory too. One thread per task, stamped open and closed in `ROADMAP.md` (ADR-176); helpers only as §15 allows.

**The owner's standing brief is `docs/PROJECT_BRIEF.md`** — how he wants the work thought about
(accuracy, research, architecture, code, UX, security, AI), the company in brief, and what he has
said but not yet decided. The research behind the server and licence decisions is in
`docs/research/` (`reseller-servers.md`, `n8n-licence-two-modes.md`); the YouTube egress research behind
ADR-097 is `youtube-egress-options.md`, and the live-status load study behind ADR-091 is
`live-statuses-load.md`.

The owner reads Arabic: report to him in simple Egyptian Arabic. Code, identifiers and the
project's docs stay in English unless a file is already Arabic.

The block below is written by the lean-ctx tool and applies only where its MCP server is
configured; without it, use your tool's own read, search and edit.

<!-- lean-ctx -->
## lean-ctx

lean-ctx is active — the MCP tools replace native equivalents.
Full rules: LEAN-CTX.md (open on demand — do not auto-load).
<!-- /lean-ctx -->
