# UwUMat9 | Target architecture

**Design input for the branch owner · v5 · 2026-12-20.** Reconcile [source evidence](06-EVIDENCE.md) and any newer local decisions first. A proposed name describes a responsibility. Reuse the repo’s term and implementation where they already exist. [Delivery order](02-DELIVERY.md) determines what to build now.

## 1. Product and ownership

One organization can subscribe to several products, buy a bundle, commission a custom workflow, connect its own engine or build something new through an AI assistant. A managed allocation normally serves several installations on one Contabo VPS. A distinct paid server requires explicit intent. The platform has one product UI per product shared by its audience. The organization's configuration and data stay isolated.

A human uses **Workflows → Long to Shorts → Setup / Processing / History / Publishing / Insights / Settings** as applicable. The shared shell also exposes access, billing, incidents, resources and server lifecycle. Keep the real routes, navigation and product-specific views. A product is much larger than an engine template. Show an actionable next step and the last observed time for a failure or stale view. Never render a fake ready state.

```mermaid
flowchart TB
    U["Customer dashboard · one product experience per product"]
    E["HTTPS edge · current Cloudflare during migration"]
    U --> E
    subgraph CP["Company · OVH target"]
      API["Next.js + TypeScript backend · policies and commands"]
      RD["Redis · bounded disposable cache"]
      Q["PostgreSQL work records · outbox + audit"]
      OPS["Rust Ops · reconcile infrastructure"]
      AD["Single Contabo provider adapter"]
      GW["Agent gateway · authenticate and fence"]
      VF["Vault Function gateway · usage and rights"]
      AI["AI Builder · draft, check, simulate, approve"]
      PUB["Publisher and scheduler · single writer"]
      API --> RD
      API --> Q
      API --> AI
      API --> PUB
      Q --> OPS
      OPS --> AD
      OPS --> GW
      AI -->|"approved plan only"| API
      VF --> Q
    end
    DB[("Canonical PostgreSQL · Supabase initially")]
    E --> API
    Q --> DB
    API --> DB
    PUB --> DB
    AD --> C["Contabo provider API · lifecycle"]
    subgraph VPS["One Contabo VPS · server-wide exclusive states"]
      subgraph M["Managed"]
        A["Rust Agent · pull desired revision, report facts"]
        N["Private product engine · n8n where permitted"]
        F["Media service · FFmpeg and local compute"]
        V["Local Vault Function runtime"]
        A --> N
        A --> V
        N --> F
        N --> V
      end
      subgraph S["Self-managed after handoff"]
        R["Customer Root + customer installation"]
        X["Editable permitted export + customer credentials"]
        R --> X
      end
    end
    C -->|"provision or explicitly approved reimage"| VPS
    A -->|"outbound authenticated session"| GW
    V -->|"limited requests"| VF
    X -->|"optional separate Vault identity"| VF
    VF --> G["Separate model provider or GPU pool"]
    PUB --> P["External platforms · receipts and reconciliation"]
```

The two states in the lower box are alternatives over time. The work records are tables in the canonical database, not another installed PostgreSQL. The diagram shows logical links. The agent opens the management channel. The Rust service sends desired work over that channel, with no general shell interface. No company infrastructure automation runs in n8n.

## 2. Boundaries for the existing codebase

Start with one cohesive TypeScript application, a Rust control process and a Rust agent. Keep the runtime and media service already understood by the team. Introduce a separate process only for a different trust zone, scaling requirement, failure mode or deployment lifecycle. Build dependency rules before moving directories.

