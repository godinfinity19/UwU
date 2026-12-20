# Implementation sequence and acceptance tests

**Read this as a queue of reviewable work.** Reconcile the current branch, keep the team's current focus where compatible, then pick the first unfinished dependency. One business behavior per review. Each step includes tests, observability, rollback and memory updates. A local implementation is never authorization for a paid order, customer contact, live publishing, database change, destructive operation or production rollout.

## Working sequence

| Slice | Implement and demonstrate | Exit proof | Rollback |
|---|---|---|---|
| 0A · Reconcile | Read current rules and active work. Compare SHA, dirty paths, pending migrations, decisions, owners, gates and feature flags to [evidence](06-EVIDENCE.md). Record accepted, already built, superseded, proposed, blocked | Branch-specific delta and conflict questions linked to code. No duplicate project or allocation | Retain handoff as advisory |
| 0B · Memory | Review the [merge blocks](03-PROJECT-MEMORY.md), install missing approved [skills](04-SKILLS.md) in the existing system, fix Rust coverage in the graph freshness tests | A fresh session discovers the right skills, sees stale Rust, runs a targeted query and reports the result. No profile-wide bypass | Revert only scoped additions. Restore prior pins |
| 1A · Fair work | Characterize the watcher, due query and publication planner. Fix one demonstrated starvation case first. Preserve product semantics | See fixtures below. No hidden loss after a window boundary | Gate new selector, disable after comparison and reconcile by durable intent |
| 1B · Fencing | Add monotonic claim version to the existing job path where absent. Protect renewal, error, completion and next step. Introduce publication intent reconciliation before touching external execution | Worker A cannot overwrite worker B after expiry. Uncertain provider acceptance cannot duplicate a publish | Pause the lane, preserve receipts and reconcile. Never restore an unfenced writer against new leases |
| 2 · Product boundary | Match pages, catalog state and real rights. Introduce server-scoped view policies and grant/slot mapping using one product and one bundle | An entitled user reaches real setup, a second product reuses the paid slot, the managed engine stays private in every transport | Hide new product surface by flag. Preserve current connected engine flows |
| 3 · Commercial dry run | Simulated verified checkout, grant calculation, allocation reservation, one durable desired command and operator-visible state. No live provider calls | Concurrent delivery, refund, replay, payment reversal and reorder tests. No purchase from a UI redirect | Disable intake. Reconcile committed facts. No automatic provider cancellation |
| 4 · OVH company pilot | Record today's Worker bindings. Build a reproducible artifact, deploy only to an approved isolated pilot, replay sanitized inputs. Redis behind a flag on OVH. Supabase unchanged for this comparison | Read parity, internal route denial, cost, reconnect, failover and recovery report. Shadow has no mutating credentials | Route reads back. Disable Redis. Keep previous writer and old artifacts available |
| 5 · Rust Ops | Typed desired state, dry-run provider, adapter conformance, idempotent planner, audit, retry caps, fencing, drift and latency measures | Two controllers converge without two mutations. Lost acknowledgement enters reconciliation. Old generation denied | Halt consumption and inspect outstanding intents. Keep provider writer singular |
| 6 · Rust Agent | Fixture host, single-use enrollment, signed releases, allowlisted operations, bounded journal, local checks, staged upgrades, revoked identities | Reboot mid-install resumes safely. Bad artifact and wrong tenant fail. Desired state survives loss of local journal | Stop rollout. Pin previous healthy signed version. Never downgrade past a security floor |
| 7 · Managed Long to Shorts | Template package, safe configuration, existing pipeline, local media, remote capabilities, progress and publish receipts via test doubles | One synthetic video progresses to intended drafts and simulated destinations, status reconnects, no duplicate effect | Revert release pin. Isolate failing installation and conserve receipts |
| 8 · Vault continuity | Separate usage identity from management. Bind function versions, budgets, retry semantics and revocation. Add one narrow capability without relocating existing authorized craft | Replayed invocation settles once. A revoked agent fails. A paid standalone client can use only the permitted function | Disable new version, retain settlement and product-independent grant |
| 9 · Handoff and reset | Confirm rights and owner decision first. Rehearse a disposable fixture, sanitized portable export, authority switch, uncertain states, independent usage, then recovery | All cases in the handoff matrix, tested restore, fresh identities. No inherited company instance under ADR-080 | Hold server in review. Before irreversible work allow controlled cancel. After reimage recover from trusted export only |
| 10 · Builder | Declarative draft, validation, simulated run, bound approval, template tests. Customer n8n authoring target remains license-gated | UI, API and AI paths share the same policy. Changed input invalidates approval. Unauthorized targets cannot deploy | Disable authoring and new deploys. Retain approved previously running releases |
| 11 · Cutover | Explicitly approve each migration, move one runtime responsibility at a time, then canary a consenting internal organization. Broader rollout only after observation | Single writer demonstrated, rollback rehearsed, cost delta, owner sign-off, actual support and licensing conditions | Drain approved scope, advance epoch, reconcile external effects and return responsibility to known-good writer |
| 12 · Optional data move | Decide on PostgreSQL location from measured costs. Test backup restoration and role isolation before a separate cutover | External restore proof, authentication parity, rollback data reconciliation and acceptable recovery times | Before writes route back. After new writes freeze and reconcile first. Never point back to stale state |

