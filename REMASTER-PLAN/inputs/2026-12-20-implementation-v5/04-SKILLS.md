# Skills and knowledge routing

**Goal** — make the relevant expertise available on every request, at a predictable context cost. Keep the short policy and index resident. Load the actual instructions of every matching skill before acting. Verify behavior in a clean session. The [source manifest](skills-registry.json) contains the 30 checked upstream skill names, exact source paths, full commit IDs, provenance links and six project-specific skills. A checked name and revision prove identity only. They do not prove safety, compatibility, active installation or superiority over a local skill.

## Installation order for the branch owner

1. Inspect CLAUDE.md §15, ADR-085, ADR-092, ADR-124, ADR-160, the actual active host, private marketplace, project skill roots and prior project memory. Use the organization's approved channel first. Keep existing local versions when they satisfy the need. Do not silently relax marketplace restrictions. Distinguish Claude Desktop, Claude Code, Codex and OpenCode discovery paths.
2. Inventory installed **IDs, revision, source, scope, trigger and duplicate names**. Compare with the candidate registry. If the local index uses aliases, record them. Do not install two copies of Matt's pack. Preserve existing user-invoked skills and the UI set. Do not enable legacy batch tooling.
3. Inspect the exact source directory, including references, scripts, hooks, dependencies, licenses, provenance and update policy. Reject instructions that override project decisions, disclose data, expand permissions, spend money, auto-publish or run unsafe downloads. Pin an approved revision. Use the project’s private marketplace or review process. Keep attribution and redistribution terms intact.
4. Install missing, approved, relevant skills using the current project channel. Review the six bundled modules against existing house skills and merge overlapping behavior. Keep the canonical project source in `.agents/skills/` where the live convention permits. Avoid accidentally enabling duplicate scanners. Perform tool, plugin, hook and constitution updates together at a session boundary. Re-open a clean session, verify discovery and routing with a harmless task. Record exactly what was installed, reused, refused, deferred or failed.
5. Maintain a small approved lock record in the current project convention with ID, intended scope, approved source, immutable revision, license, review date, trigger, supported clients and rollback. Update deliberately after reading the diff and rerunning test cases. No auto-updates or background hooks that fight current tooling.

## Always-on principles and on-demand depth

The following index is ready to merge into the project’s routing documentation. Apply Matt’s principles continuously in engineering work. For each request consult all relevant instructions before planning. If a skill requires explicit invocation, respect that rule and use it only when requested. Do not run publication, deployment, email, API calls, background services or external writes on the authority of a skill.