| Responsibility | Existing entry point to follow | Decision it owns |
|---|---|---|
| Identity and access | membership, workspace and permission modules | Actor, organization, role, allowed action, server scope. Cross-organization admin stays separate |
| Catalog and product definitions | `lib/templates/{catalog,pages}` and product modules | Product ID, release, settings schema, capabilities, UI, engine support, export policy |
| Commercial policy | current billing surface plus provider port when approved | Verified payment events, subscription lifecycle, bundle grants, quotas, cost reservation |
| Allocation and installation | `lib/hosting/port`, `lib/contabo/adapter` | One allocation per explicit paid slot, multiple installations per server. Product enablement cannot order another machine |
| Operations | new Rust Ops + guarded existing provider adapter | Desired vs observed state, leases, retries, drift, handoff and recovery. One active provider writer |
| Runtime | Rust Agent + existing `lib/engines/port` and media service | Signed package verification, local scheduling limits, safe update, heartbeat and release health |
| Product execution | existing `lib/automation`, `lib/publishing`, product workflow, `lib/live` | Which work is due, run state, editorial flow, publish intent, receipt and customer-facing status |
| Vault Function | new capability boundary beside `lib/engine-model` | Versioned function authorization, input caps, quota reservation, execution, settlement and revocation |
| AI Builder | existing engine registry with a gated authoring module | Draft typed plan, validate, preview, approve the exact revision, deploy to an authorized target |
| Delivery and live views | `app/worker`, adapters for the new runtime, `lib/workspace` | Safe read projections, sockets, egress limits, migrations, build artifacts and rollback |

Use existing domain terminology. Put rules behind a small interface that hides a real invariant. For example `requestHandoff(actor, server, expectedRevision, evidence)` returns a typed result or a retriable job handle. A page, webhook, cron handler and CLI can call it without knowing how a provider reinstall works. Moving the entire repository into a new folder tree has no business value.

**Dependency direction** — routes, server actions, cron and queue adapters → application use cases → domain policy and small ports. Infrastructure implements the ports. Compose at the boundary. Validate incoming data and configuration once at trust boundaries. No SDK clients, database secrets or runtime globals in UI or policy. Keep a single owner of each transition across TypeScript and Rust. Prefer generated wire types plus cross-language golden fixtures to duplicated policies.

### Suggested placement after inspecting the live tree

```text
app/
  src/app/                       existing dashboard, public routes and server actions
  src/lib/
    templates/                   preserve product IDs, definitions and page mapping
    engines/                     keep existing automation port and engine adapters
    workspace/                   authorized product and server read models
    automation/                  due work, claims, run progression
    publishing/                  intent ledger, provider-specific adapters, reconciliation
    hosting/ + contabo/          existing customer hosting boundary and provider adapter
    engine-model/ + secrets/     reuse established model and secret boundaries
    entitlements/                proposed purchase and bundle policy if no owner exists
    installations/               proposed allocation binding and approved revision policy
    vault-functions/             proposed invocation, rights, settlement
    workflow-builder/            proposed plan validation and preview
  worker/                        keep existing runtime entry until approved cutover
  src/test/sql/                  extend current database contract harness
supabase/migrations/             backward-compatible changes in current sequence
addons/media/                    existing local media service and installation assets
runtime/                         proposed Cargo workspace only when Rust is introduced
  ops/                           controller, leases, provider command client
  agent/                         host identity, executor, bounded recovery journal
  protocol/                      wire types and validation, no provider credentials
contracts/                       proposed versioned schema, positive and negative fixtures
scripts/                         extend current memory checks and build gates
docs/agents/ + .agents/skills/   project-specific instructions and reviewed routing
```

Create only a missing module needed by a live slice. If an equivalent already exists, integrate there. Use the project's canonical adapter placement for new SDKs and keep existing modules stable until a tested change requires migration. Independent deployable artifacts do not require separate repositories.

## 3. Data placement and contracts

| Location | Holds | Durability and trust |
|---|---|---|
| Central PostgreSQL | Existing organizations, roles, subscriptions/grants, install revisions, server identities/generations, publish intents/receipts, metering, current approved checkpoints, audit and outbox | Authoritative. Scoped reads, constraints, transactional compare-and-set, RLS and protected system tables. Private provider identifiers do not enter tenant views |
| Redis on company OVH | Derived, redacted read models with TTL and a measured reuse rate | Cold start must work. No balances, permission grants, durable commands, publication receipts or sole revocation checks |
| Managed VPS | Engine database and private runtime, media and scratch files, per-install limits, short-lived credentials | Separate engine state from application data. Limit retention and disk use. No company service role, model key, signing key, provider login or customer-wide management credential |
| Optional local SQLite | Small agent command journal keyed by server generation, command ID and step, last applied digest and bounded receipts | Crash recovery only. Reconcile with central state. Losing this journal cannot repeat a billable operation. Never import it from a Root-controlled system |
| External protected storage | Approved configuration revisions and export manifests, consented assets, backups and restore proof | Separate failure domain and keys, retention, deletion, recovery drills. Avoid a second copy of all source video by default |
| Customer after handoff | Customer-owned services, engine account, credentials, custom code and files | Treat all subsequent reports as untrusted. A later managed generation is rebuilt independently |

