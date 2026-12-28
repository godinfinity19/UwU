# Project skills: Matt Pocock's engineering pack (ADR-174)

These 17 skills are a verbatim copy of the `engineering-principles` plugin of the private marketplace
`godinfinity19/uwumat9-claude-plugins`, commit `80b33a40d873e480248d240fc535dbded7e350d8` (2026-10-26). That plugin
packages [mattpocock/skills](https://github.com/mattpocock/skills), MIT licence (`LICENSE-mattpocock-skills`, kept
whole).

**Why they are here:** Claude Code discovers `.claude/skills/` on every machine and in cloud sessions. So an agent on
any account, a teammate's included, has them without installing anything. The owner's order of 2026-12-20 makes them
mandatory before every step (`CLAUDE.md` §15).

**Rules:**
- **Do not edit them here.** An update is a deliberate copy of a newer marketplace commit, recorded in this file.
- The house skills stay in `.agents/skills/` (ADR-092).
- On the owner's machine these skills also come as a plugin, so the listing shows them twice. That is expected.

# Upstream skills added on 2026-12-20 (ADR-175)

44 skills copied verbatim from pinned commits, reviewed 2026-12-20 (folder contents, scripts, licence, and any
line that would override a project rule). The owner's order of that day: install the best skills for
infrastructure, multi-tenancy, code architecture, EDA, CQRS, hexagonal, data and resilience, distributed systems,
security and operations, control plane versus data plane, managed infrastructure and CI/CD, plus the V5 package's
registry, with no cap. The routing (which skill for which work) is `CLAUDE.md` §15; this file is the lock record.

**House rules win over every skill here.** Known conflicts, read before using the skill:
- `supabase` says to change a schema with `execute_sql` and no migration history. Here a schema change is a
  migration rehearsed on a real Postgres (`CLAUDE.md`), and production is the owner's word.
- The four `n8n-*` skills assume editing a live workflow through an n8n MCP. Here the workflow changes only in
  `n8n-workflow.json`, held by the contract test and installed by `install.sh` (ADR-164).
- `differential-review` may hand a phase to a plugin subagent. Here it runs inline: no subagents (ADR-176).
- `github-actions-templates` and `deployment-pipeline-design` describe automatic deploys. Here any GitHub Action,
  and every deploy, needs the owner's word for that run.
- `vercel-react-best-practices` (`rendering-hydration-suppress-warning`) quiets a date that differs between server and
  browser with `suppressHydrationWarning`. Here such a value is drawn once React has taken the page over
  (`useOwnClock`, `useTakenOver`): the attribute leaves the server's words on the screen (ADR-244).

