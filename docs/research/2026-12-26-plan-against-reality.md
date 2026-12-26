# The plan against reality: first look after the mends

26 December 2026, Cairo. Written by the session that holds the branch.

The plan is `NewVisionRust/MASTER-PLAN.md` (V6). Its folder is a received document and is never edited, so its worksheet
`REVIEW.md` is answered here. An earlier answer, `docs/research/2026-12-20-v6-review.ar.md`, refused or put off the API's
move, Redis, the two editions and the Builder. The owner has since ordered the whole plan, without the GPU server, so this
file judges by what stands today.

## What was looked at

- **Tree:** the second release at `a474fefc`, clean, on the session's machine. It is not on GitHub and not deployed. Both
  sites serve `29ade220`; `main` is one commit of documents ahead of that.
- **Evidence:** the code and its tests, file by file; the runs named under "Close the loop"; the reports of two trials of
  Rust Agent on the OVH server; the adversarial review's four passes and last look.
- **Words, used strictly.** *Live*: in use on production today. *Placed*: on the production server, serving nobody.
  *Tested*: a test or a trial that was run and passed. *Not verified*: no proof yet, with how it would be measured.
- **The pilot:** no live customers and no paid orders, in the words the plan was handed over with. The two engines that
  run are the owner's own: customer zero's and the reviewer's.
- **One writer** of the memory files: this session (ADR-047). Paths below are under `app/src/lib/` unless they say more.

**Best existing design to keep.** The journal of authority: one row a server in PostgreSQL, one generation number that only
grows, one list of allowed moves that the database and Rust Ops both read, and every outside effect written down before it
is sent. An answer that was lost is asked about and never sent again. The rest of the plan leans on it.

**Costliest idea to reject now.** A fleet manager (pools of servers, staged rollouts, settings with releases of their own)
and a GPU service, before one managed customer exists.

**The simpler solution, and why it is enough.** One server at a time, on the operator's word, with the agent taking a bad
release back by itself. It passed twice on a whole machine and costs nothing while there is nobody to serve.

## The three promises of the plan

| Promise (§1) | Where it is held | Named proof | Standing |
|---|---|---|---|
| Paying twice for products that fit together never orders two servers | `products/placement.ts`, `entitlements/capacity.ts`; one order an allocation in the journal (ADR-180); `ops/hosting-door.ts` | `two-products.test.ts` "share one server, once each, however often the grant is delivered"; `placement.test.ts` "puts a second product on the server the first one runs on, each with what its release reserves"; `runtime/ops/tests/simulation.rs` `never_orders_a_second_server_and_ends_where_it_should_or_with_a_person`; `hosting-door.test.ts` "orders nothing for a server that is there already: its record has an address, and the provider holds nothing under its name" | Tested. Never with a real provider's order (`W-31`, `W-276`) |
| Taking control of the server silently cancels neither the hosting, nor a product, nor a paid Vault call | Rights in `grant_events`, authority in `ops_allocations`; neither writes the other | `app/src/test/sql/rights-and-authority.test.ts`: "leaves every right, install and Vault call of its organization as it was at each step, and never cancels the hosting"; "sells its organization a Vault call at every step, whoever runs the server"; "moves no server, and asks its provider for nothing" | Tested on a real PostgreSQL. Used by nobody yet |
| Access to one organization gives none to another | Row rules and grants in the database, the organization's id in every server query, a live ticket for one room | `app/src/test/sql/{tenancy,tenant-links,sealed-keys,api-functions,default-privileges,vault-door}.test.ts`; `access.test.ts` "answers another organisation’s private release as one that does not exist, whatever it was granted"; `status-cache/cache.test.ts` "never answers one organization or role with another’s"; `app/src/app/api/live/ticket/route.test.ts` | Tested and live |

## R01 to R18 at a glance