Prefer normal relational constraints and explicit references. Map this proposed model to the actual schema before adding anything.

- An **allocation** is keyed by organization and purchased server slot. It has a provider reference, desired state, observed state, revision, monotonic management generation and owner. Keep hosting, operations mode, engine connection and product entitlements on independent axes. Cancelling one product must not cancel a server still used by another product.
- A **grant** has source subscription or bundle, capability, effective window, status and limits. Recompute effective rights across active grants. A duplicate refund or late event must not remove another valid grant. Verify signature, event identity, canonical account and amount using the chosen payment provider. A success redirect never authorizes an order.
- An **installation** binds organization, allocation, product, slot and approved release. Allow one or more instances only where the product contract permits. Keep desired and applied versions distinct. Readiness requires health and capability checks. A new revision invalidates old approvals.
- A **product release** binds interface route, validated settings versions, permitted engine package digest, required runtime versions, compatibility range, migration steps, required Vault capabilities, quota and export policy. Signed artifacts plus known-good rollback. Product flags are per tenant and release.
- **Operation** records include actor, intent, request fingerprint, idempotency key, expected generation, attempt, next retry time, lease owner, monotonically increasing claim version and result. Reusing a key for different input fails. A unique pending transition per server prevents conflicting requests.
- **Publish intent** represents one deliberate publication to one destination, revision and slot. Preserve its identity across retries, worker failover and server generations. A separate explicit republish creates a new intent. Preserve external request IDs, receipts and ambiguous states.
- **Usage entries** are reservation, completion or release attached to an invocation. Zero or one billable settlement per invocation. Dead letters and ambiguous charges are investigated before retry. Keep audit events free of secrets and media.
- Prefer composite tenant-safe foreign keys or equivalent proven constraints. Index actual claims, due time with a stable tiebreaker, unprocessed outbox rows, tenant history and unique external identities. Validate plans on skewed fixtures. Avoid adding a duplicate of an existing unique index.

## 4. From checkout to a running product

1. Accept a verified test payment event in the pilot. In one database transaction deduplicate, determine rights, reserve or reuse the paid slot, save the desired installation and append a durable work record. Commit before acknowledging. Do not call a provider from a DB transaction.
2. The dispatcher claims a bounded batch, commits the lease, then emits deliveries. A periodic scan recovers missed wakeups. A handler claims the operation and rechecks organization, actor permissions where relevant, generation, revision and state. The retry path reads the existing result.
3. Ops reconciles against the provider. Use the current TypeScript adapter behind a private typed command initially. Only one process can issue each provider mutation. If the provider response times out after submission, reconcile by a verified correlation mechanism. If identity remains uncertain enter `needs_review`. Never buy again on a blind retry.
4. Register the agent through single-use, expiring enrollment bound to server and generation. Generate the identity on the host. Authenticate both ends, rotate and revoke. Keep provider credentials off hosts. Limit privileged setup to a minimal allowlist. The agent verifies release signer, target, digest, sequence and compatibility before applying atomically.
5. Install or reuse the private engine, media runtime and required Vault Functions. Run synthetic checks with no external side effects. Report desired and observed versions. The dashboard presents configuration to the user, confirms connections, then activates. Failure is visible and compensations are separate, auditable decisions.
6. For a second product, recalculate grants and local capacity. Reuse the existing server if possible. If the capacity check fails, explain the limit and offer a controlled upgrade. A bundle change cannot cause a silent provider charge.

### Event and job discipline