| Area | Load or preserve | Use and source |
|---|---|---|
| Every request | `uwu-project-memory`, `graphify` | Resolve project memory and affected code first. [Graphify](https://github.com/Graphify-Labs/graphify/tree/05849b4d4fca94a4cba8b70501346720246106ed) |
| Non-trivial decisions and design | `grilling`, `grill-with-docs`, `domain-modeling`, `codebase-design`, `improve-codebase-architecture` | Use the applicable grilling variant. Resolve questions from the repo first, ask material conflicts, maintain shared language, find hidden coupling and deepen modules. [Matt Pocock](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb) |
| Feature or repair | `tdd`, `codebase-design`, `diagnosing-bugs` when a failure exists | Red → green → refactor one behavior through a public seam. Prove the cause with a reproduction. Use `code-review` before review or merge. [Matt Pocock](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb) |
| Owner-directed planning | `handoff`, `to-spec`, `to-tickets` | Only when requested. Preserve the local tracker and permission rules. Preserve existing `triage`, `wayfinder`, `implement` and other active skills |
| API, webhooks, external contracts | `uwu-api-contracts`, existing `claude-api-design` for the Claude API | Server authorization, schema and error contract, cost budget, compatibility. [OpenAPI](https://spec.openapis.org/oas/latest.html) and [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) |
| PostgreSQL, Supabase | `supabase`, `supabase-postgres-best-practices`, `uwu-data-jobs` | SQL plans, indexes, role grants, isolation, pool budget and migration rehearsal. Use Supabase-specific guidance only for its own products. [Supabase](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7) |
| Redis | `redis-core`, `redis-connections`, `redis-security`, `redis-observability`, `uwu-data-jobs` | Memory limits, connection pooling, ACL, visibility and failure tests. [Redis](https://github.com/redis/agent-skills/tree/74708dab4b3f81a9845803c3f642a4f7d443af69) |
| Rust and runtime operations | `uwu-ops-handoff`, `uwu-build-linux`, `rust-best-practices` | Ownership, bounded async execution, safe lifecycle and reconciliation. [Apollo GraphQL Rust handbook skill](https://github.com/apollographql/skills/tree/7bb6475737811c4e20d6cee177d582b091ad44e0) is community guidance for Rust. Verify with [the Rust book](https://doc.rust-lang.org/book/) |
| Ubuntu, OVH and Contabo | `uwu-build-linux`, `uwu-ops-handoff` | Least privilege, service health, resource budgets and separate provider lifecycle. [Ubuntu Server](https://documentation.ubuntu.com/server/how-to/security/) and [Contabo](https://api.contabo.com/) |
| CI/CD and builds | `github-actions-efficiency`, `create-github-action-workflow-specification`, `uwu-build-linux` | Use specification authoring for pipeline design only. Pin inputs, measure CI minutes, test the actual release artifact. [GitHub Awesome Copilot collection](https://github.com/github/awesome-copilot/tree/ccf3a00b8ff9e1f885aa0b6d6599d04ec11d226b) |
| Product, media and Vault | `uwu-product-runtime`, appropriate API/data and runtime skills | Signed packages, actual stage contracts, privacy, portable exports, activation rights |
| n8n product graphs | `uwu-product-runtime`, `n8n-workflow-patterns`, `n8n-validation-expert`, `n8n-error-handling`, `n8n-binary-and-data` | [Community n8n skills](https://github.com/czlonkowski/n8n-skills/tree/f370a6c7085e52ed9749c53820ff495584ecfbf2) require review and current documentation. Avoid installing optional MCP dependencies by default. No company orchestration |
| Dashboard and rendering | `vercel-react-best-practices`, `vercel-composition-patterns`, `webapp-testing` plus existing `emil-design-eng`, `frontend-ui-engineering`, `frontend-design`, `impeccable` | Verify authenticated states and the actual shipped UI. [Vercel](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) and [Anthropic](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0) |
| Recall and skill discovery | `mem-search` when approved, `find-skills` when capability is missing | [Claude-Mem](https://github.com/thedotmack/claude-mem/tree/da35066b419c84d7519e4f3b8218e1d189e4806e) is a plugin with a worker. [Vercel skills CLI](https://github.com/vercel-labs/skills/tree/97dc068369c333513f644050f39315cb745d73d4) helps discover candidates. Neither replaces tracked decisions |

The installed Redis collection may be named `redis-development`. Its checked top-level skill sources are the individual IDs shown here. Do not assume an older directory alias exists. For Matt's skills, the [directory](https://skills.sh/mattpocock/skills) is useful for discovery. Popularity is not an admission test. The narrower publisher-owned database skills and project-specific policies cover the actual decisions.

## Included project skills

- [uwu-project-memory](skills/uwu-project-memory/SKILL.md) — Use when starting or resuming work on UwUMat9, switching tasks, routing project skills, reporting Graphify findings or reconciling a decision with the active branch.
- [uwu-api-contracts](skills/uwu-api-contracts/SKILL.md) — Apply to UwUMat9 TypeScript API routes, server actions, webhooks, socket events, payment intake and TypeScript to Rust wire contracts.
- [uwu-data-jobs](skills/uwu-data-jobs/SKILL.md) — Apply to UwUMat9 PostgreSQL, Supabase queries or RLS, cache usage, durable scheduling, payment and publication receipts, fairness and worker retries.
- [uwu-ops-handoff](skills/uwu-ops-handoff/SKILL.md) — Use for UwUMat9 Contabo allocations, Rust Ops, host enrollment, managed versus customer Root transitions, clean reset, server reconciliation and provider costs.
- [uwu-product-runtime](skills/uwu-product-runtime/SKILL.md) — Use for UwUMat9 packaged automation, Long to Shorts, n8n product workflows, media engines, Vault Function and customer AI Builder plans.
- [uwu-build-linux](skills/uwu-build-linux/SKILL.md) — Use for UwUMat9 OVH Ubuntu hosts, release artifacts, Linux service boundaries, CI pipelines, Rust builds, telemetry, migration cutovers and rollback drills.

## Offline selection tool

Run from this extracted package. Requires Node.js. The tool reads this package and an optional local JSON array of currently discovered IDs. It runs no Git, shell or network actions. It writes nothing. Its output is a shortlist and optional **printed** staging commands. It cannot discover a private marketplace by itself. It cannot certify code review or skill activation.

```sh
node tools/skill-plan.mjs --self-test
node tools/skill-plan.mjs --help
node tools/skill-plan.mjs design feature api data supabase redis review
node tools/skill-plan.mjs fix ops rust pipeline review
node tools/skill-plan.mjs product n8n ui
node tools/skill-plan.mjs --all
```

With your own inventory file containing, for example, `["graphify","tdd","codebase-design"]`, run the following commands.

```sh
node tools/skill-plan.mjs feature data redis --inventory installed.json
node tools/skill-plan.mjs feature data redis --inventory installed.json --commands
```

The commands use exact upstream skill paths and 40-character pins. Inspect them. A line that starts with `#` refers to a bundled skill or a separate tool channel. To stage the vetted upstream candidates, run only the applicable printed commands in a new isolated review folder outside every active project and automatic discovery path. Never pipe generated commands to a shell. Review the staged files before importing them into the approved private catalog. When a local install is authorized outside that catalog, choose the explicit approved client and project scope at installation time. Do not install globally as a fallback. If the installed CLI lacks the feature, use the approved private importer with the same source commit and exact folder. [GitHub CLI manual](https://cli.github.com/manual/gh_skill_install).

```sh
gh skill install --help
gh skill install supabase/agent-skills skills/supabase-postgres-best-practices/SKILL.md --pin c9be0e931b7930f7d02126d04774d904c381e7d7 --dir ./uwu-skill-review
```

The example stages one skill for review. It is not an instruction to install duplicate packages. Do not use `--force` or installer-wide `--all`. Keep review paths out of the app's runtime artifact and Git history. The CLI's staging syntax was checked against local help. This package did not execute remote installations.

### Graphify

Verify `graphify --version` and location first. If absent, provision the reviewed [graphifyy Python package](https://github.com/Graphify-Labs/graphify) in a dedicated tool environment at a compatible exact version. The review used `0.9.31`. Do not infer the package name from the executable. Audit the repository's existing hook and ignore policies. Do not overwrite pre-commit, pre-push or CLAUDE.md through a generic bootstrap. Follow [the graph protocol](03-PROJECT-MEMORY.md). A deterministic code graph can contain zero hyperedges. Report that directly.

### Claude-Mem

Check support for the actual client and approved private distribution. The [upstream Claude Code installation](https://github.com/thedotmack/claude-mem/blob/main/docs/public/installation.mdx) configures hooks and a worker. A standalone npm SDK install does not register the plugin. If already active, verify correct project scoping, redaction, retention, retrieval limits, processor and charges first. Disable cloud sync or external processing unless specifically approved. A local database does not guarantee local model inference. Require an effective exclusion policy before collecting transcripts. If the approved channel cannot provide those controls, keep recall in project files and report the unresolved privacy or cost decision.

For an environment whose approved policy explicitly permits this marketplace, upstream Claude Code uses the following interactive commands. They change plugin configuration and are not part of this package's test.

```text
/plugin marketplace add thedotmack/claude-mem
/plugin install claude-mem
```

Restart as required. Test a harmless project-scoped fact, find it by search, inspect its timeline, fetch only the needed observation, then verify a different project does not retrieve it. No credentials, customer data or private logs. A recalled statement is a pointer to verify.

## Fresh-session acceptance examples

| Harmless request | Expected behavior |
|---|---|
| Explain why an enabled automation might wait behind 200 others | Graph query and test reference, task-specific bug diagnosis, data skill and selection semantics. No infrastructure change |
| Design a Rust handoff with Contabo | Owner decision check, Rust and lifecycle guidance, server-wide boundaries, provider uncertainty, no actual reinstall |
| Change a Supabase RPC used by a dashboard | SQL harness and RLS coverage plus API, UI and existing design guidance as applicable |
| Fix an n8n node in Long to Shorts | Product skill, actual workflow test and n8n guidance. Do not grant infrastructure access |
| Summarize previous owner decisions | Bounded project-scoped recall if enabled, then primary decision and current branch check |
| Review the GitHub Actions cost of a media build | Existing manual flow, artifact provenance and measured cost. No new paid runner or automatic deploy |

Record the real resolved ID, one applied rule, evidence and any gap. If the host cannot auto-load this index, put the pointer in its approved project instruction entry point and test again. Do not promise persistent behavior before the next clean-session check passes.