| ID | Responsibility | Reality | Verdict | Live today |
|---|---|---|---|---|
| R01 | Platform and business model | partial | keep | Long to Shorts, for the owner alone |
| R02 | Dashboard and identity | verified existing | keep, one change before the first managed customer | yes |
| R03 | TypeScript boundaries | verified existing | keep | yes |
| R04 | Commerce and allocation | verified existing | keep | nothing is sold |
| R05 | Capacity and fleet | partial | keep capacity, defer the fleet | no |
| R06 | Managed or self-managed | partial | keep | no |
| R07 | Rights and cancellation | verified existing | keep | nothing is granted |
| R08 | Handover | verified existing, up to the seal | keep | no |
| R09 | Rebuild | partial | keep | no |
| R10 | Two editions | partial | keep | no |
| R11 | Agent and Vault | verified existing | keep | Vault Runtime placed, with no key |
| R12 | Function gateway | verified existing, in tests | keep | its door is shut |
| R13 | AI Builder and inference | partial | defer its page | no |
| R14 | Product execution | verified existing, in tests | keep | Long to Shorts only |
| R15 | Data and Redis | verified existing | keep, Redis for its one job | PostgreSQL live, Redis placed until the switch's last step |
| R16 | Events and retries | verified existing | keep | yes |
| R17 | OVH and builds | partial | keep | database, engines, media, Rust Ops live; the API placed |
| R18 | Delivery and governance | verified existing | keep | this file and the register |

## Each one, with its proof