**Refused:** `rust-review` (trailofbits; it only works through three plugin subagents) and
`supply-chain-risk-auditor` (runs network collectors with its own Python lockfile; a new tool needs its own
review). **Deferred:** `mem-search` (Claude-Mem runs a worker and hooks that read transcripts; a privacy and cost
decision for the owner) and `graphify` as a skill (the tool is installed and its protocol is in `CLAUDE.md` §0).
`anthropic-batch` in `.agents/skills/` stays off (ADR-160). **Left out of a skill:** `n8n-binary-and-data/AGENT_TOOL_BINARY.md` (an n8n AI Agent's tool boundary, which our product does not use; its example file names trip gitleaks' `generic-api-key`, and this repository's ignore list holds one fingerprint by rule). The skill's own links to it lead nowhere.

**The six house skills of the V5 package** (`uwu-api-contracts`, `uwu-build-linux`, `uwu-data-jobs`,
`uwu-ops-handoff`, `uwu-product-runtime`, `uwu-project-memory`) live in `.agents/skills/` (ADR-092) and are linked
here so Claude Code finds them; change the source, never the link.

**The four design skills (ADR-179, 2026-12-20).** `emil-design-eng`, `frontend-design`, `frontend-ui-engineering` and
`impeccable` were on the owner's machine only (ADR-124), so a cloud thread doing UI work could not load what
`CLAUDE.md` §15 told it to. They are copied here verbatim from the pinned commits below. **Left out:**
`impeccable/scripts/` (1.8 MB: a launcher that downloads a platform binary with `curl` and checks it against its own
checksum file, plus a live-browser bundle). A tool that fetches and runs a binary needs its own review, as
`supply-chain-risk-auditor` did; the skill's own "Launcher unavailable" path applies: read `DESIGN.md` and the design
contract in `CLAUDE.md` directly. **Conflicts:** `impeccable`'s critique and motion review spawn subagents; here they
run inline in order, the skill's degraded path (ADR-176), and its `PRODUCT.md`/`DESIGN.md` defer to the Liquid Glass
contract in `CLAUDE.md`, which wins.

**Every commit names its skills (ADR-179).** A trailer line `Skills: tdd, rust-best-practices` in each commit message;
`scripts/skill-gate.mjs`, run by `memory-check` before every push, refuses a commit on the branch with no trailer, a
name that is not a folder here, or a change whose kind needs a skill it does not name (the rules are `SKILL_RULES`
in that file).

**Update:** copy a newer commit deliberately after reading its diff, and change its row. Rollback: `git revert` of
the commit that added it.

| Skill | Source at the pinned commit | Commit | Licence |
|---|---|---|---|
| `api-design-principles` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `architecture-decision-records` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `architecture-patterns` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `cargo-fuzz` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `cqrs-implementation` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `create-github-action-workflow-specification` | [github/awesome-copilot](https://github.com/github/awesome-copilot/tree/ccf3a00b8ff9e1f885aa0b6d6599d04ec11d226b) | `ccf3a00b8ff9` | MIT |
| `deployment-pipeline-design` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `differential-review` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `distributed-tracing` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `emil-design-eng` | [emilkowalski/skills](https://github.com/emilkowalski/skills/tree/82d613b20ae1ef6e8c1951232d8f8edabf784f95) | `82d613b20ae1` | MIT |
| `event-store-design` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `find-skills` | [vercel-labs/skills](https://github.com/vercel-labs/skills/tree/97dc068369c333513f644050f39315cb745d73d4) | `97dc068369c3` | MIT |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0) | `c82f95bc9d46` | Apache-2.0 (LICENSE.txt in the folder) |
| `frontend-ui-engineering` | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/6d9652ef3c1d10676d2bd61284e66c86cd3c6b41) | `6d9652ef3c1d` | MIT |
| `github-actions-efficiency` | [github/awesome-copilot](https://github.com/github/awesome-copilot/tree/ccf3a00b8ff9e1f885aa0b6d6599d04ec11d226b) | `ccf3a00b8ff9` | MIT |
| `github-actions-templates` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f) (`.claude/skills/impeccable`, without `scripts/`) | `ba1ff6f68a9f` | Apache-2.0 (`NOTICE-pbakaus-impeccable.md` kept) |
| `incident-runbook-templates` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `microservices-patterns` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `mutation-testing` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `n8n-binary-and-data` | [czlonkowski/n8n-skills](https://github.com/czlonkowski/n8n-skills/tree/f370a6c7085e52ed9749c53820ff495584ecfbf2) | `f370a6c7085e` | MIT |
| `n8n-error-handling` | [czlonkowski/n8n-skills](https://github.com/czlonkowski/n8n-skills/tree/f370a6c7085e52ed9749c53820ff495584ecfbf2) | `f370a6c7085e` | MIT |
| `n8n-validation-expert` | [czlonkowski/n8n-skills](https://github.com/czlonkowski/n8n-skills/tree/f370a6c7085e52ed9749c53820ff495584ecfbf2) | `f370a6c7085e` | MIT |
| `n8n-workflow-patterns` | [czlonkowski/n8n-skills](https://github.com/czlonkowski/n8n-skills/tree/f370a6c7085e52ed9749c53820ff495584ecfbf2) | `f370a6c7085e` | MIT |
| `postgresql-table-design` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `postmortem-writing` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `projection-patterns` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `property-based-testing` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `python-resilience` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `redis-connections` | [redis/agent-skills](https://github.com/redis/agent-skills/tree/74708dab4b3f81a9845803c3f642a4f7d443af69) | `74708dab4b3f` | MIT |
| `redis-core` | [redis/agent-skills](https://github.com/redis/agent-skills/tree/74708dab4b3f81a9845803c3f642a4f7d443af69) | `74708dab4b3f` | MIT |
| `redis-observability` | [redis/agent-skills](https://github.com/redis/agent-skills/tree/74708dab4b3f81a9845803c3f642a4f7d443af69) | `74708dab4b3f` | MIT |
| `redis-security` | [redis/agent-skills](https://github.com/redis/agent-skills/tree/74708dab4b3f81a9845803c3f642a4f7d443af69) | `74708dab4b3f` | MIT |
| `rust-async-patterns` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `rust-best-practices` | [apollographql/skills](https://github.com/apollographql/skills/tree/7bb6475737811c4e20d6cee177d582b091ad44e0) | `7bb647573781` | MIT |
| `saga-orchestration` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `secrets-management` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `security-requirement-extraction` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `semgrep-rule-creator` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `sharp-edges` | [trailofbits/skills](https://github.com/trailofbits/skills/tree/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5) | `c8b882174a4a` | CC-BY-SA-4.0 |
| `slo-implementation` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `stride-analysis-patterns` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `supabase` | [supabase/agent-skills](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7) | `c9be0e931b79` | MIT |
| `supabase-postgres-best-practices` | [supabase/agent-skills](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7) | `c9be0e931b79` | MIT |
| `threat-mitigation-mapping` | [wshobson/agents](https://github.com/wshobson/agents/tree/ec7a90c03fcb6a453bf79e14de611b23d04c1c53) | `ec7a90c03fcb` | MIT |
| `vercel-composition-patterns` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) | `18e8440f8e9e` | MIT (stated in its README and frontmatter; the repo has no LICENSE file) |
| `vercel-react-best-practices` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) | `18e8440f8e9e` | MIT (stated in its README and frontmatter; the repo has no LICENSE file) |
| `webapp-testing` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0) | `c82f95bc9d46` | Apache-2.0 (LICENSE.txt in the folder) |
