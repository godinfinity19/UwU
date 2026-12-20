# UwUMat9 • V6 | مراجعة هندسة المنصة وخطة التنفيذ

**سلّم هذا الملف كاملًا للإيجنت صاحب فرع UwU. يكفي وحده لبدء المراجعة.** الرسومات المرقمة مرفقة في دليل مستقل بالعربي. كل العلاقات والقرارات واختبارات التنفيذ مكتوبة هنا أيضًا. نسخة المراجعة على [main عند c454d74](https://github.com/godinfinity19/UwU/commit/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd). راجع الفرق مع فرعك، بما فيه الملفات غير المثبّتة، قبل اعتبار أي سطر وصفًا للحاضر.

**آخر تكليف من المالك — راجع ثم نفّذ.** هذه الرؤية النهائية للتخطيط والتنفيذ حسب ملاءمة كل بند. البيئة المسماة Production هي للاختبار حاليًا. لا عملاء ولا طلبات مدفوعة. أرسل ملخص رأيك ثم انتقل بنفسك لأول تغيير متوافق وآمن واختبره. لا تنتظر ردًا روتينيًا ولا تجعل المراجعة نهاية المهمة. التزم بوقفات المراجعة القائمة في الفرع. القرار الذي يتطلب المالك وحده يوضع في الانتظار، مع الاستمرار في العمل المستقل. لا تستنتج موافقة من غياب الرد.

## تكليف مباشر للإيجنت

عايز منك رأيك الهندسي المستقل في **منصة UwUMat9 كلها** وتوزيع تكلفتها وتشغيلها. عندك معرفة أعمق بالكود الجاري والقرارات المحلية. اقرأ التصميم كرؤية تنفيذية تسمح بقبول كل تفصيلة أو تعديلها أو رفضها بالدليل. أول تسليم ليّ مراجعة واضحة بالمصري تغطي كل البنود R01 إلى R18 أدناه. تقييمك لا يكتمل بقائمة Skills أو بخطة لمصدر فيديو. استخدم Long to Shorts كاختبار واحد، وامتحن نفس الهندسة بمنتج مختلف وعميل اشترى باقة وعميل عايز يبني أتمتة جديدة.

1. اقرأ حوكمة الفرع الحالية وصاحب التعديلات. استخدم Graphify قبل توسيع القراءة، وافتح فقط المسار الحاسم واختباراته وقراره. أثبت النقاط اللي اتغيرت من المرجع.
2. افصل **التكليف المعماري بالمراجعة الآن** عن ترتيب شحن الكود. احمِ الشغل الجاري تحت ADR-173 وPRD-58. تسليم 20 ديسمبر وضع تنفيذ مراجعة V5 بعد مرحلته الأولى. راجع حالة المرحلة عندك. لا تعطلها ولا تحول هذا الملف لخطة YouTube أخرى. اشتغل على المراجعة والتغييرات المستقلة المأذون بيها من غير انتظار، واحترم أي أولوية تنفيذ محليّة ما زالت قائمة في الفرع.
3. اكتب لكل بند الحكم على الواقع، ورأيك أنت، والدليل، والبديل الأبسط، وتأثيره على الإيراد والتكلفة والموثوقية والعزل، ومين هيملكه في الكود، واختبار يثبت أو ينفي الفرضية. فرّق بين «موجود في الكود» و«اجتاز اختبارًا» و«مفعّل عند عميل حقيقي». لو مفيش دليل اكتب «غير متحقق» وحدد إزاي هتقيس.
4. لو شايف حل أحسن خُد موقف واضح واشرح مكسبه وتكلفته. التحسينات المحلية المتوافقة مع صلاحية التنفيذ القائمة تتنفذ في شريحة قابلة للرجوع بعد المراجعة المعتادة. لو في تعارض جوهري اعرض المرجع القديم والطلب الجديد وخيارين وتوصيتك وسؤالًا محددًا. وقّف الجزء المتعارض فقط وكمّل الباقي. لا تسأل عن تفاصيل تقدر تحسمها من الملفات أو الاختبار.
5. لا تعتبر الحزمة تفويضًا للشراء، النشر، الترحيل الحي، مسح البيانات، منح Root، تغيير صلاحيات حساب، تشغيل خدمة مدفوعة، تعديل سوق خاص، أو التواصل مع طرف ثالث. لا تعدّل نسخة n8n حية يدويًا. ابدأ بتقييم قابل للمراجعة، واشتغل في محاكاة محلية عند غياب تصريح فعلي.
6. احفظ نتائج المراجعة والقرارات **المحسومة** في مواضعها الحالية وقت الدمج. حافظ على تاريخ القرارات والكاتب الواحد. التزم بلغة ملفات المشروع. استخدم الإنجليزي للكود والتوثيق الداخلي والمصري مع المالك.

## What the owner is selling

One platform serves nontechnical customers through a purpose-built interface shared by everyone using a given product. Each organization sees only its own settings, runs, accounts and outputs. A product may justify a standalone subscription, share a bundle or be commissioned as a private release. The AI Builder is a separate authoring product. The subscription can include a server the company procures. No customer has to supply a machine or learn an engine to buy the managed experience.

**A business invariant to defend** — paying twice for compatible products should not cause two server orders. A customer taking administrative control should not silently cancel hosting, an eligible product or separately paid Vault usage. One person gaining access to an organization must not gain access to another. These are independently testable promises.

### Scope and decision authority

| Class | What to preserve or resolve |
|---|---|
| Current owner direction | OVH for company infrastructure. Contabo for resold customer allocations. One VPS per paid allocation, multiple compatible installations. Exclusive management over time. TypeScript product. Dedicated Rust Ops and small host agent. Product automation in n8n where covered. Redis for acceleration. Separate GPU service. |
| Verified repository baseline | Existing Cloudflare deployment duties, Supabase-backed PostgreSQL, connected engine flows, product catalog and specialized pages, hosting port, model pass, scheduled jobs and private marketplace rules. See evidence links. Inspect the current branch before editing. |
| Proposed implementation | Placement of new modules, portable builds from one source, paid capability identity, durable work protocol, safe state machine, partial OVH migration and rollout order. These choices require engineering review. |
| Explicitly unresolved | Commercial right to export each workflow, self-managed installation experience, exact provider behavior, scope of supported offline operation, future database location, customer authoring license, commercial grace policy and GPU capacity. Never translate an assumption into an active feature flag. |

**How to read the companion** — 01–03 locate the platform. 04–09 explain the paid lifecycle, server screens, rights, Root and recovery. 10–13 explain releases, the two programs, Vault and AI. 14–17 explain product execution, data, events and cutover. 18–20 set the engineering priorities, evidence and review contract.

## 1 • Complete capability tree

This is a map of responsibilities. Most stay as modules inside one TypeScript deployable. A branch of this tree does not automatically become a service, a paid cloud product, a repository, a database or a new worker.

```text
UwUMat9 Ecosystem
├── Experience Layer
│   ├── Website · discovery, pricing, auth, docs
│   ├── Dashboard · workspace, members, plans, alerts, usage
│   ├── Workflow Products · catalog, product shell, specialized views
│   ├── AI Builder · goals, preview, approvals, versions
│   └── Server Management · status, performance, takeover, restore
├── Core Backend — TypeScript
│   ├── Identity & Access
│   │   ├── Accounts · sessions · recovery
│   │   ├── Organizations · Teams · membership
│   │   └── Permissions · roles · platform-admin separation
│   ├── Commerce
│   │   ├── Billing · payment events · refunds
│   │   ├── Subscriptions · Bundles
│   │   ├── Entitlements · export rights · grace policy
│   │   └── Usage Accounting · reservations · settlement
│   ├── Product Management
│   │   ├── Catalog · public, bundle, commissioned private edition
│   │   ├── Releases · artifacts · rollback compatibility
│   │   ├── Installations · desired vs applied state
│   │   ├── Configuration · schema · approved revisions
│   │   └── Resource Profiles · CPU, RAM, disk, concurrency
│   ├── Automation Execution
│   │   ├── Engine Adapters · existing port
│   │   ├── Scheduling · trigger admission · fair queues
│   │   ├── Runs · stages · Progress
│   │   └── Recovery · checkpoints · reconciliation
│   ├── AI Automation Builder
│   │   ├── Planning · Capabilities
│   │   ├── Validation · policy, cost, destinations
│   │   └── Simulation · approval · Deployment
│   ├── Integrations
│   │   ├── OAuth · Credentials · rotation
│   │   └── Social Platforms · External APIs
│   ├── Publishing
│   │   ├── Drafts · Approval · Delivery
│   │   └── Platform Policies · receipts · unknown outcomes
│   ├── Vault Function Gateway · scoped invocations · revocation
│   ├── AI Model Gateway · routing · budgets · metering
│   └── Live Events & Analytics · projections · audit · insights
├── Infrastructure — Rust Ops on OVH
│   ├── Provisioning · Resource Allocation · provider adapter
│   ├── State Reconciliation · desired generation vs observed facts
│   ├── Fleet Management · pools · versions · bounded rollout
│   ├── Agent Management · one-time enrollment · revocation
│   ├── Deployment · Health Monitoring
│   └── Rollback & Recovery · external reprovisioning
├── Managed Execution Environments — Contabo
│   ├── Rust Agent · managed only
│   ├── Automation Engines · licensed n8n product runtime
│   ├── Vault Function Runtime · separate process and identity
│   └── Optional Media Services · FFmpeg, processing, cleanup
├── Data Layer
│   ├── PostgreSQL · Supabase initially · one authoritative store
│   ├── Redis · derived cache, bounded and disposable
│   ├── Object Storage · approved objects only
│   ├── Local Journals · agent receipts, optional SQLite
│   ├── Engine state · instance-local, separate credentials
│   └── External Backups · restore drills, retention and deletion
├── AI Infrastructure — separate capacity
│   ├── Model Serving · private models or approved provider
│   ├── GPU Scheduling · fairness and admission control
│   ├── Inference Queue · priorities, timeouts, cancellation
│   └── Usage Metering · measured work back to Commerce
└── Engineering and operations
    ├── Isolated Builds · signatures · immutable artifacts
    ├── Monitoring · incident response · cost controls
    └── Architecture decisions · Graphify · tests · project skills
```

## 2 • Where things run and who calls whom

```text
Customer → Dashboard → Cloudflare edge during migration → TypeScript API on OVH
                                                               ├─→ PostgreSQL at Supabase initially
                                                               ├─→ Redis local to company workload
                                                               ├─→ product scheduler / publisher → external platforms
                                                               ├─→ Vault gateway → model gateway → separate GPU
                                                               └─→ durable desired state + outbox in PostgreSQL
                                                                                 ↓
                                                    Rust Ops on OVH → provider adapter → Contabo
                                                                 ↓
                                               Agent gateway ← authenticated outbound session
                                                                 ↑
                       ONE Contabo customer VPS when managed ─ Rust Agent
                         ├─ private n8n → optional media service → local artifacts
                         ├─ private n8n → Vault Runtime → separate capability gateway
                         └─ progress receipts → authorized projection → dashboard

Isolated build runner → signed, versioned artifacts → approved release → pull and verify
External backup store ← protected state and approved exports, separate failure domain
```

The dashboard invokes TypeScript, which owns business decisions. Ops reconciles infrastructure policy, not customer workflow logic. An authenticated management channel carries bounded commands and receipts. Large files use separate authorized, expiring data paths. n8n orchestrates product stages. An engine node can call a function with narrowly typed inputs. It cannot ask for an OS shell, a provider key or arbitrary code deployment. The model server never receives access to fleet management. Avoid routing every video through the company API or GPU when a local transformation or compact input suffices.

**Today versus target.** The current Worker also handles sockets, internal routes, timers and a shared queue. OVH is the company destination. Preserve the current path during testing. Treat Cloudflare edge retention, site placement and each writer cutover separately. PostgreSQL at Supabase remains physically outside OVH until a separate decision. Build isolation can use the existing approved runner. A dedicated build machine is not a prerequisite.

## 3 • What the customer sees

```text
Website → sign in → organization workspace
├─ Overview · latest results, errors, usage, server health with observation time
├─ Workflows
│  ├─ Ready products → product detail → entitlement → install → setup → activate
│  ├─ My products → specialized shared page → runs, outputs, alerts, settings
│  ├─ Bundles → included products, server capacity, active grants
│  └─ Commissioned products → organization-scoped release, acceptance, updates
├─ AI Builder → describe → preview plan and cost → test → approve → publish if permitted
├─ Integrations → link, verify, reconnect, revoke
├─ Servers → capacity · products · status · restart · advanced control · recovery
└─ Team & billing → roles, plan, usage, licenses, invoices when live
```

Only expose applicable tabs. A report automation has source, schedule, preview and delivery history. A media product has processing, clips, publishing and insights. Share the organization shell, access control, usage and error components. Put specialized behavior inside the product. A public product uses one interface design for all buyers. A private product is a visibility grant, never a cross-tenant fork of the dashboard.

**Proposed UI states** — unentitled, eligible, provisioning, needs connection, ready, running, awaiting approval, degraded, self-managed and held for review. Distinguish last observed status from current authority. A redacted error includes the affected stage and a safe next action. A pending provider action has an operation ID and safe refresh. No optimistic “running” before a verified receipt. A server restart leaves its authority mode unchanged.

## 4 • Code ownership and proposed seams

Prefer a modular monolith. Keep the repository structure where it already solves the job. New paths below are proposals until checked on the live branch. `lib/` abbreviates `app/src/lib/`. Keep domain and application modules independent of SDK imports. Routes, webhooks, actions and cron enter through use cases. Bind adapters in composition. Avoid making a “manager” that forwards every call into another one.

| Module and proposed interface | Existing place to inspect or proposed owner | What stays behind the interface |
|---|---|---|
| `authorize(actor, org, resource, action)` | Current membership, session and policy paths | Resolve the caller and organization from trusted context. Validate the target relationship and mode. Platform-wide admin is different from org owner. Recheck writes and sockets. |
| `recordGrant(event)` and `rightsFor(org, product)` | Billing surface, proposed `lib/entitlements` | Test grant now. Later verify provider signature, amount and account. Fold overlapping bundle and direct grants. Keep refund history. |
| `requestInstall(actor, product, slot, revision)` | `lib/templates`, proposed `lib/installations` | Select a compatible release and approved capacity profile, validate settings and reserve an existing paid slot or a deliberate new allocation. |
| `planAutomation` and job advancement | `lib/automation`, `lib/engines/port.ts` | Keep one scheduler per installation and mode. Use engine adapters, typed errors, leases, checkpoints and fair dispatch. |
| `connectIntegration` | Current OAuth providers and `lib/secrets/vault.ts` | Verified redirects, minimal scopes, org-bound secret storage, rotation and revoke. Only handles in product data. |
| `requestPublication(intent)` | `lib/publishing` | Destination policy, draft, approval revision, delivery, external receipt and ambiguous acceptance. Never duplicate a send on timeout. |
| `readProductView` and `ingestProgress` | `lib/workspace`, `lib/live`, `app/worker/room.ts` | Strict read models, membership checks, ordered updates and safe reconnect. Metrics use low-cardinality labels. |
| `planDraft` and `approvePlan` | Proposed `lib/workflow-builder` | Declarative plan, price ceiling, capability validation, simulation, exact artifact hash approval, licensed release. |
| `invokeFunction` and `infer` | Proposed `lib/vault-functions` alongside `lib/engine-model` | Function rights, schemas, revocation and settlement. Model selection and credentials stay server-side. |
| `requestTransition` | TypeScript policy + durable operation row | Authorization, legal policy, customer confirmation, expected server generation, impact preview and audit. |
| `reconcileAllocation` | Proposed `runtime/ops` in Rust + `lib/hosting/port.ts` | Observe, compare, plan, claim, act once or reconcile. Keep existing TS Contabo adapter as one writer initially behind a private typed command. |
| `applyRelease` | Proposed `runtime/agent` and `runtime/protocol` | Only allowlisted host actions. Verify target, expiry, generation, signature, digest and compatibility. Record applied revision, health or failure. |
| `runCapability` | Separate Vault Runtime process, proposed `runtime/vault` | Unprivileged runner. No administrative socket, shared private key, remote shell or automatic management rights. |
| Build, tests and rollout | Current GitHub workflow, `scripts/`, `app/src/test/sql/` and `addons/media/` | Reproducible build inputs, tests, provenance, safe rollback and version compatibility. Reuse an approved CI path. |

**A server is not a product.** The organization owns the entitlement. The allocation is a server slot. An install binds a product revision to that allocation. A second compatible product reuses the server. Removing an install never cancels the server implicitly.

## 5 • From a test grant to activation

```text
Test owner → issue synthetic grant → reconcile rights → choose existing test allocation
               → reserve capacity → commit install + durable intent → return operation ID
               → fake provider → desired release → agent fixture → verify → ready
               → connect test integration → user activates → one run → visible result
Later: verified payment adapter → same grant policy, never a redirect from checkout
```

1. In the current zero-customer phase use a clearly marked, server-side, test-only adapter. No live payment, purchases, delivery or provisioner credentials. Isolate a test organization, a second synthetic tenant and one existing safe test allocation. A simulation may represent Contabo even if the available test host is elsewhere. Disable test grants by construction in a sellable build.
2. Record a stable event key and fingerprint. An identical event reuses its receipt. A different payload under the same key is a conflict. In one short transaction save grant changes, reserved capacity and the durable operation or equivalent existing job. Do not call providers in a database transaction.
3. Fit the release’s resource profile against **remaining** CPU, memory, scratch bytes and stage concurrency. If insufficient, queue compatible work or offer an explicit upgrade. Never provision, resize or charge silently. Do not assume 6 vCPU / 12 GB / 100 GB is a guaranteed SKU.
4. Ops receives an idempotent desired state, checks ownership, revision and lease, then observes actual provider state. If a future paid order has an ambiguous outcome, reconcile by verified provider IDs. If uniqueness is unknowable, stop in review. A request ID is for tracing unless the provider explicitly guarantees deduplication.
5. Agent registers using a short-lived one-use bootstrap bound to allocation and generation. It connects outward, installs verified artifacts, probes the private engine and required add-ons, reports applied versions, and leaves activation pending until test settings are valid. Its local journal can be lost without causing another purchase.
6. Product activation is its own user action. Save validated inputs as an approved settings revision. A held job cannot resume merely because the host rebooted. Publish a sanitized, replay-safe progress event. Keep a separate schedule owner per mode.
7. Test one product, a second product, overlapping direct + bundle rights, cancellation of one source, insufficient disk and a replayed confirmation. Expect one allocation and zero real external effects.

### Independent rights and cutoffs

| Right or behavior | Managed | During handover or rebuild | Self-managed |
|---|---|---|---|
| Server contract | Active if paid or test-granted | Separate, no implicit cancellation | Active until its own end |
| Product use | Per effective grant | Preserve grant, hold managed execution | Per terms, customer runs authorized copy |
| Vault / AI usage | Contract and budget, managed identity | Revoke old identities, keep entitlement | Distinct scoped consumer identity if entitled |
| Customer Root | Closed | No early handover. During return treat previous access as untrusted until provider proves replacement | Full access to the customer's clean OS |
| n8n editor | Private | Never expose company engine | Customer's own installation |
| Management, healing, updates | On where granted | Only tightly scoped transition actions | Off, including support tunnels and silent probes |
| Scheduling and publishing | Company-owned product scheduler | Intake frozen, unresolved external work visible | Customer-owned local scheduler and credentials |
| Company visibility | Sanitized run facts, resources, health | Transition evidence and receipts | Contract, historical state, independent usage only. No implied host telemetry |
| Changes and recovery | Signed updates and controlled rollback | Export and recovery checkpoint | Customer edits stay untouched until a confirmed destructive return |

A revoked membership, an expired model quota, a cancelled product and an expired hosting term are distinct cases. Define grace periods, server termination and retention with the owner before selling. Never claim the ability to erase a copied local program remotely. Preserve the rights of another valid grant.

## 6 • One server, two authorities over time

```text
Rust Ops → Server Lifecycle Manager → ONE Contabo allocation
                                     │
                ┌────────────────────┴───────────────────┐
                │                EITHER                  │
        Managed generation G                     Self-managed
        Company OS control                       Customer Root / SSH
        Rust Agent + private engine              Customer-installed engine
        Company scheduler + updates              Local scheduler + edits
                │                                        │
                └────── independent Vault grants ─────────┘
                             ↓
                   Subscription / usage gateway
```

The split represents alternate states. Do not allocate two hosts or expose a guest Root alongside the company engine. The company can still own the provider account and contractual lifecycle while the customer controls the OS. Explain that distinction before takeover. A deliberate customer-connected engine via revocable credentials under ADR-080 is a separate capability. Never interpret it as authorization to restore full management.

**Server screen** — label the current authority, last observation time, capacity, active products, current stage, pending remote schedules, recovery and update status. Managed shows Restart and View Performance plus an advanced Take Full Control action for the owner. The warning names every affected product, local edits, export rights, pending posts and any destructive step. Self-managed shows the host login instructions, last managed snapshot, ongoing subscription and consumption, export information and Restore Managed Mode. Never show a fabricated live CPU chart after disconnection.

### Take Full Control

```text
MANAGED → HANDOVER.REQUESTED → DRAINING → SEALED → CUSTOMER_SETUP → SELF_MANAGED
                ↘ safe cancel before irreversible work          ↘ NEEDS_REVIEW
SELF_MANAGED → RESTORE_APPROVED → REBUILDING → VERIFYING → READY_PAUSED → MANAGED
                                  ↘ NEEDS_REVIEW     ↘ review cursor + explicit resume
```

1. Validate owner and exact allocation. Require fresh authentication, one-time intent, expected revision and validated public SSH key. Store the key for the target environment only. Do not inject a customer key into the managed OS.
2. Atomically freeze new work for **all** installations on the server and advance management generation. Fence webhooks, cron, retries, queues, local triggers, updates and publishing. Permit only transition-specific drain actions. Terminate or reconcile in-flight effects. Do not wait for the first SSH login to begin fencing.
3. Classify drafts, platform-delayed posts, uploads, already accepted remote schedules and unknown outcomes. An external platform may still publish. Confirm external cancellation or expose what remains. Avoid resending ambiguous work. An unavailable agent cannot attest to its own shutdown. Fail closed.
4. Outside the VPS record the approved product releases, settings, source checkpoint, intended destinations, signed artifact manifest and external receipts. Build a clean, authorized export and verify download or explicit waiver. Do not export secrets or entire engine databases.
5. Revoke management access, installation credentials, tunnels, support sessions, old agent keys, outstanding model passes, callbacks and previous enrollment. Block editor, recovery console, provider reset and alternative paths to the old OS. Verify denial. A disconnect notification alone is insufficient.
6. **ADR-080 constraint.** Default proposal is a clean customer environment on the same allocation. Wiping on exit requires a separate, explicit data-loss confirmation. The customer controls installation of their own engine and import of permitted files. A guided customer-run installer is a proposal subject to licensing and owner review. If the offer promises the exact running company instance on Root takeover, surface the conflict and block that offer. Never silently reinterpret it as already approved.
7. Only release the clean host for customer access after prior authority and sensitive state are gone. Verify the new host fingerprint and login identity. Root or equivalent administrator access depends on the selected image. The self-managed state persists across SSH logout, reboot, agent deletion and control-plane outage. No company auto-repair, automatic update or silent reclaim.

**Cancellation and interruption.** Before irreversible work, an authorized cancellation reconciles jobs and issues fresh authority. Never decrement a generation or reactivate revoked keys. After the irreversible point, move forward from a trusted checkpoint or enter review. No automatic fall-through to Root or back to Managed.

### Restore Managed Mode

The dashboard requires a fresh decision on customer files and edits. Display what will be erased, exported, restored, and explicitly excluded. Reauthenticate the owner and bind a short-lived single-use confirmation to this organization, this provider resource, action and checkpoint digest. Re-read ownership immediately before any destructive action.

```text
01  Confirm export or waiver        05  Verify fresh boot and old-access denial
02  Hold all installation work      06  Enroll a new Rust Agent identity
03  Revoke superseded credentials   07  Install engine + Vault Runtime + selected add-ons
04  Provider clean OS reinstall     08  Restore signed releases and approved settings
                                    09  Reconnect accounts, verify and review cursor
                                    10  Explicit resume → new managed generation
```

[Contabo API](https://api.contabo.com/) documents `PUT /v1/compute/instances/{instanceId}` for reinstallation with an image and options including registered SSH key IDs and initialization data. An [OS reinstall permanently deletes data](https://help.contabo.com/en/support/solutions/articles/103000271913-how-do-i-reinstall-my-contabo-server-). Treat the endpoint here only as a contract to mock. Do not run it on the current test host. No live SKU, OS image, address preservation, time guarantee, backup coverage or idempotency is asserted.

Add an explicit reinstall capability and read-back status to the hosting adapter after review. Do not reuse cancel or reboot. Persist an intent before the request, unlock after verified replacement and an independent boot check. A timeout after submission means unknown. Read provider state and reconcile rather than blindly issuing another reinstall. The old agent cannot certify a trusted OS. Never restore customer-modified code, database snapshots, old keys or unapproved settings into managed mode. Re-link accounts as necessary and ask how to treat work completed during self-management. Default to no backfill or duplicate publishing.

## 7 • One product source, two delivery profiles

```text
Product source + business rules + schemas + release tests
                            ↓
            Release Builder · one release ID
              ┌─────────────┴─────────────┐
       managed artifact             portable artifact
       platform lifecycle           customer lifecycle
       central triggers             local triggers
       central publisher            local publisher or explicit gap
       managed updates              manual updates
       management identity          no management identity
              └───────────┬───────────────┘
                 Vault Function contract
               two independent auth scopes
```

Generate two profiles from the same versioned product definition. Keep the existing single Long to Shorts workflow as the source. Use a build-time allowlist of replaceable integration points, typed inputs, trigger and delivery adapters. Prevent edits from forking two permanent product sources. Both builds run the same core contract tests. Evaluate incremental packaging against ADR-115 and any current workflow-shape constraints.

**Minimum manifest** — product ID, release, edition, source revision, supported settings schema versions, compatible engine, agent and media versions, required functions, resource profile, permitted triggers, allowed destinations, approval policy, entitlement and export rules, artifact digests, signer, migration path and last compatible rollback. Configuration is a separate revision. Release signing credentials stay off hosts and outside untrusted builds.

| Portable obligation | What proves it |
|---|---|
| Authorized files | On a fresh engine, import only the customer-authorized workflow and dependencies. Scan the package for live passes, credentials, private endpoints, connection IDs, logs and internal helpers. |
| Independent operation | Block the management endpoints. The customer can edit a stage, trigger locally, schedule and render. Test local delivery to a sink using customer-supplied connections. Include a local receipt store and progress history. |
| Honest limits | Disable the separate Vault connection. Supported local features still run. Any central function reports a precise unavailable state or a documented, distributable fallback. A fully offline profile is promised only where every dependency has a local substitute. |
| Manual ownership | A new company release never overwrites a customer's edited copy. Provide a versioned update, migration notes and a preview diff for voluntary import. |

## 8 • Rust Agent and Vault Function are separate programs

```text
Customer VPS
├─ Rust Agent          installation · updates · health · recovery      MANAGED ONLY
│  └─ authenticates to the management gateway for this generation
└─ Vault Runtime       validates · transforms · calls permitted APIs    BOTH MODES
   └─ authenticates as a limited function consumer, never as the host administrator

customer-edited flow → custom preparation → Vault Function node
  → vault://media/analyze → user-defined processing → local publishing sink
```

`vault://media/analyze` is a proposed logical ID resolved by an allowlisted adapter. It is not a URI automatically understood by n8n. Do not let a node choose an arbitrary outgoing endpoint. The optional portable runtime is freshly installed under customer control. Continued rights across a wipe do not imply preserving binaries, tokens or a management process.

| Placement | Example | Implication |
|---|---|---|
| Local | Media conversion, validation, public utilities | Work and storage stay on the VPS. Root can inspect or copy local code and read local credentials. Signatures protect release integrity, not secrecy. |
| Hybrid | Extract timestamps locally, analyze a minimized excerpt remotely, render locally | Explicit data limits, retention and usage budget. Return structured decisions. Never transfer the entire video by default. |
| Private remote | Proprietary policy or model, reusable licensed logic from any product | Company keeps implementation and upstream credentials. A narrow consumer token is revocable, quota-limited and callable independently of management. |

**Existing implementation hazard** — `answerModelAsk` currently calls `connectionStands`. Removing the engine connection can invalidate service use. Preserve the current managed check. Add an explicit consumer grant path with issuer, audience, subject, tenant, function/version, limits, expiry, revocation and budget. Policy chooses the path. A failed management token cannot be reinterpreted as a consumer credential. Authorize the current right on the server, then reserve budget, execute with a stable invocation ID, record exactly one settlement or unresolved state. A paid consumer with no management channel may call exactly the permitted function, never install code, mutate infrastructure or obtain the platform model key.

Test an old, still-unexpired managed pass after takeover, another tenant's grant, a paid standalone request, a repeated request, expiry and a disabled function. Keep existing hook and thumbnail craft in the workflow unless ADR-166/167 are deliberately revised. Start with a new optional capability so the current workflow remains valid.

## 9 • AI Builder, products and inference

An AI Builder creates automation plans. Rust Ops operates company infrastructure. Rust Agent applies bounded host changes. None is a general-purpose privileged LLM on each customer server.

```text
User intent → allowed capability catalog → typed graph and settings
           → static checks → fixture-only simulation → preview and cost cap
           → approval bound to org + revision + digest → permitted target → monitored release

Runtime request → function policy → reserve budget → model gateway
                → fair queue → separate GPU or approved API → result and usage receipt
```

The Builder must reject arbitrary shell, arbitrary callbacks, unauthorized data references, unsupported operations, uncontrolled recursion and excess fan-out. Validate model output as untrusted input. Show permissions, destinations, cost and data leaving the server. A change of target, payload policy, digest or permissions voids approval. Drafts have no privileged credentials. A staff-built custom release follows the same publishing policy. Model work has bounded concurrency, timeouts, cancellation, tenant quotas and a failure state. Measure queue time, tokens or media duration, VRAM, batch latency and successful completions under the real mix. A thousand accounts says nothing about simultaneous inference capacity.

**Rights review** — distinguish fixed product inputs from changing workflow logic. [n8n's licensing help](https://support.n8n.io/article/can-i-use-your-license-for-my-use-case) and [examples](https://docs.n8n.io/n8n-community-license/community-license/license-faq) require commercial permission for external users building or configuring n8n workflows, including an AI agent acting for them. Hiding the editor does not resolve authorship. Test drafts and a non-executing simulator now. Record the exact reseller arrangement, fixed inputs, authoring, connection and redistribution terms before real activation. Do not assert that customer installation automatically covers resale. A separate engine is an explicit business choice, not a silent workaround.

### Three test journeys, one platform

1. **Ready product.** Long to Shorts uses the existing `content-repost` identity and a specialized route. Reuse its source guards, one workflow and the media service. Follow ADR-173 for source policy. Preserve distinct draft and scheduled outcomes. Use one approved synthetic clip, no real upload. Exercise the queue, local render, optional hook, receipt, history and failure retry.
2. **Second product, no video.** Configure a sample daily operations report from static rows. Select timezone, schedule, summary fields and test destination. Produce a PDF or text artifact in the fixture, show run history and a test delivery receipt. No video dependency or additional VPS. Bundle it with the first product. Removing the bundle must preserve any independently granted right.
3. **Custom and AI.** Turn a private report variant into a scoped release for tenant A. Tenant B cannot list or execute it. The AI proposes a new approval step. Simulate it without external writes. An edited step after approval needs a fresh preview. An unlicensed deployment target stays blocked.

## 10 • Durable data and event flow

| Store | Authoritative scope | Recovery and retention |
|---|---|---|
| PostgreSQL initially on Supabase | Organizations, memberships, grants, allocation, installs, approved config, jobs, receipts, usage, audit and outbox | Tenant-scoped access and database policies. Role denial tests through the direct database API as well as TypeScript. Back up and restore in isolation. |
| Company Redis | Short-lived safe projections where there is measured reuse | Disposable. Authorization and metering continue from durable state. No sole locks for billing or publishing. |
| VPS engine store | Private workflow definitions, runtime state, local history | Separate from the company's database. Set retention and disk caps. Avoid restoring a self-managed disk into the managed profile. |
| Optional SQLite journal | Bounded agent command IDs, local steps, applied digest | No product billing database. Rebuild from canonical desired state. Losing it cannot repeat an order. |
| Object storage | Selected exports or durable outputs with owner, expiry and retention | Prefer local scratch for large media. Expiring URLs, checksum, authorized download and cleanup. |
| External backup | Approved config, essential durable state and recovery material | Independent credentials and failure domain. Test restore, record recovery time and loss window. RAID and local snapshots alone cannot meet this goal. |

```text
Organization ─ memberships ─ users
Organization ─ subscriptions ─ grant sources ─ product / function rights
Organization ─ allocation [generation] ─ installations ─ release [product, version, profile]
Installation ─ settings revisions ─ runs ─ stage attempts ─ publication intents ─ receipts
Allocation ─ operations ─ outbox ─ handler receipts
Grant ─ usage reservation ─ invocation ─ settlement or release
```

Logical aggregates only. Map each to existing tables and identifiers before migrations. Preserve `automation_jobs_once`. Use tenant-safe references, unique provider/event identity, one allocation per deliberate order slot, one unresolved authority transition per allocation, and a stable publication intent per chosen destination and deliberate publish. Keep a new explicit republish distinct from retries. Validate with the existing SQL harness on populated fixtures including rights and the largest allowed inputs. Use backward-compatible migrations, bounded backfill and verified readers before removing anything. [RLS reference](https://supabase.com/docs/guides/database/postgres/row-level-security).

### An event does not grant authority

```text
1. Command → trusted actor + organization + expected revision + idempotency key
2. PostgreSQL transaction → state transition + durable work intent → commit
3. Existing dispatcher → delivery with event ID, scope, sequence, generation and trace ID
4. Worker → conditional claim → reserve external intent → effect or simulation
5. Receipt → guarded state update + next fact → sanitized live projection
6. Lost wake-up → bounded reconciliation scan → resume or review
```

Reuse existing durable jobs where they already solve the problem. Add a transactional outbox only for an actual cross-boundary gap. Use at-least-once delivery with idempotent handling. Do not promise exactly-once behavior from a broker. A command requests action. A fact records an outcome. Reject inconsistent org IDs instead of trusting message bodies. Events carry references rather than video or secrets.

**Three independent guards** — generation fences previous server authority, revision fences old configuration and approval, claim version fences a worker that lost its lease. On success, retry, cancellation and failure require matching job, tenant, current server generation, claim, expected state and unexpired lease based on database time. Zero updated rows means stop and reconcile. Before a side effect recheck policy and reserve its stable intent. After an ambiguous response use a provider receipt or explicit review. Do not rely on a local fence to recall an accepted external post.

**Fair scheduling** — preserve source budgets, query eligible jobs before limiting, use a stable ordering and wraparound cursor, and prevent a busy tenant from monopolizing a lane. Separate logical capacity for health, new work, publication and retries within existing infrastructure first. For suitable database queues evaluate [SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html). Use bounded retries with backoff and jitter, quarantine exhausted jobs, and a replay path that cannot repeat an external effect. Preserve newest-at-enable and no accidental historical backfill.

### Redis decision

Start with official Redis privately on OVH for one repeated, bounded, already-authorized status summary. Use a tenant, visibility, schema and revision-aware key, short TTL with jitter, hard memory limit, appropriate [eviction](https://redis.io/docs/latest/develop/reference/eviction/), client bounds, single-flight miss handling and an invalidation after commit. If slow or down, cap database fallback and shed low-priority load. No authorization decision from stale data. If a cache adds cost at test volume, leave the adapter off by flag. No per-customer cache process by default.

The likely alternative is [redixhq/redix](https://github.com/redixhq/redix/releases/tag/v1.0.0). The [published throughput test](https://github.com/redixhq/redix/blob/f8724a7f0f0226b62d36a972f6e8a6e70ed5b5b9/docs/deep-dives/14-benchmarks.md) used 16 clients, pipeline depth 16 and 64-byte loopback values against Redis 7.4.7. The 2.66× GET result is not an application benchmark. That revision's [configuration](https://github.com/redixhq/redix/blob/f8724a7f0f0226b62d36a972f6e8a6e70ed5b5b9/docs/start/02-configuration.md#fixed-limits) fixes noeviction and 256 connections per listener. Clients are not customers. Reconsider only after equal resource tests of latency, misses, eviction pressure, failures and compatibility. Confirm the exact [Redis license](https://redis.io/legal/licenses/) at distribution time.

## 11 • OVH and build path for the test phase

The owner confirms zero paying users, no active customers and no paid orders on the production-labelled environment. Use one synthetic workspace plus isolation fixtures. The current host can hold a controlled pilot if resources permit. Do not buy redundancy, run paid failover, fabricate customer migrations or create a second management system. Test credentials, integrations and data still require protection.

1. Inventory only the affected current duties. Keep Cloudflare Worker, internal route blocking, cron, shared queue, rooms, sockets, edge controls, tunnel and auth callbacks accounted for. Use Node-compatible boundaries and the existing TypeScript modules behind the proposed OVH origin. A private cache on OVH cannot be reached at localhost from a remote Worker.
2. Start a local or isolated build of the target runtime. One proxy, application process, optional Redis, independent Rust controller only when its slice exists. Use restricted Ubuntu identities and resource limits. Keep provider credentials out of n8n and build jobs. Use an ephemeral isolated runner or existing approved pipeline. Untrusted jobs receive no production secrets or unrestricted host socket. Pin inputs, retain the previous artifact and verify integrity before launch. [Ubuntu](https://documentation.ubuntu.com/server/how-to/security/) · [GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use).
3. Keep Supabase during the hosting experiment. Compare authorized page reads, p95/p99, actual media bytes and DB round trips. Whether to self-host PostgreSQL comes later with measured Auth, RLS, Storage, backup and maintenance costs. No parallel MySQL or MongoDB migration just for perceived speed.
4. For the current test bench a controlled pause is sufficient. Stop the old scheduler, reconcile pending effects, advance writer authority, activate one replacement for the chosen scope, verify and resume. Reverse with a fresh authority epoch if needed. Never let two writers issue a side effect. Customer canaries and a formal migration runbook belong to launch readiness.
5. For an illustrative 6 vCPU / 12 GB / 100 GB pilot, measure idle footprint, p95 build memory, disk reserve, CPU steal, DB pool wait and queue age before assigning hard caps. Pause encodes or builds before starving the API. Floor cost is the existing host plus measured services. Model failure of a single host honestly.

**Cost test.** Monthly net saving = avoidable bills minus incremental OVH, external storage and egress, licenses and support time. Keeping paid Cloudflare saves zero of its fixed charge. Supabase Free has zero fixed cost to recover. A possible future $25 plan is a scenario. Count one Contabo allocation once across products. Compare synthetic unit costs per completed run, output minute, function call and successful delivery, including retries. Require an observed improvement or a demonstrated risk reduction before adding a new dependency. No infrastructure change is guaranteed to save money.

## 12 • Execution backlog and acceptance gates

Do the smallest useful test first. No milestone authorizes modifying live data. Use the repository’s actual issue banner to obtain IDs only when authorized. The names below are working labels in this review.

| Sequence | Smallest deliverable | Test and proof | Recovery or stop |
|---|---|---|---|
| A • Review now | Inspect active branch and reconcile R01–R18. Read the current workload and identify changes already made. | A filled decision matrix, recommendation, proofs, disagreements, three highest-value next steps. | Preserve branch work, no live mutation. |
| B • Test boundaries | Two synthetic orgs, test-only grant and existing allocation fixture. Trace a real specialized page and the engine view permissions. | Unentitled, eligible, ready and revoked states, direct access denied, old BYO behavior intact. | Disable test adapter. |
| C • Durable work | Characterize fairness and lease loss before adding infrastructure. Extend graph gate for Rust when verified. | Item 201 served, 25 held jobs cannot hide the next eligible job, stale A fails after B succeeds. Rust-only diff exercises gate. | Gate selector, keep history and settle pending intents. |
| D • Product contract | Two products, one bundle, one allocation and a private variant. Manifest and capacity check. | Second product reuses slot. Replay does not double grant. No paid side effect. | Disable new catalog entry, retain receipts. |
| E • Ops and agent | Fake hosting provider, one constrained desired-state reconciler, one outbound agent fixture. | Reboot mid-install, bad digest, stale generation and provider timeout tested. | Freeze controller, select compatible known-good artifact. |
| F • Runtime | One managed and one portable build of the same source plus an independent Vault invocation. | Local test trigger and delivery while management is blocked. Revoked management cannot return. | Disable new capability or release pin. |
| G • Authority | Takeover and restoration state machine with a fake provider and fully simulated SSH delivery. | No simultaneous authority, no secret inheritance, no duplicate publication, no actual disk wipe. | Safe cancellation before the irreversible point, otherwise hold for review. |
| H • OVH pilot | Isolated runtime, current Supabase, one measured cache experiment. Keep existing runner isolated. | Cold/warm and failure comparison, correct internal route denial, one scheduler and rollback test. | Controlled pause, restore one prior writer under fresh epoch. |
| I • Builder | Capability catalog and AI plan simulation on one private example. | Approval invalidation and denied real deploy. No network send or charge. | Keep drafts only. |
| J • Before selling, later | Confirm commercial terms, reseller obligations, hosting SKU and costs. Real restore drill on explicitly disposable host. Payment and capacity limits. | Written rights, separately authorized operations, actual invoices, recovery proof and one internal rehearsal. | Keep external purchasing, hosting mutations and authoring disabled until resolved. |

**No optional bloat now.** No Kubernetes, Kafka, Redis cluster, separate paid monitoring suite, external workflow manager for company Ops, new LLM per customer, second paid VPS per installation or rewrite of all TS. A measured problem can reopen any optional technology decision. A single failure domain is a known limitation of the pilot.

### Engineering constitution to merge at the existing canonical locations

- **Every session, every request and every coherent change.** Follow `AGENTS.md`, `CLAUDE.md`, current issue banner, decision log and actual handoff. Obey ADR-174 and load applicable Matt Pocock guidance before each step. Use Graphify as the first relationship map after governance reads. Verify the decisive source and tests. Never replace targeted navigation with a blanket project scan.
- **Graph procedure.** Inspect branch, HEAD, worktree, ignored graph output and freshness. Use `graphify update .` when code changed, removed or moved, then `graphify query "planAutomation" --budget 600` or the relevant symbol. Requery after the change, at handoff and when required after commit. A read-only request can reuse a current graph. Inspect pre-commit work independently of the commit stamp. Preserve curated graph and existing hooks. A code refresh does not guarantee semantic documentation freshness. No unapproved source upload. Missing graphs are disclosed and repaired, never faked.
- **Graph findings.** Name hyperedges actually used or record none. State files reached beyond text search or none. Distinguish EXTRACTED from INFERRED, verify inferred edges in source, identify unintended new dependencies and correct them. Respect a single writer per checkout. Never override the shrink guard to make a report pass.
- **Zero spaghetti in touched behavior.** Describe the invariant and its owner. Pin external behavior with a failing test. Extract one deep module, reduce its interface, keep policy out of transport, isolate SDKs in adapters and remove duplicate responsibilities once equivalent behavior is proven and repository rules permit. Block new dependency cycles, unbounded collections, repeated business policy and hidden side effects. Avoid unrelated rewrites. Use the deletion test. If a wrapper disappears without moving meaningful complexity to a caller, question the wrapper.
- **Engineering loop.** One observable red → green → refactor cycle per behavior. Verify untrusted inputs including model output. Protect tenant isolation, replay, rejected access, bounded work and explicit failures. Test non-happy paths and observe resources. Review a complete diff, test rollback, preserve local rules and branch ownership. No batch model processing under the existing rule.
- **Skills.** Keep the 17 repository skills in `.claude/skills/` under ADR-174. Do not overwrite with a second upstream installation. Use the matching grilling variant, domain-modeling, codebase-design, improve-codebase-architecture, tdd, diagnosing-bugs and code-review. Follow user-trigger and existing UI rules. Use approved n8n product skills. Load the short routing policy every session. Fetch full content only for matching skills. A skill cannot authorize a paid or live action.
- **Specialists.** Use the reviewed project sources in `.agents/skills/`. Check the V5 archive `REMASTER-PLAN/inputs/2026-12-20-implementation-v5/` and its manifest as candidate references. Audit version, source, license, scripts, privacy, duplication, hooks and project distribution. Install missing approved skills through the current project channel at the existing session boundary. Do not edit a vendored copy in place. Verify real discovery in a clean session before claiming success.
- **Routing shorthand.** API → `uwu-api-contracts`, [OpenAPI](https://spec.openapis.org/oas/latest.html) and [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html). Data → `uwu-data-jobs` and [Supabase](https://github.com/supabase/agent-skills) PostgreSQL guidance. Cache → [Redis](https://github.com/redis/agent-skills) core, connections, security and observability. Rust → [Apollo Rust practices](https://github.com/apollographql/skills) with `uwu-ops-handoff`. CI and Ubuntu → `uwu-build-linux` with [GitHub Actions guidance](https://docs.github.com/en/actions/reference/security/secure-use). Engine builds, media and authoring → `uwu-product-runtime` plus [n8n skills](https://github.com/czlonkowski/n8n-skills). Project recall → `uwu-project-memory`, [Graphify](https://github.com/Graphify-Labs/graphify) and approved [Claude-Mem](https://github.com/thedotmack/claude-mem).
- **Permanent memory.** At integration merge a short rule into existing CLAUDE.md sections and use pointers from AGENTS.md and the active project entry points. Keep one routing index. One branch owner updates ISSUES, ROADMAP, CHANGELOG, DECISIONS when warranted, the glossary, overview and handoff as required. Append exactly one session block in the existing log schema. Store only project-scoped, non-sensitive pointers in approved Claude-Mem. Never copy credentials, customer data or unrelated transcripts. Verify retrieval with a fresh harmless question. No automatic external sync.
- **Gates.** Verify current scripts first. Typical checks are focused Vitest and SQL tests, `npm run memory:test`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run memory:strict` and `git diff --check`. Add UI, media, security and worker checks appropriate to the actual change. For a new real Cargo workspace use formatting, Clippy and locked tests. A review-only handoff is not a reason to run deployment gates on someone else's branch. Distinguish passed, failed and unrun.

### Review work product required from the receiving agent

Give a prioritized recommendation with reasons. Each row needs **one reality status** (verified existing / partial / new / conflict / unknown) and **one engineering verdict** (keep / change / reject / defer). Cite code, ADR or a reproducible test. Supply your own alternative where it improves fit, state a cost assumption and name the acceptance test. No silent omissions. Explicitly challenge the design where it overbuilds for zero paying users.

| ID | Responsibility | Decision to challenge | Minimum evidence or test |
|---|---|---|---|
| R01 | Platform and business model | Can one subscription, several products and commissioned work share the same product contract? | Name the business owner and three test journeys. Preserve existing terminology. |
| R02 | Dashboard and identity | Does the UI match the policy in server actions, sockets and direct database reads? | Tenant B and a viewer cannot see a managed URL, graph, key or an owner-only action. |
| R03 | TypeScript boundaries | Which module owns each rule, and what duplicate could be removed? | Trace one command from UI to durable result, list the smallest safe seam. |
| R04 | Commerce and allocation | Can repeated grants or bundle changes trigger extra orders? | 50 repeated test events, one paid slot simulation, one fulfilled grant, zero real charges. |
| R05 | Capacity and fleet | How does one server admit a second product? | Insufficient scratch or memory produces a visible wait or upgrade choice and no purchase. |
| R06 | Managed versus self-managed | Can Root bypass the transition via console, recovery or a support channel? | Prove a private managed state and a customer OS after simulated takeover. |
| R07 | Rights and cancellation | Which rights survive disconnect and how do grants interact? | Cancel one grant, keep a second valid grant, reject an expired capability. |
| R08 | Handover | What happens to in-flight jobs and schedules? | An old worker, old callback and stale managed pass fail. Remote acceptance remains visible. |
| R09 | Rebuild | How can we recover if the agent and OS are gone? | Mock provider timeout, verified clean enrollment, no inherited keys, cursor review, no replay. |
| R10 | Two editions | Is the package truly usable outside managed mode? | Fresh fixture plus local scheduler and sink. List every dependency that remains remote. |
| R11 | Agent vs Vault | Does a product node have any management authority? | Standalone paid call works without agent. Management commands fail. |
| R12 | Function gateway | Where is each algorithm executed and metered? | Compare local, hybrid and private, test replay, quota and an unavailable remote function. |
| R13 | AI Builder and inference | What can an end user author under the approved terms? | Simulator blocks an unsupported target and a changed approval. Report actual cost model. |
| R14 | Product execution | Does the model cover a second non-media product? | Exercise one synthetic clip and one daily report without real sending or a second VPS. |
| R15 | Data and Redis | Which store is authoritative after a restart? | Cold cache, cache loss, tenant denial, restored durable state and bounded memory. |
| R16 | Events and retries | Can a stale claim or late response repeat a visible action? | Test item 201, held head of queue, two workers, lost acknowledgement and terminal ordering. |
| R17 | OVH and builds | What must stay on Cloudflare during testing, and why? | Map every runtime duty, one writer, no credential leaks and one tested rollback. |
| R18 | Delivery and governance | What should we simplify, defer and do first? | Give a prioritized executable backlog, graph evidence, skill gaps and a measurable next slice. |

**Conflict format for the owner** — «المسجّل في [المرجع] بيقول … وطلبك الحالي … . الأثر على العميل أو التكلفة … . أوصي بـ … لأن … . البديل … . تختار إيه؟ هكمّل الجزء المستقل …». Only ask if the branch and owner instructions leave a material conflict unresolved.

**Close the review** with (a) what already works, (b) what you would simplify or reject, (c) the specific product or rights conflicts requiring the owner, (d) three independent small changes ranked by benefit and risk, (e) first test and acceptance measurement for each, (f) Graph findings, applied skills, executed and skipped tests, unverified assumptions and rollback. Report a review honestly even if the active implementation is still the YouTube slice.

## 13 • Pinned evidence map and graph findings

The reviewed reference is c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd. It was four commits ahead of the original V5 baseline when compared. These links are entry points. The active workspace, not an older line number, determines the actual implementation. The owner’s current test-stage and execution instructions supersede planning assumptions. Do not infer active production behavior from the presence of a file.

| Evidence | Check before changes |
|---|---|
| [Entry points and current task](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/AGENTS.md#L3-L19) | ADR-173 is one product workstream. The platform mandate has its own acceptance criteria. |
| [Historical handoff](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/REMASTER-PLAN/HANDOFF.md#L3-L21) | V5 is archived as a proposal. Preserve any unfinished independent work. The owner now asks for V6 review followed by compatible implementation. |
| [Dashboard evidence](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/docs/plans/2026-12-20-youtube-official-source.md#L452-L474) | Before a language rewrite inspect actual Range work and authorized rendering. Existing W-202 and W-203 are leads, not measurements from this review. |
| [Existing V5 classification](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/docs/plans/2026-12-20-youtube-official-source.md#L492-L514) | Historical profiling attributed 65% of one 950-second run to FFmpeg. Reproduce on a fixture before extrapolating. |
| [ADR-174](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/DECISIONS.md#L2235-L2258) | The existing 17-skill pack is deliberately vendored. Avoid duplicated installs. |
| [Graph and memory](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/CLAUDE.md#L45-L74) | Keep the evidence requirement and one append-only session block. |
| [Graph filter](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/scripts/graph-stamp.mjs#L11-L20) | The extension test excludes .rs. Reproduce on the installed extractor and add a regression test before extending it. |
| [ADR-080 and ADR-081](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/DECISIONS.md#L831-L850) | Separate customer installation from managed n8n. HostingProvider already exists. |
| [PRD-11](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/ISSUES.md#L104) | Check exact commercial terms for resale and workflow transfer. |
| [W-31](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/ISSUES.md#L329) | Provider assumptions remain to be verified. Never convert a catalog observation into a paid request. |
| [Provider contract](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/hosting/port.ts#L65-L73) | The visible port has probe, create, get and cancel. Add a separate reimage capability after validation. |
| [Contabo adapter](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/contabo/adapter.ts#L177-L204) | Reuse the real allowlist and adapter. Keep one writer during the transition. |
| [Billing screen](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/app/%28dashboard%29/billing/billing-view.tsx#L12-L18) | No live charging assumed. Use a fixture adapter. |
| [Capability registry](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/engines/registry.ts#L91-L105) | Managed servers and AI Builder are marked soon. Test presence and access before showing a control. |
| [Specialized route](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/templates/pages.ts#L14-L17) | Keep the content-repost identity and /workflows/long-to-shorts mapping. |
| [Catalog](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/templates/catalog.ts#L46-L56) | The same entry can be soon in the registry while having runtime code. Distinguish built, listed, available and entitled. |
| [Connected engine actions](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/app/%28dashboard%29/engines/workflow-actions.ts#L51-L101) | Preserve customer-owned graph viewing, deny it for new private managed engines. |
| [Connection read model](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/workspace/map.ts#L100-L112) | A connection exposes baseUrl. Introduce a purpose-specific summary before adding managed resources. |
| [Workspace readers](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/workspace/load.ts#L73-L124) | Measure broad reads and avoid fetching disjoint lists for a single status summary. |
| [Scheduling](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/automation/watch.ts#L29-L71) | A query reads 200 enabled rows without a traversal cursor. Test stable 201 and 1001 cases before proposing a fix. |
| [Due work](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/automation/watch.ts#L153-L197) | Test the first ten already handled videos and 25 currently leased jobs ahead of an eligible one. |
| [Existing tests](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/automation/watch.test.ts#L57-L84) | Preserve newest-at-enable and prevent historical backfill. |
| [Worker claims](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/automation/conductor.ts#L146-L168) | Claim checks updated_at, shown final write scopes by organization and ID. Exercise stalled-worker completion. |
| [Job schema](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/supabase/migrations/0028_automation_sources.sql#L181-L201) | Reuse uniqueness on automation and video, inspect due index. |
| [Run facts](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/live/run-ingest.ts#L17-L31) | Reuse signed tenant-bound, version-aware progress. |
| [Model connection check](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/engine-model/gateway.ts#L60-L81) | Verify a different grant-based contract for standalone functions. |
| [Model pass lifetime](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/engine-model/pass.ts#L10-L19) | Current three-hour lifetime does not establish immediate revocation. |
| [Credentials](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/secrets/vault.ts#L4-L12) | Separate credential storage from callable Vault Functions. |
| [Publication state](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/publishing/scheduler.ts#L9-L25) | Separate remote accepted schedules from locally held work. |
| [Data transfer](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/src/lib/publishing/clip-fetch.ts#L72-L84) | Measure skipped bytes and true Range serving before changing upload paths. |
| [Portable setup](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/addons/media/README.md#L224-L248) | Local and dashboard run keys differ. Prove portable installation end to end. |
| [ADR-166 and ADR-167](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/DECISIONS.md#L2039-L2055) | Keep existing hook and thumbnail craft while testing new functions. |
| [ADR-095](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/DECISIONS.md#L1049-L1057) | Inventory runtime duties before any writer moves. |
| [Production runtime shape](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/worker/index.ts#L64-L102) | Trace internal routes, sockets, health, publishing and automation dispatch together. |
| [Live rooms](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/app/worker/room.ts#L7-L27) | Preserve organization isolation and reconnect behavior. |
| [ADR-102](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/DECISIONS.md#L1221-L1230) | Preserve development separation and SQL harness gates. |
| [Repository scripts](https://github.com/godinfinity19/UwU/blob/c454d743bbbbe366d75e7d9fe4ce8d35810ed6bd/package.json#L16-L33) | Validate against the real local tree and distinguish tested from unrun. |

**Graph findings.** Graphify 0.9.31 rebuilt a temporary focused projection of 29 source and schema files, 434 nodes, 590 links and 22 communities. It contained zero hyperedges. EXTRACTED edges include `planAutomation → dueJobs`, `planAutomation → enabledAutomations`, `HostingProvider → createServer` and `answerModelAsk → connectionStands`. Source review confirmed the implications in the table. No file is claimed as uniquely discoverable through a hyperedge, and no inferred relation is presented as verified. This is a focused source review. No application code or live server was changed to produce it. Re-run the full local graph in the receiving checkout and compare coupling around each actual edit.

## 14 • Start now, then keep moving

Read the current branch constraints once. Fill the 18 verdicts succinctly. At a minimum name the best existing implementation to preserve, the most expensive design to avoid and the smallest test that could prove you wrong. Then implement the highest-value compatible slice without waiting for a routine reply. If the active product deadline constrains the order, keep that work moving and select only independent compatible changes. A safe first candidate is a standalone graph freshness regression plus a fixture proving an entitlement or queue boundary. Do not enable billable adapters, touch a live server, make outbound publications or change protected accounts under this handoff. Leave evidence of what was actually executed, what is next and which decisions still need the owner.