### R01 Platform and business model
- **Proof.** One contract for every product (`products/manifest.ts`, `manifest.test.ts`). Three journeys: Long to Shorts,
  live on both engines with media 0.20.0; a daily report from rows with no video (`templates/daily-report/`); a private
  edition for one organization (`two-products.test.ts` "runs for its organisation at its due moment, to one receipt", "is
  not listed, installed or run for another organisation that holds the same product").
- **Who pays.** The organization, for a server and for a product, as two things that end apart.
- **Not verified.** A real subscription, invoice or refund: no payment provider is connected. The catalogue's six entries
  all still say "Soon". Measured by the first paid test order, once the owner has decided `PRD-73`.
- **Next.** The owner's decisions of `PRD-73` as one list, not one by one.

### R02 Dashboard and identity
- **Proof.** Every server action opens with the person's session and a named capability and writes with the organization's
  id: `(dashboard)/engines/{actions,workflow-reads}.test.ts`, `org/session.test.ts`. A person can call the database's API
  directly, so the database holds the same rule by itself (the SQL suite). The live socket's ticket is minted from the
  person's own memberships for one room.
- **The hole.** `viewEngineWorkflow` shows any member the shape of any connection's workflow. That is right for an engine
  the customer owns (ADR-075) and wrong for one we manage (ADR-080, `GLOSSARY.md`). Nothing in the code tells the two
  apart. It cannot happen today, because nothing writes `managed_servers.connection_id` (`W-263`).
- **Next.** Slice 2 below, before the first managed customer.

### R03 TypeScript boundaries
- **Proof.** Ten area documents (`docs/areas/`) name the owner of every folder, and a push fails when one of them and the
  tree disagree (`scripts/area-map.mjs`, ADR-240). The review measured 1,481 files, no import cycle at run time, 7 exact
  copies of twelve lines or more, and 1,996 English and 2,081 Arabic texts with none missing. The rights
  (`entitlements`, `products`, `vault-functions`) import nothing of the servers' modules but the shared part of a door
  (`ops/door.ts`), and `ops`, `hosting` and `contabo` import nothing of the rights.
- **One command traced: publish a clip.** The window (`workflows/publish/`), the action, `publishing/publisher.ts`, the
  platform's channel (`publishing/channels/`), one `publications` row that is unique by clip and account, the platform
  asked until it says how it ended, the Processing page told by `publishLive`. The smallest safe seam is the channel: a
  new platform is a new channel, never an `if` in the publisher.
- **What can be simplified.** The start of a run is written in three places; `lib/engines` has a barrel nobody uses; every
  page carries every sentence of both languages. Between whole folders of `app/src/lib` there are 26 pairs that import each
  other, twelve of them with `publishing` on one side: there is no cycle of files at run time, so nothing breaks, but the
  two folders of such a pair can only be moved together.

### R04 Commerce and allocation
- **Proof.** `grants.test.ts` "grants once for an event repeated fifty times", "refuses an event whose key was used for
  other contents, and says so"; `store.test.ts`: a grant from the test source is refused in a build that is sold;
  `placement.test.ts` "is not doubled by a grant event delivered again: one install for each product the bundle names".
  Rust Ops: `never_orders_again_once_an_earlier_authority_ordered`,
  `never_orders_again_after_an_order_whose_answer_was_lost`, `lets_one_of_two_controllers_send_the_same_order`,
  `two_runners_order_each_server_once_and_bring_every_allocation_where_it_should_be_or_to_a_person`.
- **Found by this look and closed.** The hosting door looked for a server by its name only, so one that was there under
  another name could have been ordered again. A record that has an address is refused now (`127f9cd5`).
- **Not verified.** A real order: none was ever sent. Measured on the first server that is really bought.

### R05 Capacity and fleet
- **Proof.** `capacity.test.ts` "names every resource that would run out, in one fixed order", "fits exactly up to the
  server’s size and not one unit past it"; `placement.test.ts` "says what is short when the second product does not fit,
  and nothing else".
- **Not built.** The visible wait or upgrade choice: the customer's Servers page is one locked "Soon" card. No pools, no
  staged rollout; the agent's own program is not updated after its first boot (`W-221`).
- **Next.** Deferred until there are servers to manage.

### R06 Managed or self-managed
- **Can Root go round it?** While we manage a server nobody but the company holds Root, and the provider's panel is the
  company's own account. A person's moves go through `ops_ask`, which reads the membership itself, asks for a sign-in of
  the last ten minutes and is granted to nobody until the owner's page is approved
  (`app/src/test/sql/ops-asks.test.ts`). `runtime/ops/tests/authority.rs`:
  `reaches_root_only_after_the_companys_access_is_revoked`, `refuses_a_cancel_past_the_irreversible_point_by_name`,
  `keeps_a_self_managed_server_the_customers_through_reboot_logout_agent_loss_and_outage`.
- **What is missing, plainly.** After the seal nothing conducts the hand-over: the company's access revoked and the
  customer's host verified both wait as `Unconducted` in `runtime/ops/src/handover.rs` (`W-220`). Both trials on OVH made
  these two moves by hand and reported the export as waived. Nothing builds an export and nothing takes the customer's
  public SSH key. The owner put the export off until it has a price (21 December): settled, not asked again.
- **Not verified.** A provider's own console or rescue system against a managed host. Measured on the first real server.

### R07 Rights and cancellation
- **Proof.** `grants.test.ts` "keeps a direct grant when the bundle covering the same product is revoked", "ends a right at
  its grant’s end, and keeps the grant for its history", "never reopens a revoked grant, whether replayed under its first
  key or sent under a new one", "holds a revoke that arrives before its grant, so the grant is born revoked".
- **What survives a transfer:** the hosting, a product whose release allows a handed-over copy (`access.test.ts` "is its
  owner’s without anybody being asked, and is held through no grant"), and paid Vault calls. **What ends:** our
  management, healing and updates, and the managed identity of the installs (`two-profiles.test.ts` "cannot run again, for
  a new day or an old one, and does not turn to the customer’s own side").
- **Not verified.** A grace period: the plan leaves it open and nothing in the tree has one.

### R08 Handover
- **Proof.** A stop of every start at once, a drain, a review by a person where an effect is unknown
  (`ops/{freeze,drain,start-fence,review,stops}.test.ts`). `runtime/ops/tests/handover.rs`:
  `seals_only_on_a_drain_reported_with_nothing_unknown_and_the_export_verified_or_waived`,
  `sends_a_drain_that_left_an_effect_unknown_to_a_person_and_drains_again_on_their_word`. What is old fails:
  `refuses_any_event_written_against_an_older_revision`, `refuses_a_plan_made_under_an_older_generation`,
  `engine-model/gateway.test.ts` "refuses a pass whose connection is gone, is another organisation's, or is no n8n
  engine", `automation/conductor.test.ts` "writes nothing over the job once another delivery took it after the hold
  ended". On OVH: 3 min 21 s and 3 min 23 s.
- **Weak.** Work that waits on a server already handed over asks again every hour for ever (`W-220`); twenty silent
  servers can take every drain slot of a minute (`W-275`).

### R09 Rebuild
- **Proof.** `runtime/ops/tests/restore.rs` `asks_the_provider_what_became_of_a_lost_reinstall_once_its_lease_ended`,
  `sends_a_reinstall_again_only_once_the_provider_says_the_first_never_reached_it`; `authority.rs`
  `never_sends_a_second_reinstall_while_the_first_is_unknown`,
  `returns_to_managed_only_through_a_verified_rebuild_and_an_explicit_resume`; `returns_simulation.rs`
  `wipes_a_server_once_at_most_while_its_owners_approval_stands_and_brings_back_only_its_new_host`. In the second trial
  the machine was wiped, made anew and enrolled in 72 seconds, and managed again after 11 min 37 s.
- **Not verified.** Contabo's own reinstall (`W-276`): both trials used a made-up provider. A wrong word of the operator
  is believed (`W-313`). Measured on the first Contabo server, which the owner has to let go of first.

### R10 Two editions
- **Proof.** `two-profiles.test.ts` runs the same cases on both builds; the portable copy "wakes, delivers and keeps its
  receipt with every port of the company refusing, and never asks one" and "says exactly which function it has not and
  why, and reports on". Build, scan, package, install and update each have a suite (`products/profiles/`).
- **What stays remote.** The hearing and the media analysis. So the portable Long to Shorts cannot make a clip today
  (`W-316`), and it was never tried on a real n8n.
- **Next.** The owner's decision in `PRD-73`: wait until hearing can be handed over with it, or sell it on its own.

### R11 Agent and Vault
- **Proof.** Two programs, two identities, two networks. `vault-functions/invoke.test.ts`: "refuses a management identity,
  so a server’s own key buys nothing here", "runs a standalone paid call for a consumer and charges it once".
  `runtime/vault/tests/r11.rs`: `there_is_no_door_but_the_three`,
  `without_the_key_nothing_but_the_health_check_answers`, `a_secret_others_may_read_is_not_taken`,
  `one_function_of_each_placement_and_no_other`.
- **Live.** Vault Runtime stands on OVH beside customer zero's engine since 1:37 AM, 26 December, with no key.
- **A host nobody hears from.** The agent alone may ask, so a host that fell silent was nobody's to notice. Mended
  (`219b63d7`, migration 0060): the minute names, once each, a host silent for six hours and a release not ended after a
  day. `ops/missing-agents.test.ts` "is told to a person, every server of the minute’s in one line", "asks nothing while
  no agent may ask"; `app/src/test/sql/ops-silent-hosts.test.ts` "is named again once it had come back and stopped again",
  "is undone with every host and every release still there, and each host still answered".

### R12 Function gateway
- **Proof.** `vault-functions/invoke.test.ts`: "answers the same request id and body from the record, without running or
  charging again", "refuses the same request id with another body as a conflict", "refuses before executing once the quota
  is spent, and still answers what it already did", "refuses a consumer revoked after its call, even for the stored
  answer", "refuses a disabled function". Placement and an unreachable company, in `runtime/vault/tests/`: `r12.rs`
  `local_leaves_nothing_and_charges_nothing`,
  `hybrid_sends_the_window_alone_and_times_the_moments_from_what_it_kept`,
  `with_the_door_unreachable_the_local_function_goes_on`, `the_log_holds_no_input_answer_token_key_or_id`; `chain.rs`
  `an_answer_lost_after_it_was_recorded_is_read_back_and_charged_once`. The company's side is metered in one ledger
  (`vault_invocations`, `app/src/test/sql/{vault,vault-store,vault-door}.test.ts`).
- **Not verified.** A real model behind the door and Cloudflare in front of it. Measured by one real call after the API
  has moved.

### R13 AI Builder and inference
- **Proof.** `workflow-builder/approval.test.ts` "keeps a real target blocked even with a valid approval for it", "expires
  at its moment"; `check.test.ts` "refuses arbitrary code and arbitrary addresses, wherever a plan puts them", "refuses
  excess fan-out, too many steps and a cost over the ceiling"; `simulate.test.ts` "runs the example on fixtures, records
  the send as would send, and sends nothing".
- **The cost model as it is.** `check.ts` counts the worst case in units before anything runs, and an approval carries a
  ceiling. In money it is not measured.
- **Verdict.** Deferred: no page uses it, and what a customer may author under n8n's licence is not settled (`PRD-11`).

### R14 Product execution
- **Proof.** One report and one private edition run beside Long to Shorts on one server, with no video, no real sending
  and no second server (`two-products.test.ts`, "changes nothing a customer sees: both products are still soon"). The
  clip itself is made by the media service's own suite on made-up films.
- **Not verified.** Where a report is really delivered (mail, a message, a sheet): an owner's decision in `PRD-73`.

### R15 Data and Redis
- **Which store is right after a restart:** PostgreSQL, always. Copies are taken every hour and every night, encrypted off
  the server, and one was restored whole.
- **What Redis would do.** One thing: keep a workspace's status summary for fifteen seconds. Rights, metering, queues and
  locks never touch it (`status-cache/{cache,redis-store,index,writes,resp}.test.ts`).
- **Measured, and it earns its place.** Our rule: a kept answer at least 30 % faster at the middle, and a first read at
  most 20 % dearer at the 95th. On OVH it failed three times of three first: about 60 % faster, and 36 to 42 % dearer, for
  two questions that only the cache asks stood in the visitor's way. Mended (`6d055604`, `7d5ebb5e`), it passed there three
  times of three:

  | 26 December, Cairo | No cache, ms | Kept, ms | Not kept, ms | Kept, at the middle | Not kept, at the 95th |
  |---|---|---|---|---|---|
  | 4:32 AM | 7.3 / 11.0 | 3.2 / 5.4 | 7.0 / 11.0 | 56.8 % faster | 0.1 % less |
  | 5:02 AM | 7.6 / 11.3 | 3.3 / 5.4 | 7.3 / 10.5 | 55.9 % faster | 6.9 % less |
  | 5:32 AM | 7.5 / 11.1 | 3.3 / 5.4 | 7.2 / 10.7 | 56.2 % faster | 3.0 % less |

  Each pair is the middle and the 95th. It is turned on as the last step of the live switch, and off by one empty setting.
- **Not verified.** The cache with many people asking at once.

### R16 Events and retries
- **Proof.** `automation/watch.test.ts` "gives the 201st automation its job by the second minute", "serves 1,001
  automations within the minutes their count asks, and starts over after the last", "names the jobs behind the ones a
  delivery still holds: a minute’s worth of long steps leaves the others their turn"; `automation/conductor.test.ts`
  "asks again under the same key, so a start whose answer was lost is the run it began (ADR-202)";
  `runtime/ops/tests/reconcile.rs` `takes_over_a_command_whose_holder_outlived_its_lease`,
  `finds_an_order_whose_answer_was_lost_instead_of_ordering_again`;
  `app/src/test/sql/{ops-journal,ops-dispatches,publishing}.test.ts`. A clip goes to an account once, held by the database.
- **Found here and mended.** A send whose process died stood at `uploading` for ever: one clip had since 5 December, and
  nobody was told. The minute now ends it an hour after its last sign, says that nobody could see whether it arrived, and
  leaves it to a person, since an automation would have sent it a second time (`52fd5eac`).
  `publishing/cut-off.test.ts` "ends one last touched over an hour ago: failed, in words that say it may be up", "leaves
  one whose sender wrote between the read and this end, that it is up or only that it goes on".
- **Weak.** A container that Instagram no longer knows is told in the words of a timeout; it is never sent again by
  itself. A last step whose answer is lost on Facebook, X, Pinterest or Snapchat still reads as a failure (`BUG-72`).

### R17 OVH and builds
- **What stays on Cloudflare, and why.** The name and its protection, the public site (it must open when our server does
  not), the live rooms, the one-minute clock and its queue, the shared limits and hearing. The rest moves.
- **One writer.** `API_HOME` says who answers, `worker` or `ovh`, and only the Switch workflow changes it. The minute's
  own calls follow it. Settings travel sealed and are opened only on the server.
- **Placed.** The API stands on OVH since 12:34 AM, 26 December, answers all thirteen questions of its door through the
  real tunnel and serves nobody.
- **Tried here whole.** The automatic return, by the repository's own script with its real clock and the server's own
  watcher: our server taken away a second after the switch, the Worker back by itself four minutes later, and nobody
  mailed. The workflow has a box for it (`drill`, `a474fefc`).
- **Not verified.** The same on the live site, and the live switch: slice 1. It waits for the Deploy, and that for the
  owner's answer on a card.

### R18 Delivery and governance
- What to simplify, defer and do first stands under "Three next slices" and "Close the loop".

## The plan's backlog in one line each

- **A, the review:** this file.
- **B, boundaries on two made-up organizations:** tested (`app/src/test/sql/tenancy.test.ts`, `access.test.ts`), with one
  hole left, R02's.
- **C, fair scheduling and a graph that reads Rust:** tested and live; the graph's gate takes `.rs`
  (`scripts/graph-stamp.mjs`).
- **D, two products, one bundle, one server and a private edition:** tested (`two-products.test.ts`).
- **E, the agent:** tested, twice on a whole machine: a restart in the middle, a bad release taken back, a stopped agent,
  a server nobody owns. On no customer's server.
- **F, one source and two editions, and a Vault call on its own:** tested for the report; half for Long to Shorts.
- **G, the change of authority:** tested up to the seal, both ways; the last two steps by hand.
- **H, the API and Redis on OVH:** the API placed, its return tried whole on stand-ins and not live; Redis measured,
  earned, and on with the switch's last step.
- **I, the Builder:** a tested library with no page.
- **J, before selling:** a restore was done for real; written rights, prices and invoices are the owner's to decide.

## What is live, and since when (Cairo)

| What | Since |
|---|---|
| Both engines on OVH | 8:43 PM, 24 December |
| Rust Ops on OVH, watching, no server in its journal | 12:05 AM, 25 December |
| The database, sign-in and files on our own PostgreSQL | 3:58 AM, 25 December (closed for 7 minutes, no write lost) |
| The engines in the encrypted copies | 12:27 PM, 25 December |
| Migrations 0056 · 0058 and 0055 · 0046 | 1:50 PM, 25 December · 12:29 AM · 12:33 AM, 26 December |
| Migrations 0054, 0057 and 0059, asked of by nothing until the Deploy | 4:38 to 4:40 AM, 26 December |
| Migration 0060, the same | 5:17 AM, 26 December |
| Database services 17 and media 0.20.0 | the night of 26 December |
| Placed, serving nobody: the API · Vault Runtime with no key · Redis | 12:34 AM · 1:37 AM, 26 December · 25 December |

## Decisions that are the owner's

None is asked again here. The answer on the open card about eight commit messages (the Deploy waits for it); the six of
`PRD-73`; n8n's written licence for a handed-over workflow (`PRD-11`); what stays of a deleted organization's data
(`PRD-61`); the customer's Servers page and the export's price, put off by their own word.

## Three next slices

| | Behaviour and owner | First test | Accepted when | Cost, risk, way back |
|---|---|---|---|---|
| 1 | The API answers from OVH (`origin/`, `infra/api`) | The switch's own proof: health, limits, a 70 KB post from both hosts | Both hosts healthy on the new home, the return tried once and seen | No purchase. The risk is a closed dashboard for a minute. The way back is one press of the same workflow, or by itself |
| 2 | A managed engine's inside is closed to its customer (`(dashboard)/engines`, `ops`) | A member of the organization asks for the shape of a workflow on a managed server and is refused; the same on their own engine is answered | The test, red first, and `managed_servers.connection_id` written where a server is taken in (`W-263`) | A day's work or less, nothing visible today. One commit to take back |
| 3 | A page carries only its own sentences, in one language | A measure of what a page sends before and after | The 256 KB of texts (76 compressed) fall by half or more, with no sentence missing | No purchase. The risk is a missing word on a page, held by the existing test that every key has both languages |

## Close the loop

- **(a) What already works.** Everything marked live above; fair scheduling; publishing once; the database's own walls
  between organizations; a server given away and taken back on a trial machine, with a person where an answer is unknown.
- **(b) What to simplify or reject.** No fleet manager and no GPU now. One place for the start of a run. Texts by page.
- **(c) Conflicts for the owner.** None is new. Those that are open are listed above.
- **(d) and (e) Three small changes and their first tests:** the table above.
- **(f) Evidence.**
  - **Runs.** On the first release `7b72b2ee`: types, lint, build, every page check, 6,615 app tests, the journal on a real
    PostgreSQL, the database stack, the scans: green; the media suite with one known red of 21 ms (`W-349`). On the second
    release's joined tree `f2d8ef03`: 6,800 app tests in 532 files and 848 pages, with the same red of the media suite and
    one more, a race inside a test of ours (`ade17f7b`). On `ac5ca57d`, after the review's last mends: types, lint, the
    tests of what changed, the Deploy's own, the Rust workspace, the journal, the scans, the build: green. On
    `a474fefc`: the 2,036 tests around the publishing mends, the Deploy's 291, types, lint, the scans, and 43 guards broken
    once each. By others: both trials on OVH, the three measures of Redis and the adversarial review.
  - **Skipped.** The whole app suite on `a474fefc` itself: after `f2d8ef03` only what each commit touches was run again. The
    Deploy runs all of it before anything ships.
  - **Graph.** Rebuilt at `5dc0d454`: 28,068 nodes, 64,553 links, 1,068 communities, no hyperedge (a code rebuild makes
    none). It gave what is said of folders under R03, which no text search shows. It reads no SQL (95 files, its SQL
    grammar is not installed) and gives 28 files no node, so it cannot see the database's doors: every claim about them
    here was read in the files. It was not relied on for any inferred link.
  - **Skills used:** `uwu-project-memory`, `uwu-ops-handoff`, `codebase-design`, `tdd`, `diagnosing-bugs`,
    `supabase-postgres-best-practices`.
  - **Assumed and not verified:** Contabo behaves as its reference says; an engine left alone for a customer behaves as on
    the trial machine; a visitor's large post keeps its length through both of Cloudflare's hops.
  - **Way back.** The site: the release before, by the same workflow. The API: `API_HOME=worker`. Each migration: its own
    undo, tried. The database: back to the old project only on the owner's word, since it loses what was written since.

The second look follows once the API serves from OVH.