Use the existing queue and database first. A transactional outbox or an equivalent existing durable job can be enough. Keep one canonical durable intent for each effect. Avoid running two parallel reliable queues for the same action. Distinguish command from event. Persist the result in the same transaction as the next outbox fact. Keep payloads small, reference data by ID and version. Minimize polling with bounded sweeps and a catch-up cursor. Prefer PostgreSQL-backed claiming for due rows where appropriate. [PostgreSQL locking guidance](https://www.postgresql.org/docs/current/sql-select.html).

```text
command envelope
  schema_version, command_id, intent_id, org_id, resource_id
  expected_generation, expected_revision, issued_at, expires_at
  idempotency_key, payload_ref, payload_digest, trace_id
event envelope
  schema_version, event_id, event_type, aggregate_id, sequence
  org_id, generation, occurred_at, causation_id, trace_id, safe_facts
```

Trust org and scope from the authorized record and authenticated identity. Reject a conflicting payload. A worker finishing a lease may commit only when its organization, job, generation, claim version, expected state and unexpired lease still match using database time. Renew under the same condition. Treat zero affected rows as lost authority. A database fence cannot recall an accepted external API request. Before an external side effect, reserve the stable intent, check the latest guard, reuse provider idempotency where documented and reconcile uncertainty.

For reads use pagination, explicit projections, topic-level authorization and monotonic sequence IDs. On reconnect fetch a safe snapshot and catch up deltas. Coalesce progress notifications. Preserve final state and errors. Separate health, new runs, retries and publication capacity so a busy organization cannot exhaust the queue. Track oldest waiting age per lane and organization. Redact high-cardinality and sensitive values from metrics.

## 5. Long to Shorts as the first complete vertical slice

Keep the existing `content-repost` product ID. Drive product inputs through an allowlisted, typed settings contract. A pasted URL and a watched source share the pipeline. Respect the existing differences for draft and scheduled publishing. Preserve the newest-at-enable rule. Model actual product stages explicitly. For example source validation → media preparation → clips → optional hook / thumbnail → render → draft / scheduled → publishing → receipt.

Keep the product graph in n8n where permitted. Keep input validation, generation fencing, entitlement checks and consent in the platform. Use local files and FFmpeg for heavy work, bounded encoders, disk reservations, deadlines and cleanup. Avoid passing video bytes through the agent protocol, database, Redis or event stream. Support byte ranges at the authoritative media origin before eliminating the current forwarding path. Preserve provider-specific upload and credential boundaries. Measure bytes actually read and billed, including retries and seeking.

The current product depends on central watching, scheduling, status and publishing. A portable edition needs its own trigger, local state, scheduling and account links or clearly labeled feature limitations. Merely downloading the graph is insufficient. Prove independence with management traffic blocked. See the [export acceptance gate](02-DELIVERY.md#portable).

## 6. Handoff and recovery on one paid VPS

**Scope is the server and every installation on it.** A dashboard view is harmless. A Root request is an administrative transaction requiring fresh authentication, server ownership, an exact server reference and a single-use confirmation bound to the displayed consequences. Gate SSH, console, rescue, reset-password, provider access and support paths before a user can exercise equivalent privileges. If a provider exposes an uncontrolled bypass, keep the managed promise disabled for that offering.

```mermaid
stateDiagram-v2
    [*] --> Managed
    Managed --> Draining: confirmed takeover request
    Draining --> Managed: cancel before irreversible work
    Draining --> Sealed: intent ledger and revocation proven
    Sealed --> CustomerSetup: confirmed clean handoff
    CustomerSetup --> SelfManaged: fresh Root delivered
    SelfManaged --> ResetAuthorized: export decision and destructive consent
    ResetAuthorized --> Rebuilding: trusted provider reinstall
    Rebuilding --> Verifying: fresh identity and signed release
    Verifying --> Managed: reviewed cursor and explicit resume
    Draining --> NeedsReview: unresolved effects
    Sealed --> NeedsReview: ambiguous provider state
    Rebuilding --> NeedsReview: partial recovery
    Verifying --> NeedsReview: stale authority or failed checks
```

| Point | Mandatory behavior | Failure and recovery |
|---|---|---|
| Managed | No customer SSH, editor, engine keys, graph or internal URLs. Recheck rights on every backend, SQL and live path. Keep connected customer-owned engines separate | If control is lost, suspend managed writes and investigate. Do not grant Root implicitly |
| Draining | Atomically close new desired work and advance the server generation. Stop queue consumption for that server, scheduler, callbacks, update and retry paths. Quiesce local triggers via a narrow transition authority. Settle safely or record unresolved in-flight work | Old tasks cannot revive. Cancel only before irreversible steps with new authority and reconciliation. No silent catch-up |
| Sealed | Store last approved settings, media/export choices, source cursor, releases and publication ledger outside the VPS. Revoke management identities, tunnel, old authorizations and bootstrap. Confirm platform-held posts or show pending external effects | Missing proof or ambiguous effects block automatic progression. Fail closed. No release of old privileged access |
| Clean handoff proposal | Reconfirm irreversible data loss, give the user verified export opportunity, bind to exact VPS and operation. Use an approved provider image. Give Root using the customer's validated public key. Customer independently installs and manages their engine and imports only an authorized sanitized package | ADR-080 controls until superseded. Same-install handoff is a separate unresolved decision. Never imply a wipe-free transition |
| Self-managed | No management polling, auto repair, package updates, deployment, central publishing or writeback. Keep billing and a separate optional Vault consumer grant. Display management status as disconnected with last known facts | Root survives reboot. No recovery by logging out. A separate voluntary BYO engine connection does not re-enroll the machine |
| Reset and rebuild | Separate explicit destructive consent after offering export. Recheck ownership immediately before mutation. Reimage through provider, fence former identities and restore only schema-validated approved platform settings. Replace machine and agent identities, re-link accounts where required | Never rely on an agent controlled by former Root for recovery. An unknown provider result goes to reconciliation, never a second destructive call by default |
| Verification | Recheck signing, network boundaries, old credential denial, health, quotas, future schedules and external receipts. Review the last manually processed content with the user and explicitly resume | Never auto-publish the backlog. If validation fails keep jobs held, show actions and notify an operator |

Restarting the OS, restoring a local snapshot or trusting a previous Root user's disk cannot establish the managed trust boundary. Do not promise the provider preserves IP, disk, instance ID or timing without a live, separately authorized rehearsal. Preserve allocation identity in the platform independent of the provider's resource identifier.

## 7. Vault Function and AI Builder

**Vault Function** is the owner’s product name for a callable capability. The repository's existing secrets vault remains dedicated to credentials. The Rust Agent installs verified **local** components only while managed. A local n8n node calls a narrow function interface. It never gets a privileged agent socket. Separate local and private execution by consequence, not by implementation language.

| Class | Example | Policy |
|---|---|---|
| Local | FFmpeg execution, format validation, public helper | Copyable, signed package for integrity, versioned and resource bounded |
| Hybrid | Local extraction plus remote ranking of timecoded text | Minimize material sent, explicit retention and bounded cost. Return a decision manifest for local rendering |
| Remote private | Proprietary algorithm, private model or company-funded inference | Code and secrets stay with the company. Per-tenant grants, budgets and replay-safe usage receipts. No generic proxy |

A versioned invocation accepts function identifier, version, tenant grant, input schema, size cap, deadline, request ID and approved data references. Return a typed result, stable error or job handle. Make independent scope, audience and revocation checks for managed use and self-managed consumers. An active self-managed grant never creates a management session or grants global model access. Support rotation, plan expiry and offline degradation. Reserve budget before inference, release unused amounts exactly once. Keep user-controlled prompts and model output untrusted. Reuse existing gateway patterns but prove independence from engine connection status.

**Builder pipeline** — request → constrained capability graph → static validation of types, scopes, cycles, fan-out, destinations, cost and runtime → sandbox with fixtures and no side effects → preview/diff → owner approval bound to digest and organization → licensed target deployment → monitored release. Edits invalidate approval. No arbitrary shell, direct infrastructure credentials, arbitrary outbound fetch or unattended publication. A staff-built private product goes through the same release contract. A customer authoring n8n through an AI agent requires the relevant commercial permission. Keep deployment blocked for uncovered flows. A native non-n8n target requires a separate approved business and architecture choice. [n8n licensing guidance](https://support.n8n.io/article/can-i-use-your-license-for-my-use-case).

Choose Rust for lifecycle reconciliation and the host agent. Consider a specific data-processing module only after profiling a representative input and demonstrating parity, lower end-to-end cost and a reversible adapter. Keep working TS business logic, the workflow craft and the current media toolchain until evidence supports a narrower change.