If a feature already exists, prove it and skip rebuilding it. Do not force the above numbering onto the repository's issue or ADR scheme. Work on unaffected slices while decisions are outstanding. Preserve review pauses required by local project rules.

## Earliest pull requests

**PR A — proof that Rust cannot slip past the graph gate.** Open `scripts/graph-stamp.mjs`, its tests and the exact callers. Reproduce a change to only `agent/src/main.rs` on a temporary fixture. Add a failing case first. Include Rust when the installed extractor proves coverage. Assert unchanged behavior for docs-only commits, mixed diffs, renames and removals. Check real Graphify behavior for generated manifests, ignored directories and current extensions. Treat unsupported configuration changes as direct contract review. Never fake graph timestamps. Keep this change independent of provisioning.

A reproduction for the existing named export follows. Use the current test harness and reuse existing import names. The reviewed filter returns an empty array for a Rust-only input. A separate local graph probe indexed both the original and renamed Rust function.

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { graphedFiles } from './graph-stamp.mjs'

test('a Rust-only edit invalidates the code graph', () => {
  assert.deepEqual(graphedFiles(['runtime/agent/src/main.rs']), ['runtime/agent/src/main.rs'])
})
```

**PR B — service past the first 200.** Begin at `app/src/lib/automation/watch.test.ts` and observe the actual interface. A static database with 201 enabled automations across differently sized tenants must eventually service the last tenant. Exercise 1,001 entries, concurrent ticks, equal due times, a new insertion and deletion at the cursor. Assert a bound derived from eligible population, batch size and tick interval for a static fixture. Where the current implementation fails, choose a persisted, ordered cursor with wraparound or a fair due selector. Advance only past accounted work. Avoid offset paging on a mutable queue and a sequential query per row where one scoped batch suffices. Keep external source API budgets independent.

**PR C — bounded scheduling and stale claims.** Using existing tests as a contract, add 25 due-but-leased jobs before one eligible job. Filter completed and held rows before taking a stable ordered page. Check the interaction of a 10-video candidate window with already processed items. Preserve the newest item at activation, the existing no-historical-backfill rule and deduplication. Test the last eligible source beyond the pending-read cap. A legible SQL claim may be better than a new distributed lock. Run two transactions on the existing SQL harness. A reads, holds, stalls. B reclaims and completes. A's completion, retry and cancellation must affect zero rows. Use a database clock and consistent ownership predicates. Classify ambiguous external sends separately.

**PR D — prove the managed boundary before building a checkout.** Create a managed fixture and a customer-connected fixture in the same organization plus a foreign organization. Assert that user-visible DTOs, server actions, direct database API, realtime events, engine graph viewer, logs, errors and history hide managed details. Confirm BYO access still follows role checks. Do not use a client-side filter over secrets delivered to the browser.

## Contract and failure matrix

| Test | Stimulus | Required evidence |
|---|---|---|
| C01 | 50 copies of one verified event, out-of-order status sequence, replay after restart | One paid slot, one effective grant, one order intent, no double charge |
| C02 | Existing VPS plus a second product, then cancel only one overlapping grant | One allocation, remaining product and valid Vault grants untouched |
| C03 | Provider accepts create or reinstall, then response disappears | Durable uncertain state, external correlation or operator review, no blind resubmission |
| C04 | Outbox write fails, broker unavailable, duplicate deliveries, reordered progress | Atomic state and durable intent, bounded recovery, terminal state never regresses |
| C05 | Two tenants guess each other's IDs on all read/write/live paths and cache keys | Denied at authorization and storage boundaries, no bytes disclosed, no existence leak |
| C06 | Expired/revoked agent, wrong digest, wrong org, clock drift, old approval | Rejected with no privileged command, old identities cannot re-enroll |
| C07 | Redis cold, full, restarted, unreachable, slow or returning malformed values | Bounded degradation, primary store protected by concurrency caps, correct permissions and no lost jobs |
| C08 | One large organization crowds the due list, one idle, one slow destination | Maximum wait and per-tenant fairness reported. Health and other tenants still progress |
| C09 | Duplicate Vault request, quota exhausted, partial model reply, provider timeout | Single settlement per intent or explicit pending reconciliation. No silent cost increase |
| C10 | Restart during encoding, low disk, excessively large or corrupt input | Cleanup of owned scratch only, bounded retry, honest user state, adequate disk reserve |
| C11 | Socket reconnect plus delayed event for older generation | Fresh sanitized snapshot, ordered deltas, stale events rejected |
| C12 | Cross-tenant AI reference, arbitrary egress, excessive fan-out, plan edited after approval | Denied before execution. Sandbox generates zero billable/external effects |
| C13 | Restore backup into a clean isolated target | Verify rows, roles, tenant denial, recovery window, blob references and key recovery without live credentials |
| C14 | One published receipt exists, next attempt loses the provider response | No duplicate intentional publish. Reconcile provider state or mark for review |
| C15 | A migration attempts unsafe change on populated schema | Old reader and old writer compatibility checked, no deploy before required schema verification |

<a id="portable"></a>
## Handoff drill and portable product

- **Before Root.** Test concurrent owners, duplicate clicks, stale confirmation, ownership change, a pending agent update and a provider console shortcut. Close admission before granting access. Record the exact server, affected installations, export digest, confirmation expiry, revocation evidence, actor and transition ID. Never log secret values.
- **During drain.** Distinguish drafts, central delayed sends, remotely accepted schedules, currently processing uploads and unknown requests. Cancel at provider only when requested and confirmed. Show any remaining external schedules. A stopped local scheduler does not cancel an accepted remote post.
- **Export.** Generate a permission-filtered, versioned package from a trusted release. Include instructions, checksums, required dependencies, settings template, cursor and receipt summary, importable workflow only where allowed, local schedule adapter, runbook and list of missing capabilities. Exclude internal endpoints, secrets, live passes, execution history, proprietary code, OAuth tokens and support keys. Offer separate authorized media export.
- **Independence.** On a clean customer-controlled engine, import and reconnect the customer's own accounts. Block management endpoints. Demonstrate trigger → edit → local render → test destination without the company scheduler or publisher. Permit only separately purchased Vault calls. Turn those off too and verify a precise degraded status. If parity is incomplete, label the specific gaps before offering takeover.
- **After Root.** No management heartbeat, remote updates, recovery commands or support access. Reboot leaves state unchanged. Customer edits remain untouched. Cancelling management does not implicitly terminate hosting or a paid capability.
- **Recovery.** Require fresh, destructive consent and a download decision. Reimage a disposable environment only with explicit authority. Verify loss of previous SSH access, old release denial, clean restore and explicit timeline review before automatic publishing. Do not restore arbitrary scripts or databases from customer Root. Interrupted recovery stays blocked pending reconciliation.
- **Rights.** Require commercial and legal confirmation for the exact hosting, access, builder, workflow redistribution and handoff model. A permitted fixed product and an authoring surface have different boundaries. [n8n FAQ](https://docs.n8n.io/n8n-community-license/community-license/license-faq) and [Contabo reinstall warning](https://help.contabo.com/en/support/solutions/articles/103000271913-how-do-i-reinstall-my-contabo-server-).

## OVH migration and data plan

| Current responsibility | First safe experiment | Evidence before redirecting traffic |
|---|---|---|
| Next.js / API / internal routes | Same source built for a private OVH Node target. Retain Cloudflare for DNS or edge if approved | Routes, sessions, cookies, OAuth redirects, security headers, body limits, streaming and internal endpoint denial match |
| Worker cron + shared queue | One passive planner over sanitized fixtures, current writer still active. Compare emitted intent IDs | No duplicate planner for the same scope. Backlog survives interruption. Dead letter replay cannot repeat an external effect |
| Durable Object rooms | Preserve existing route initially, test OVH per-org live adapter with snapshot recovery | Revocation, multiple tabs, reconnect, slow subscribers and bounded per-tenant memory |
| Rate limits, tunnels and credentials | Preserve working edge controls during transition. Verify native equivalent and identity rotation | No unauthenticated origin, no shared secrets on VPS, no public Redis and no assumption a Worker can reach loopback on OVH |
| Builds | Build once in isolated, unprivileged runner. Reuse existing manual release gates. Pin actions by SHA, lock dependencies and record artifact digest, SBOM and rollback image | No production secrets during pull-request builds, no unrestricted host runtime socket, release artifact tested and reproducible inputs recorded |
| PostgreSQL / Auth / Storage | Keep Supabase while moving the app. Measure region RTT, query plans, connection ceilings, pool behavior and egress | A separate self-host decision covers schema, roles, RLS, auth sessions, callbacks, storage policies, functions, mail, backups, monitoring and upgrades |

For every writer switch, freeze new claims for its scope, drain leases, checkpoint pending and unknown work, advance the writer epoch in the authoritative store, activate one target and reconcile. A shadow must never email, order, charge, upload or publish. Rollback repeats the same procedure with another epoch. DNS alone cannot fence writers.

Use the existing SQL test harness and baseline, apply proposed migrations on populated state in order and twice where the project requires. Verify maximum inputs, role grants, direct API denial and indexes. Expand → dual-compatible reader → bounded backfill with checkpoints → switch one writer → verify → retire old columns later. Failed reads stop dependent writes. Never use production for a missing development database. [ADR-102](06-EVIDENCE.md#repo).

## Performance, operations and cost

**A small OVH node is a pilot hypothesis.** On the discussed 6 vCPU / 12 GB / 100 GB machine with external Supabase, a starting load-test budget is 3 GB web/API, 1 GB Ops/gateway, 512 MB Redis data plus process overhead, 1 GB proxy/observability and 2 GB OS headroom. Leave the balance free for RSS spikes, staging and filesystem cache. Measure RSS, CPU steal, event-loop lag, I/O wait and disk fill. Enforce service caps with headroom. Keep GPU, media and untrusted builds off this host. Run test n8n on an isolated development machine. No claim of high availability on one server.

Start Redis with a private listener and least-privilege ACL, bounded client pool, explicit memory ceiling, object size limit, TTL with jitter, a measured eviction policy for disposable data, cache-aside and per-key single-flight. First candidate is an expensive repeated safe summary, never a hard-coded catalog constant. Include tenant, visibility scope, schema and data revision in keys. Authorize first. Invalidate after commit. A cache miss uses bounded primary capacity and sheds low-priority work under overload. A Redis outage cannot grant permission, disable metering or expose a stale privileged view. Stop caching a workload that costs more than its saved reads.

| Measure before and after | Decision |
|---|---|
| API p50/p95/p99 by route, timeouts, DB time and statements per request, egress bytes per page | Prefer projections, batching, keyset pagination or a suitable index before another server |
| Queue oldest eligible age, claim conflicts, replay count, tenant wait distribution, externally ambiguous work | Fix starvation and backpressure before increasing worker count |
| Redis hit rate, latency, RSS, evictions, rejected writes, pool waits and DB reads avoided | Compare disabled, Redis, optional Redix under identical CPU and RAM limits |
| Media bytes read versus delivered, encode count, cost per completed clip, disk high watermark | Use true range serving and local data paths where allowed. Keep one encode where current craft permits |
| GPU queue delay, tokens or media duration, throughput and cost per completed request | Simulate the actual mix. 1,000 accounts is not a concurrency or GPU capacity guarantee |
| Restore time, data loss window, credential rotation, failed deploy recovery | Agree recovery objectives with the owner before promising availability |

Replay synthetic small, normal and burst tenants, then sustained skew, dependency failure and recovery. Separate cache-cold from warm results. Use the same dataset, version, geography and duration. Store anonymized evidence and a baseline. Initial proposal for a canary is zero duplicate external effects, zero cross-tenant disclosure and zero unexpected charges. Pause for any such failure. Set numerical latency and spend budgets against the measured baseline and business promise before promotion.

**Monthly delta model** in USD, with the same accounting period and tax basis.

```text
savings = avoidable current fixed fees + avoidable usage
        - incremental OVH cost - backup/storage - monitoring
        - remaining additional network costs - licenses
        - additional operator hours × agreed hourly cost
