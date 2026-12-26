# The plan against reality: second look, after the move

26 December 2026, Cairo. Written by the session that holds the branch, after `2026-12-26-plan-against-reality.md`, which
looked at the plan (V6, without the GPU server) before anything of the last releases was live. That file holds the proof
of every responsibility; this one says what is different now, and what that shows.

## What was looked at

- **Tree:** the third release of 26 December, `852263cc`, and the two mends of `CL-348` and `CL-349` on top of it, which
  went live as the fourth, `e44c0096`, the public site at 11:59 AM and our own server at 12:01 PM (the third pass, below).
- **Evidence:** the first look's, plus what was done to the live site today: three Deploys, a restart of the whole server, a
  drill in which our server was taken away, the switch, and what the server and the error tracker said around each.
- **Words, used strictly,** as in the first look: *live*, *placed*, *tested*, *not verified*.

## What changed since the first look

| What | Then | Now, Cairo time |
|---|---|---|
| The dashboard and the API | placed on OVH, serving nobody | **live from OVH since 10:25 AM**. The first switch, at 10:06, was taken back after two and a half minutes on a false alarm of the machine that watched it (`ME-404`) |
| The automatic return | tried on stand-ins | **tried on the live site at 9:59 AM**: our server was taken off its door, and the site came back to Cloudflare by itself. The dashboard was away for 3 min 57 s, the public site never |
| The whole server going down | never tried with everything on it | **restarted at 9:22 AM**: the database answered after 1 min 47 s, and all fifteen services came back with nothing done by hand |
| A second road for names on the server | one name server | two, since 9:17 AM |
| Redis | measured, off | **on since 10:40 AM**, for the dashboard's summary alone: 3.9 ms at the middle for a kept answer against 9.3 without it, and 9.0 for one it does not hold; at the slowest twentieth 7.1, 13.9 and 13.0 |
| Vault Runtime | placed, with no key | **works since 10:41 AM** beside customer zero's engine: the first real call answered in 4.9 s with moments inside the window asked for, charged once; the same call again came from the record, the same id for other work was refused, and a stranger hears 401 |
| The doors of Rust Ops and Rust Agent | shut | **open since 10:53 AM** on our own server, under a release key made there: an unsigned order is refused, a signed one that names no allocation is refused too, and the agent's program is served whole. Rust Ops lists no server, since none was bought |
| A real video on media 0.20.0 | not verified | **done at 11:01 AM**: 46.3 minutes gave three clips in 6 min 45 s on the finished system, and nothing was published. It was started by the product's own code on our server, not from the page, so the page and an upload by hand are still not verified |
| What the server does when it is told to stop | half its time was waiting for programs that heard nothing (`W-365`) | **settled at 11:24 AM**: the media service hears the order, each engine has 40 seconds and came back in 13, and Docker's own settings are the repository's (`infra/host`). How long a whole restart takes now is not measured |

## The three promises of the plan

They stand as in the first look, on the same tests. The third is now live from our own server as well: the row rules, the
grants and the organization's id in each query did not move with the API, since they live in the database and in the code.
The first still waits for a real provider's order (`W-31`, `W-276`), which is a purchase.

## R01 to R18 at a glance

| ID | Responsibility | Reality | Verdict | Live today | Moved since the first look |
|---|---|---|---|---|---|
| R01 | Platform and business model | partial | keep | Long to Shorts, for the owner alone | no |
| R02 | Dashboard and identity | verified existing | keep | yes, from OVH | its one hole is closed |
| R03 | TypeScript boundaries | verified existing | keep | yes | no |
| R04 | Commerce and allocation | verified existing | keep | nothing is sold | no |
| R05 | Capacity and fleet | partial | keep capacity, defer the fleet | no | no |
| R06 | Managed or self-managed | partial | keep | no | no |
| R07 | Rights and cancellation | verified existing | keep | nothing is granted | no |
| R08 | Handover | verified existing, up to the seal | keep | no | no |
| R09 | Rebuild | partial | keep | no | no |
| R10 | Two editions | partial | keep | no | no |
| R11 | Agent and Vault | verified existing | keep | Vault Runtime works for customer zero; the agent's doors are open, no server runs it | yes |
| R12 | Function gateway | verified existing | keep | one consumer, `vault://media/analyze` | yes |
| R13 | AI Builder and inference | partial | defer its page | no | no |
| R14 | Product execution | verified existing | keep | Long to Shorts, with a real video through it today | yes, and two faults it showed are mended |
| R15 | Data and Redis | verified existing | keep, Redis for its one job | PostgreSQL and Redis, both | yes |
| R16 | Events and retries | verified existing | keep | yes | no |
| R17 | OVH and builds | verified existing | keep | database, API, engines, media, Rust Ops | yes |
| R18 | Delivery and governance | verified existing | keep | this file and the register | no |