break_even_months = one_time_move_cost / savings  when savings > 0
customer_margin = recognized plan revenue - Contabo slot share
                - measured Vault/GPU - storage/network - payment fees
                - applicable licenses and support reserve
```

Owner-reported Cloudflare base is $5/month. If the account stays paid, the avoided base is $0. Supabase Free avoided fixed cost is $0. A future $25 plan is an alternative scenario, not present savings. Replacing both hypothetical paid base plans would avoid at most $30 in those base lines alone before replacement costs. Keep user-supplied egress guesses out of the calculation until invoices identify the service, unit and tier. Compare pilot cost and fully loaded replacement separately. Count each customer VPS only once across a bundle.

<a id="estimates"></a>
## Planning ranges and stop conditions

Assume one experienced engineer with an AI assistant, working fixtures, no major unreconciled branch conflicts and no provider waiting time. These are rough engineering days for incremental work, not promises or measured velocity.

| Scope | Planning range |
|---|---|
| Reconcile, graph test and one isolated failing product test | 1–2 days |
| Scheduling/fencing and managed access boundary | 3–7 days |
| Entitlements, mock payment, allocation and first control-plane path | 4–8 days |
| OVH pilot, Redis experiment and rollback rehearsal | 3–7 days |
| Ops, agent, signed installation and one private managed product | 8–18 days |
| Vault rights, portable edition, Root transition and tested recovery | 7–16 days |
| Constrained Builder prototype plus approved target integration | 5–12 days |
| Production reliability, failure drills and canary | 4–10 days |

Re-estimate after the first two days using tests actually run and work already present. Provider support, written licensing, legal review, payment onboarding, GPU work, a new native engine and a full Supabase exit are separate dependencies. A one-day result can prove a narrow path. It cannot establish safe production handoff.

## Completion packet for each slice

Provide the owner a short Egyptian Arabic summary with behavior, actual files, decisions and conflicts, graph evidence, tests run and skipped, observed numbers, cost delta or unknown, rollback and next safe step. Keep technical records in the project's language. Use the existing task and session memory gates. No deployment from this document.