## What the first look asked for, and what became of it

1. **The API answers from OVH.** Done, as above.
2. **A managed engine's inside is closed to its customer.** Done and live (`app/src/lib/ops/closed-engine.ts`):
   on a server the company holds nobody of the organization opens a workflow's steps, whatever their role; on an engine of
   their own, and once the server is handed to them, they do. `engines/actions.test.ts` "keeps the inside closed to every
   role while it is managed, and asks the engine nothing", "is its customer's to read once it is self_managed", "shows
   nothing when ops_allocations cannot be read". Each guard was broken once and its test turned red. What stays: nothing
   writes `managed_servers.connection_id` yet, and the engine's address still reaches the page (`W-263`). Both come with
   the step that connects a new server's n8n to the product (`W-337`), before the first managed customer.
3. **A page carries only its own sentences.** Not begun: 256 KB of texts (76 compressed) still go to every page.

## What today showed that no test had

- **A container that does not hear the order to stop holds the whole machine** (`W-365`). The restart waited for the media
  service and its voice cleaner, whose first process heard no signal. Each has one now that does, and the server's own
  Docker settings, set by hand until today, are written down with a test (`infra/host`). All of it is on the
  server since 11:24 AM.
- **The question that guards the switch named a column that does not exist** (`BUG-122`), so our server was refused, which
  is the safe way to be wrong. A test now holds every column, function and argument the code names to the schema.
- **A tool that will judge the live site is run on it once before the step it judges** (`ME-404`): the way back was taken
  for a fault of the watching machine. Nobody lost anything by it.
- **The tests held the Deploy.** They run on two machines since the third release: the slower of the two took 8 min 50 s
  where one machine took fourteen and a half (`W-364`).
- **A run nobody watches stayed open for ever** (`BUG-123` → `CL-348`, ADR-238). A run's row learnt its state from a page
  that follows it or from an automation that owns it; the video had neither, ended well, and stood as running. Every
  customer who closes the page met the same. The Worker's minute now asks the engines that answer about our open runs.
- **An idea was paid for with nothing to paint** (`W-366` → `CL-349`): for a clip with no face the workflow asked the model
  for a thumbnail's idea and then found no frame to paint on. It asks only where there is one.

## A third pass, after the fourth release (12:05 PM)

Shorter than the two before it, since one module and one line of the workflow moved. What was held to what:

- **Both looks against the tree of `e44c0096`:** every file and folder they name exists, every register id and every ADR
  they lean on is in its file, and the last migration in the tree is the last one applied, `0060`.
- **Both hosts:** each names `e44c0096`; the public site is answered by Cloudflare, the dashboard by our own server, both
  on our own database. A stranger is refused at the origin and at the database's own address (403), at Rust Ops' door
  (401, unsigned), at the agent's (400, no ask) and at Vault's (401, not a consumer).
- **The dashboard in a browser:** twenty looks, both languages, wide and phone, no finding.
- **`CL-348` on the live system:** the row of the video, left as it was, ended by itself about half a minute after the
  swap with its right end time.
- **Speed:** over the forty minutes that held the video, the media install and the engines' restarts, 2,379 asks from
  outside had no wrong answer. Half of the health answers came within 108 ms and 95 % within 132 (114 and 139 in the
  quiet quarter of an hour before), the sign-in page 123 and 142 (129 and 150), the home page 105 and 151 (107 and 128).

Nothing in the table of R01 to R18 moved. What is not verified stands in its own table below.

## The plan's backlog in one line each

- **A, the review:** the two looks.
- **B, boundaries on two made-up organizations:** tested, and the hole of the first look closed.
- **C, fair scheduling and a graph that reads Rust · D, two products and a private edition:** as before.
- **E, the agent:** tested twice on a whole machine; its doors are open on our server since today. On no customer's server.
- **F, one source and two editions, and a Vault call on its own:** as before; the Vault call on its own is live for one consumer since today.
- **G, the change of authority:** tested up to the seal, both ways; the last two steps by hand (`W-220`).
- **H, the API and Redis on OVH:** done, live, with the return tried on the live site and Redis measured again on the release that serves.
- **I, the Builder:** a tested library with no page.
- **J, before selling:** written rights, prices and invoices are the owner's to decide (`PRD-73`).

## What is still not verified, and how it would be

| What | How it is measured |
|---|---|
| A person's fresh sign-in, and a signed-in page on the live data after migrations 0046 and 0056 | The owner's first look; nobody else may sign in as them |
| The workflow's step that asks for no idea where nothing can be painted, on the live engines | The next media install, which imports the workflow |
| A visitor's real upload of a long video through both hops to our server | The run through the page itself, which needs that sign-in |
| Contabo as a provider: an order, a reinstall, a cancel | The first server let go of, or bought |
| The hand-over's last two steps and its export | A build of their own (`W-220`); the export waits for its price |
| The cache with many people asking at once | The first busy day, or a load test on a copy |
| How long a whole restart takes now | The next restart of the server (`W-365`) |

## Decisions that are the owner's

None is asked here. They stand in one list, `docs/OWNER_TASKS.md`: what may be deleted, the decisions of `PRD-73`, n8n's
written licence for a handed-over workflow (`PRD-11`), what stays of a deleted organization (`PRD-61`).

## Three next slices

| | Behaviour and owner | First test | Accepted when | Cost, risk, way back |
|---|---|---|---|---|
| 1 | A new server's n8n is connected to the product in the step that takes the server in (`ops`, `W-337`, `W-263`) | A server taken in with no connection cannot be handed over, and one with a connection is fenced | The row, its connection and its closed address written in one step, on a trial machine | No purchase until the first server. One commit to take back |
| 2 | The hand-over's last two steps are conducted (`runtime/ops`, `W-220`) | The company's access is asked for at the host and found gone before the customer's Root is told | Both trials' hand moves done by the program | No purchase. The risk is a customer locked out, so a person stays at the end of it |
| 3 | A page carries only its own sentences, in one language | A measure of what a page sends before and after | The texts fall by half or more, with no sentence missing | No purchase. The risk is a missing word, held by the test that every key has both languages |

## Close the loop

- **Runs.** The app's `origin`, `src/lib`, `src/test` and `src/app/api` on the two mends: 422 files, 5,417 tests, green. Every guard
  of the new module was taken out once and its test turned red. The changed step was run inside n8n 2.47.3 on five made-up
  clips, then with its whole branch on clips that all have no presenter: the model is asked nothing and the run goes on.
  The whole workflow was run against the service's own code on a throwaway n8n of that version: 50 checks, every one
  passed, with a light image in the service's place since the real one could not be built here. Twenty looks at the live
  dashboard in a browser, both languages, wide and phone, before and after each install: no finding.
- **Skipped.** Nothing of the video was started from the page, since that needs a person's own sign-in. No provider was asked
  for anything that costs. No made-up account or row was put on the live database.
- **Graph.** `graphify-out/graph.json` holds no hyperedge, so the links were read. For `lib/runs/settle.ts` all of them are
  EXTRACTED: one caller, the health route, and what it reads through is the run door, the state's own writers and the
  template's engine. No page and no platform reaches it, which is what was meant. The graph named no file that a search
  had not.
- **Skills used:** `uwu-project-memory`, `uwu-ops-handoff`, `codebase-design`, `tdd`, `diagnosing-bugs`,
  `uwu-build-linux`, `deployment-pipeline-design`, `redis-observability`, `n8n-validation-expert`.
- **Way back.** The dashboard and the API: `API_HOME=worker`, about a minute and a quarter, nothing lost. Redis, Vault and
  the doors: one empty setting each. The site: the release before. The database: only on the owner's word, since going back
  loses what was written since 25 December, 3:58 AM.
