# HANDOFF — UwUMat9, rewritten 2026-11-06

> ## Update, 2026-12-28 (05:35 Cairo) — our own infrastructure is live, five branches are in `main` and not live, the Deploy's gates were rehearsed on the machine, and the Deploy waits for GitHub; read this first
>
> - **Read this file, `ISSUES.md` and the other records on `main`:** the four branches that waited were merged there on
>   27 December (PRs 164 to 167), each with a merge commit.
> - **What blocks:** GitHub starts no Actions job for the account since 14:54 UTC on 26 December (billing, `INF-45`): the plan's
>   $18 is spent, it renews about 1 January 2027, and the owner chose on 27 December to wait. Until then start no run (a refused one mails them), and deploy nothing by hand. The Switch
>   workflow stands still too, so `API_HOME=worker` below cannot be turned; on the server `infra/api/install.sh --back` still can
>   put `852263cc` back. On 28 December at 01:45 UTC GitHub ran a job of its own on `main` (Dependabot's update of the dependency graph
>   for pip, `update-pip-graph`, 43 seconds, success). Such a job is not billed and passes Actions' own switches (GitHub's pages
>   "Dependabot on GitHub Actions runners" and "How the dependency graph recognizes dependencies", read 2026-12-28), so it
>   does not show that the account starts jobs again. Nobody started it, and nothing was started to find out.
> - **`ci.yml` has never run on what was merged.** The owner's word of 27 December (06:55 Cairo): work is not held for it, and
>   they start it by hand when they choose (ADR-243, amended). Its jobs were run in a sandbox on `eb61b5d4` first: gitleaks,
>   Semgrep, the memory, batch, egress, stack and media suites, the app's 7,091 tests and lint. They found `BUG-127`, mended
>   (`CL-355`). The build, the dead-class check and the UI checks ran on the machine on 28 December (next point); the Deploy
>   runs every gate before it publishes.
> - **The Deploy's gates were rehearsed in a sandbox on 28 December (03:00 to 05:35 Cairo).** On `main` at `6dde5ebd`: the agent's
>   program and the build passed, the dead-class check found none, and the pages group stopped in both languages on one page, the
>   Processing page with a publication that waits, which React threw away for a reader whose clock is not the server's (`BUG-128`).
>   Mended in PR 170 (`CL-356`, ADR-244): such a time is drawn once the page is taken over, and the gate's browser is now a reader
>   in another zone, so GitHub's runners, which are on UTC as a Worker is, see this kind too. On the mended build: all six shares
>   of the UI checks (1,492 looks, no finding), the app's 7,094 tests, lint, types, the scripts' 303 tests, Semgrep on what the
>   branch brings, the release for our own server packed and started once, and every checked page opened in a browser a day behind
>   the server (218, none thrown away). **Not run:** TruffleHog, which is not in the sandbox; the media, batch, egress and stack
>   suites again (27 December; nothing of theirs has changed since); anything on GitHub. In that sandbox one media test is red on
>   its ffmpeg 6.1.1 (`test_clips_media.NormaliseTest`); its file has not changed since the Deploy of 26 December passed it.
> - **Code that is finished, merged and not live:**
>
> | | Branch and head | What it is | State |
> |---|---|---|---|
> | 0 | `main`, `dee656b5` (PR 163) | a page left open over a release opens itself again; the page checks ask no database (`CL-350`, `CL-351`) | merged, not live: its Deploy stopped on `BUG-126` |
> | 1 | `claude/our-servers`, `84735598` (PR 164) | the mend of that page (`CL-352`) | merged (PR 164) |
> | 2 | `claude/link-and-button`, `653ea9ce` | a video's link in the one field, and a button on each listed video (`ADR-239`); what YouTube told us leaves the tables at 24 days, so that our copies are inside its 30 too (`ADR-242`) | the page and its privacy sentence approved by the owner, who is told before the Deploy that a run's title leaves five days sooner; merged (PR 165) |
> | 3 | `claude/failed-run-sound`, `244641af` | media 0.21.0: a failed run keeps no sound, words or pictures in n8n, and no copy of an engine does (`ADR-241`, `W-184`, `SEC-61`) | reviewed twice; merged (PR 166); nothing installed yet: the order is with the server seat (below) |
> | 4 | `claude/one-model-fewer-minutes` | `CLAUDE.md` §15 and §17 and the records (`ADR-243`); the mend of a test that the next Node 22 would have turned red (`BUG-127`) | merged (PR 167) |
> | 5 | `claude/own-clock-after-takeover` | the Processing page no longer thrown away for a reader outside the server's zone (`BUG-128`, `ADR-244`); the UI gate's browser keeps another clock than the server | merged (PR 170) |
>
> - **Goal (the owner's order, 24 December; carried out, live since 12:01 Cairo on 26 December):** the infrastructure exactly as `NewVisionRust/MASTER-PLAN.md` has it before
>   anything is filmed or sent to Google. Never say the plan is applied for what is only built, and never ask them to
>   explain it again. **How to choose, and how to take a request:** `CLAUDE.md` §14 and §16, the three principle files
>   (ADR-232) and the document of the area you touch (`docs/PRODUCT.md`, "The areas", ADR-240).
> - **Live:** both hosts on `e44c0096` (PR 160) since 12:01 Cairo on 26 December; `/api/health` names the commit. The
>   database, sign-in and files are on our own PostgreSQL at OVH since 03:58 Cairo on 25 December, its services at stack
>   18, with every migration to `0060`; copies leave encrypted every hour and every night, the engines' own data in them.
>   Media 0.20.0 on both engines, through which a real video of 46 minutes went to three clips that day (no page, nothing
>   published); the next media install carries `CL-349`'s step of the workflow. Rust Ops watches and knows no server. The dashboard and the
>   API answer from the same server since 08:25 UTC on 26 December, after a drill in which it was taken away and the
>   site came back to the Worker by itself; the public site stays with the Worker. Vault Runtime works
>   next to customer zero's engine since 08:41 UTC that day. Rust Agent was walked
>   whole on a machine at OVH twice, the second time twelve proofs of twelve, and runs on no customer's server.
>
> **What each switch says today.** The documents say what a switch opens; only this table says how it stands.
>
> | Switch | Today | What it opens |
> |---|---|---|
> | `DATABASE_PHASE` | `own` | our own database; there is no way back to another phase: the owner deleted the old Supabase project on 27 December, so only the encrypted copies bring a database back. Never turn it with the Switch workflow |
> | `API_HOME` | `ovh` | the signed-in product is answered by our server (ADR-233); turned only by the Switch workflow, and `worker` is the way back at any time, about a minute and a half, nothing lost |
> | `STATUS_CACHE_URL` | `redis://uwu@redis:6379`, in the server's `settings.env` alone | the dashboard's summary through Redis (ADR-235), on since 08:40 UTC on 26 December; empty turns it off, with `install.sh --again` |
> | `VAULT_CALL_DOOR` | `1`, sealed on our own server alone | the door of the vault's functions (ADR-234), open since 08:41 UTC on 26 December to one consumer, customer zero's engine: `vault://media/analyze`, 300 calls within 90 days |
> | `OPS_COMMAND_KEY`, `OPS_START_FENCE`, `OPS_RELEASE_KEY`, `OPS_AGENT_DOOR` | set, sealed on our own server alone | Rust Ops and Rust Agent (ADR-236, ADR-237), open since 08:53 UTC on 26 December; the release key was made on that server and never leaves it. No server is listed |
> | `OPS_REINSTALL`, `OPS_REGISTRY_READER` | unset | the first waits for `W-220` and `W-276`; the second for a private image |
> | `GOOGLE_SIGN_IN` (the stack's) | `false` | sign-in with Google, after its return address is added (`INF-30`) |
> | `DOOR_TRIALS` | nobody | the two closed YouTube ways (`PRD-69`, `PRD-72`) |
>
> - **Migrations:** applied: `0032` to `0060`, each after a fresh copy, run as `postgres` on our own server, its check after
>   it and its undo ready. The next is `0061`. `0046` is undone before any build older than `29ade220` is put back; the
>   undo of `0054` gives back all but comments and spacing in two functions.
> - **Next, in order, once GitHub runs again:**
>   1. The gates ran on the machine on 28 December and pass on `main` (above). Before the Deploy is asked for, run again only
>      what a later change touches (`CLAUDE.md` §17). `ci.yml` is the owner's to start, when they choose.
>   2. One Deploy for all of them, which the writer starts itself on 1 January at 11:00 Cairo by a wake-up it set (the owner's
>      yes of 27 December, 3:42, and their word that evening to carry it out without them), unless they say to wait.
>      An open tab from before it still needs one reload by hand. In its first minutes the runs older
>      than 24 days lose their video's title.
>   3. The same release on our server: the Deploy keeps its archive (`uwu-app-release-…`) for **three days**, so it is fetched the
>      same day (`infra/api/README.md`), with Sentry's mail rule paused around the swap (`ME-403`).
>   4. **The install of media 0.21.0 does not wait for GitHub. It is the server seat's to carry out:** the thread on the owner's
>      PC that wrote the paper, or a new chat that takes their folder through Remote Control. The owner said on 27 December
>      (20:48 Cairo) that they run no blocks themselves, and the writer chat cannot reach the server: it is linked to the
>      owner's PC through the desktop app, whose shell is a VM without SSH, and Remote Control is refused to a linked chat
>      (`ME-417`). The paper is the project's `STEPS.md` (`copies.py`, then the service with its workflow, then n8n's two
>      settings, with no run or upload at work), and the writer's order for it is the project's `claude/media-0.21.0-order.md`.
>      **Everything the seat is asked for up to the letter of 8 January is one file of the project,
>      `claude/server-seat-handoff.md`** (the owner asked for it on 27 December, 21:21 Cairo): the install, a look from
>      29 December that what YouTube told us is asked again, the paper's part D, the release swap after the Deploy, a look on
>      2 January that the copies from before the deletions are gone, and on 7 or 8 January a look that the failed runs of
>      24 December left, with one restart of each engine to pack its database. The writer keeps its section 2 current and the
>      seat answers in `claude/server-seat-log.md`. What
>      is installed is the same on `main` as at `6c80bfc3`, the paper's commit. Nothing is installed yet. If it is done before
>      the Deploy, the privacy page's sentence (`PRD-77`, the owner's yes of 27 December) goes out in that same Deploy, and
>      never before the install.
>   5. The owner's own look at a signed-in page and a video through the page itself; then the filming and the letter, which must be
>      true of production on its day. The plan was held against reality three times
>      (`docs/research/2026-12-26-plan-against-reality.md` and `-2`).
> - **If our server is lost:** a new one takes the stack and the last copy (`infra/database/README.md`), which opens only
>   with the owner's backup key. The key that opens the sealed values, `TOKEN_ENCRYPTION_KEY`, is a secret of the Worker,
>   which does not give it back, and of that server. The owner said on 27 December that they keep a copy of
>   both keys (`OWNER_TASKS` د-٧٧, `W-346`). Without that copy the new server gets it the way this one did: put back what `0e3e9347` took
>   away, deploy once, and one press on `/platform` seals it to the new server's key.
> - **Waits for the owner's own hand:** `docs/OWNER_TASKS.md` د-٧٥ and د-٧٧, and every deletion, by their press on a card:
>   nothing is deleted before it, what goes is moved to an archive (`/opt/uwu/archive` on the server, with its list). The
>   three old copies of what YouTube told us went by their own hand on 27 December: the schema `launch_backup_20261224`, the
>   move's picture of the old database (`W-324`) and the old Supabase project (`W-329`), whose code can go now.
> - **Who does what:** one thread writes to the repository; the servers are installed by the thread on the owner's PC,
>   through the coordinator. Everything written is on GitHub. A new seat starts to write only when the owner says that thread has
>   stopped, runs `npm run setup` after cloning (it installs the hooks), and gets the install papers from the owner: they are
>   not in this repository.

> ## Update, 2026-12-24 (22:42 Cairo) — New Vision Rust is on production; read this first
>
> - **The owner's order of 20:39 Cairo (ADR-228)** replaces every older line here that keeps the branch off `main` until
>   Google's review ends. PR 145 is merged as one merge commit, with PRs 146 and 147 after it, and production runs
>   `e2ca267d` (Deploy `51661349817`).
> - **The servers are done** (the OVH thread, the same evening): media 0.18.0 on both engines, each after a backup; Rust
>   Ops installed from `e2ca267d` and, since 00:05 Cairo on 25 December, running in watching mode (it reads the database
>   as `uwu_ops`, ticks every minute, knows no managed server, and its order door is closed); the review sample run whole, three clips in 6 min 22 s;
>   nine signed-in pages opened. **What is left:** one run in the owner's own workspace, which needs their sign-in.
> - **Live since 00:35 Cairo on 25 December (`2768c40c`):** the contact link that crossed the hosts (`CL-307`), and the reading of
>   what the speech model answers (`CL-308`: one word without its time ended a run at 23:49 Cairo). Read the next
>   `engine-model.words` in Sentry: it names the field that was broken (`W-326`).
> - **The order, the way back and what waits for the owner:** `docs/OWNER_TASKS.md` د-٧٣. **What is temporary and has
>   to go afterwards:** `ISSUES.md` `W-324`, and the 29-country trial's list in
>   `docs/plans/2026-12-24-country-way-trial.md`.
> - **The database is done** (19:15 UTC): `0032` to `0045` and `0047` to `0053` are on production, and its schema is the
>   rehearsal's. The owner ran twenty of them as one file, because the provider's connector asks before every `drop` and
>   waits one minute (`ISSUES.md` §3, "Supabase DDL").
> - **`0046` is not part of it.** It goes after the Deploy at the owner's word (د-٧١), and is undone before any older
>   version is put back.
> - **Whether it is live:** `https://dashboard.uwumat9.com/api/health` says the commit; the top of `CHANGELOG.md` says
>   what was applied and when.

> ## Update, 2026-12-24 (13:00 Cairo) — `main` is inside `claude/new-vision-rust`; read this first
>
> - **State:** the branch holds `main` up to `963f27e4` and is pushed; its pull request is the draft **PR 145**, which
>   holds all of PR 130. The plan is built as code to its end. Nothing of it goes to `main`, to production, to
>   customer zero's server or to the review server while Google's review is open (the open message is of 17 December).
> - **Numbers that changed in the join:** the start key is media service **0.18.0**, on both engines since the evening of
>   2026-12-24 (OWNER_TASKS د-٧٠); the owner's task for `0033` is **د-٧٤**; the next migration was `0054` then; the next ids are in the banner of
>   `ISSUES.md`.
> - **Known red here:** `test_clips_media.NormaliseTest` fails with this container's ffmpeg 6.1.1, on `main` too.
> - **Next, in order:** (`W-310`, `W-311`, the check of a rebuilt server, ADR-220, the moves that belong to a
>   person, ADR-221, the installs under a grant with `/billing`, ADR-222, plans D, F and I, ADR-223 to ADR-226, and a
>   managed server's signed releases, ADR-227, `0053`, are done as code) what a real server still needs before a release
>   can land on it (`W-221`: the shapes of its containers, the way to a private image, a first run on the provider's own
>   image), `W-321` to `W-323`, then `W-314` to `W-319`; the owner's decisions that stop a sale are `PRD-73`.

> ## Update, 2026-12-21 (07:00 Cairo) — Rust Ops' runner and its program are built; read this first if you continue V6
>
> - **State:** `claude/new-vision-rust`, pushed, stacked on PR #130's branch; not merged, nothing deployed. The runner
>   (ADR-191), its work list on Postgres (`0036`, applied nowhere) and the program `uwu-ops` with its systemd unit
>   (ADR-192) are built and tested on the machine; nothing runs anywhere. What is open: `ISSUES.md`, `W-218`…`W-248`.
> - **Since (07:30 Cairo):** the runner reads its work list a part at a time, on from where the last read stopped, and
>   steps new work before the list's looks again (`W-241` → `CL-204`, ADR-191 amended; `ME-275`).
> - **Since (08:07 Cairo):** a journal that did not answer says why in one word, to the step's line, the tick's and the
>   `unavailable` line, and the journal's limits are tried on PostgreSQL 16 (`W-219` items (٣) and (٤), ADR-192
>   amended, `tests/postgres_faults.rs`; `ME-276`: the script now runs both Postgres files with `--no-fail-fast`).
> - **Since (08:22 Cairo):** the command client's two limits are tried: a connect that never completes is refused at
>   5 seconds, a door that never answers is lost at 60 (`W-234` → `CL-205`, ADR-190 amended; `ME-277`).
> - **Since (08:40 Cairo):** the push gate fails where git could not answer: SILENCE and STALE MAP are
>   `judgeSilence` and `judgeGraph`, handed the runner that throws, and a refused read is a FAIL in git's words
>   (`W-227` → `CL-206`). Found on the way: `BUG-65` (the working tree's check loses the first letter of its first
>   path) and `W-242` (the skill gate calls origin/main unknown whatever git said).
> - **Since (08:42 Cairo):** the skill gate says in git's words why it could not look for main; only git's
>   silent exit 1 reads as an unknown main (`W-242` → `CL-207`).
> - **Since (08:46 Cairo):** the working tree's warning reads every changed path whole, by name and
>   NUL-separated (`BUG-65` → `CL-208`); of memory-check's git reads only FAKE DATE's and the header's still answer
>   nothing when git fails, both advisory.
> - **Since (9:30 Cairo):** a lookup says the day the provider ends a cancelled server (`endsOn`, from Contabo's
>   `cancelDate`), and Rust Ops settles a cancel whose answer was lost by it; version 1 of the wire changed in place,
>   nothing deployed reads it (`W-231` → `CL-209`, ADR-190 amended; `ME-278`). The fake now runs a cancelled server on
>   for as long as it is told (`running_on_for`), thirty days in the seeded tests.
> - **Since (9:56 Cairo):** the push runs `cargo fmt --check` for a branch that changed `runtime/` and
>   `npm run typecheck` for one that changed what `tsc` reads in `app/`, each on HEAD's copy of the folder
>   (`scripts/source-check.mjs`, `npm run source:check` to run both by hand; `W-235` → `CL-210`, ADR-128 amended). A
>   tree of `app/` that passed is remembered by its hash in git's folder (`uwu-types-passed`), so the follow-up commit
>   costs 0.3 s; the first push of a new tree waits about half a minute. Not run on Windows yet (`W-244`).
> - **Since (10:27 Cairo):** the door's limit and Rust Ops' pace are one number both suites read
>   (`runtime/ops/tests/contract/hosting/limits.json`). Measured, one runner never sends more than 100 requests in any
>   minute, so neither changed; the door's test also holds the uploads' counter it borrows to that number, and two
>   programs on one address are slowed by the door and still order each allocation once (`W-232` → `CL-211`, ADR-191
>   amended; `ME-279`, `ME-280`). Past about 750 allocations the recheck stretches (`W-245`).
> - **Since (11:03 Cairo):** both Supabase clients send through `supabaseFetch`: a write leaves once unless its
>   caller marks that request `IDEMPOTENT` (the door's receipt, a kept cover), a database read is left to postgrest-js'
>   own retry, Auth's and Storage's reads go through `resilientFetch`, and a write whose answer never came is told to
>   the log and to Sentry by method and route (`W-230` → `CL-212`, ADR-193; `ME-281`, `ME-282`). Measured: a database
>   read with the network down 4 tries over 7 s, was 24 over 30. Filed: `W-246`, `W-247`.
> - **Since (11:19 Cairo):** both reporters ask one quiet window (`lib/observability/quiet.ts`): a kind, the tracker's
>   whole fingerprint, is told once in ten minutes in an isolate or a page, and the next one told carries how many were
>   kept quiet (`W-247` → `CL-213`, ADR-169 amended; `ME-283`: the door's bad-key line now reaches the log too).
>   Forty failures of a kind were forty events, and are one.
> - **Since (11:52 Cairo):** the create dialog sends a request key with each press, and the database makes one
>   organization for each person's key (migration `0037`, applied nowhere): a press again after a lost answer chooses
>   the organization the first press made, where a Latin name was told its address was taken and an Arabic one made a
>   second (`W-246` → `CL-214`, ADR-194; `ME-284`, `ME-285`). Without `0037` the action asks the unkeyed function once and logs
>   it; both go with `W-248`. Twenty presses at once under one key make one organization (race J in
>   `scripts/sql-race/ops-journal.sh`).
> - **Since (12:06 Cairo):** `W-228`'s guard fix works on PGlite, and an organization the product made still cannot be
>   deleted after it: 22 tables refuse with RESTRICT (`profiles`, `settings`, `content_profile` and nineteen from the
>   clip era). The promised account erasure is filed as `PRD-61`, with a card to the owner on building it next.
> - **Since (12:40 Cairo):** `PRD-61`'s first slice, on the card's recommended option: migration `0038` (applied
>   nowhere) gives the server `erasure_plan(account)` (each of the account's organizations erased, left or refused)
>   and `erase_account(account, organizations)`, which locks those organizations, reads the plan again, refuses what
>   the plan refuses, an organization list that is not the plan's, and anything still connected outside (a publishing
>   account, an engine, a server not retired, a clip's file), then deletes in a fixed order (ADR-195). The guard lets
>   an organization's own deletion take its owners and takes the organization's lock, so two owners can no longer
>   leave at once (`W-228` → `CL-215`, `BUG-66` → `CL-216`; races K, L, M); a profile forgets an erased organization.
> - **Since (13:38 Cairo):** `PRD-61`'s second slice (ADR-196, ADR-195 and `0038` amended before they were applied
>   anywhere): `lib/org/erasure.ts` plans an account's erasure (by its id at Auth or the address its profile kept,
>   `W-249`) and runs it as a saga run forward: the plan read again, each organization's publishing accounts through
>   `disconnectPublishingAccount` and engines through `removeConnection` (the buttons' own doors, now one function
>   each), its clip files, then `erase_account`, then Auth. A failed run is planned and run again; every line of a run
>   names its job and the account. An organization of the account alone with records kept for good is `held`, and
>   `erase_account` refuses it with `restrict_violation` before anything moves. Reviewed with `saga-orchestration`
>   (`ME-288`, `W-250`).
> - **Since (14:40 Cairo):** `PRD-61`'s third slice (ADR-196 amended): `/platform` has a third tool for platform
>   administrators, the account's address or id, then the plan as rows, then the house's hold under them, which sends
>   the organizations that reading showed (`planAccountErasureAction`, `eraseAccountAction`, `erasure-plan.ts`,
>   `erasure-tool.tsx`). The administrator's own account is refused in any spelling; a run's first line names who
>   asked; a request that never answered says so on the card and reaches Sentry as `erasure.unanswered` (`ME-289`; the
>   rest of the dashboard is `W-252`); a tool's disabled button no longer drops focus (`CL-217`). The owner's steps for
>   a request are د-٦٩; an erasure has no record past the logs' seven days (`W-251`), and its plan counts
>   five things an organization, one organization after another (`W-254`, since done in `0038` itself, `CL-253`).
> - **Since (15:13 Cairo):** the push runs clippy and the Rust tests too, after rustfmt, on `runtime/` as HEAD holds it
>   (`W-217` → `CL-218`, ADR-128 amended again), in a build folder of the gate's own (`runtime/target/source-check`)
>   with the copy's files dated when unpacked: about 15 s a push, 26 s the first time on a machine, nothing for a tree
>   that passed before (`uwu-runtime-passed`). Built first in the tree's own `runtime/target`, which let the tree's
>   tests run a binary built from a copy (`ME-290`, found and fixed before the commit). A hung test outlives cargo on
>   Linux and macOS (`W-255`).
> - **Since (15:45 Cairo):** `W-220`'s first half (ADR-197, migration `0039`, not applied anywhere): each allocation
>   carries its stage on the plan's diagram (`managed` from adoption) and the revision of its authority; `ops_move`,
>   Rust Ops' one door, moves it from the revision its caller saw (`stale`, `unadopted`, or an error for a move the
>   diagram does not draw), grows the generation in the same statement and keeps the move in `ops_authority_moves`.
>   The diagram is `runtime/ops/tests/contract/authority/moves.txt`, read by the Rust test (`Stage::as_str`,
>   `Event::recorded_as`) and the SQL test (`ops_authority_edges()`). Races `N` and `O` in `ops-journal.sh`.
>   `ops_advance` takes a revision too and should go (`W-256`); the door takes Rust Ops' word for a drain (`W-257`).
> - **Since (16:11 Cairo):** `W-220`'s second half, Rust Ops' side (`CL-220`, ADR-197 amended): the port
>   `Authorities` beside `Journal` and `Desires`; `move_authority(server, seen, event)` reads the authority itself,
>   `judge_move` lets `apply` judge (`Stale`, `Refused`, `Unmoved` for `Event::Host`, `Unadopted`), and only an
>   allowed move reaches `ops_move`. One contract, `runtime/ops/tests/authorities` (11 rules), on the memory and the
>   Postgres journal; four Postgres-only tests in `tests/postgres_journal.rs` (eight movers at once, a move or a removed
>   row between the read and the door, every move kept). Nothing in `uwu-ops` calls it yet.
> - **Since (16:47 Cairo):** `W-256`'s first half (`CL-221`, ADR-197 amended): every test retires a generation with a
>   handover asked for and cancelled (`retire`: `runtime/ops/tests/retire`, `app/src/test/sql/ops-retire.ts`), never
>   `ops_advance`; the memory and Postgres journals lost `advance`. Race `N` holds one move open while twenty arrive
>   (its old shape passed with its lock out, `ME-291`); `E` and `F` race the intake freeze; `B` is gone.
> - **Since (17:25 Cairo):** `W-256`'s second half (`CL-222`, ADR-197 amended, migration `0040`, not applied
>   anywhere): `ops_advance` is dropped, and the trigger on `ops_allocations` takes a change of stage, generation or
>   revision only as one arrow of the diagram, with its growth and the next revision, whoever writes it; the owner's
>   hand along an arrow is a last resort the door does not keep. `after-0033.sql` and `after-0039.sql` read true on
>   either side of `0040`. Race `P` holds one hand open while a second arrives. `0040` refuses to run before `0039`
>   (`55000`), since run before it, it passed and `0039` undid it (`ME-293`).
> - **Since (18:12 Cairo):** `W-257`'s first half (`CL-223`, ADR-197 amended, migration `0041`, not applied
>   anywhere): `ops_move` locks the allocation, counts the server's own intents still `reserved` or `unknown`, and
>   answers `unsettled` instead of moving it into `sealed` or `customer_setup` (`ops_authority_held`, which only the
>   door and the trigger call); the trigger holds the owner's hand to the same count (`23514`). Rust Ops reads the word
>   as `AuthorityMoved::Unsettled` (`waits_for_settled_commands`, `journal.rs`), with three new rules in
>   `tests/authorities`. Race `Q` holds a reservation open while the seal arrives. `0041` refuses to run before `0040`
>   (`55000`).
> - **Since (19:23 Cairo):** `W-257`'s second half and Rust Ops' part of `W-220` (٣) (`CL-224`, ADR-198, migration
>   `0042`, not applied anywhere): the product reports its part of a handover through `ops_report` (its intake frozen,
>   or a drain's outcome: how many effects it left unknown and its export, `verified`, `waived` or `missing`), kept in
>   `ops_reports`, one row per server and revision. `ops_move` answers `unreported`, after the diagram and before
>   `unsettled`, for a move on to `draining`, `sealed` or `needs_review_draining` that the report at its revision does
>   not stand behind, and the trigger holds the owner's hand to the same (`23514`): a caller's event no longer decides a
>   drain's outcome. Until the product's steps are built only the tables' owner may call `ops_report`. Rust Ops reads
>   the word as `AuthorityMoved::Unreported` and the reports through the port `Reports` (`ReportWritten`);
>   `handover::next`, which calls nothing, picks a handover's next step from them, and `handover::conduct` takes it. A
>   simulation over 600 fixed seeds shuffles the product, the owner, Rust Ops and the provider commands against the
>   memory journal. Race `R` withdraws an export while a seal arrives, both ways round. The Postgres fault tests run one
>   at a time (`ME-294`). `0042` refuses to run before `0041` (`55000`).
> - **Since (23:04 Cairo):** the program's part of `W-220` (٣) (`CL-225`, ADR-198 amended, no migration): the journal
>   lists the servers whose stage awaits the product with the report at each one's revision, in one statement and in
>   keyset pages (`Handovers`, `tests/authorities`), and `uwu-ops` runs a `Conductor` round every 60 seconds after the
>   runner's tick, whatever the clocks say (a move sends the door nothing, so it needs no share of the runner's minute):
>   100 servers a round, on from where a cut round stopped, each stepped once from the revision it read, a `handover`
>   line for each move asked and a `handovers` line for a round that read a server. A seal that hears `Unsettled` is
>   asked again each minute while the runner settles the command by a lookup or sends it to a person
>   (`tests/program.rs`). The listing scans `ops_allocations` (`W-258`, an index with the next migration on it).
> - **Since (23:45 Cairo):** the start fence of `W-220` (٣) (`CL-226`, ADR-199, migration `0043`, not applied
>   anywhere): `ops_start_open(ticket, server, org, kind)` answers `open`, `held` or `unadopted` under a shared lock on
>   the allocation and keeps a lease of fifteen minutes in `ops_starts`; `ops_start_close(ticket, org, outcome)` takes
>   `settled` (the lease goes) or `unknown` (it stays, marked); the server may call both. `ops_report` answers
>   `starting` to `intake_frozen` while a lease is on its way, and is still its owner's to call. The door makes the
>   ticket, so a lost answer is asked for again; kinds are `run`, `publication` and `change`. This replaced the design
>   written here before it was built (a ticket from the database, the outcomes `started` and `refused`, leases kept
>   closed). Race `S`. `0043` refuses to run before `0042` (`55000`).
> - **Since (00:11 Cairo, 2026-12-22):** the start fence's first callers (`CL-227`, ADR-199 amended, no migration):
>   `startFenced(on, start)` in `app/src/lib/ops/start-fence.ts`, switched on by `OPS_START_FENCE=1` and off today.
>   `startClips`, `burnHooks`, `setUpClips` (around `setRunKey`), `setEngineWorkflowActive`, and the conductor's
>   `startStep` and `writeStep` (through `startAndKeep`) go through it. The start returns `{ answer, known }`;
>   `tookNothing(error)` says whether an engine's error left nothing begun. `src/test/fenced-starts.test.ts` fails on a
>   start outside it, and `src/test/start-journal.ts` plays the journal's doors in a test.
> - **Since (01:27 Cairo, 2026-12-22):** publishing's doors take the lease too (`CL-229`, ADR-199 amended, no migration):
>   `publishFrom(from, sends)` in `app/src/lib/publishing/publisher.ts` hands out the one way to publish, under one lease
>   of kind `publication`; `publishTo` is private. `publishClip`, the conductor's `scheduleStep` and
>   `scheduleClips` go through it; a publication whose time has come takes its own lease in `sendClaimed`. A held publication waits an hour and asks again, with
>   no limit, and keeps its cover; `clip-fetch.ts` takes no lease, so the drain must wait for the server's `uploading`
>   and `processing` publications. An outcome nobody can vouch for is `unsettled`, and its lease stays unknown.
>   `npm run guards:break <plan.json>` breaks a change's guards in copies of the tree; its plan is an array of
>   `{ name, file, find, replace, tests }`, the first guard one known to turn red. `BUG-67`'s fix (the Deploy gate) is
>   on this branch, on PR #130's (`1a845a60`) and on PR #129's (`3aad9c40`).
> - **Since (01:48 Cairo, 2026-12-22):** the freeze (`CL-231`, `CL-232`, ADR-199 amended, migration `0044`, not applied
>   anywhere): `freezeIntakes()` in `app/src/lib/ops/freeze.ts`, asked each minute through `POST /api/internal/handover`
>   (`lib/live/handover-dispatch.ts`, the `handover` lane of `app/worker/index.ts`), reports `intake_frozen` for every
>   allocation at `handover_requested`, at most 100, and nothing while `OPS_START_FENCE` is off. `0044` grants the server
>   `ops_report` and refuses a `drained` that counts fewer than the server's rows in `ops_starts` (`22023`); it refuses to
>   run before `0043`. The drain goes in the same lane, beside the freeze. The first handover may be asked for only fifteen
>   minutes after the switch is turned on. The fence knows a server only by `managed_servers.connection_id`, which
>   nothing writes yet (`W-263`).
> - **Since (02:17 Cairo, 2026-12-22):** the drain (`CL-233`, `CL-234`, ADR-200, no migration): `drainServers(nowMs)` in
>   `app/src/lib/ops/drain.ts`, beside the freeze in `POST /api/internal/handover` (it answers `{ freeze, drain }`).
>   Each server at `draining` with no `drained` report at its revision waits for its leases, for a publication at
>   `processing` in the drain's first half hour, and for `isIdle` (new on the engine's port; n8n must be asked for
>   `running` by name). Then its runs and changes are settled, its publications counted unknown, and the export said
>   `missing`; six hours busy or silent is one unknown more. `lib/ops/report.ts` is the one way to say a fact, and
>   `lib/engines/unattended.ts` the one way to ask an engine with no person present. The automation writes its hook lines
>   under the lease (`CL-235`, which reverses a rejection in ADR-199). Not tried on a live n8n with a run at work.
> - **Since (02:58 Cairo, 2026-12-22):** a person ends a drain's review (`CL-236`, ADR-201, migration `0045`, not applied
>   anywhere): `ops_review`, the server's alone, lets go of the publications' leases the person was shown and writes the
>   `reviewed` report at that revision, under the allocation's lock; `Awaited::Review` in `runtime/ops` takes the server
>   back to `draining` on it. The product's side is `app/src/lib/ops/review.ts` and `review-tool.tsx` on `/platform`,
>   which read nothing while `OPS_START_FENCE` is off. The SQL harness opens a database it built from a copy (`CL-237`),
>   so every SQL suite takes about two minutes: run them all when an `ops_` function is added (`ME-304`).
> - **Since (03:12 Cairo, 2026-12-22):** `syncEngineRuns` reads through `app/src/app/(dashboard)/engines/run-sync.ts`
>   (`CL-238`, no migration): the engine's list with what runs now, then `findRun` (new on the port; Make answers
>   `unsupported`, `W-267`) for the runs left open that the list does not hold. The pre-push hook runs
>   `npm run deploy:test` on HEAD's copy (`CL-239`, ADR-128 amended a third time).
> - **Since (03:49 Cairo, 2026-12-22):** every start of a run goes through `sendStart` in
>   `app/src/lib/templates/content-repost/engine.ts` under a `startKey` (`CL-240`, ADR-202, no migration, no change to the
>   workflow file); the media service 0.18.0 begins one run for each key (`addons/media/uwu_media/starts.py`) and is
>   on both engines since 2026-12-24 (OWNER_TASKS د-٧٠). The contract test runs in the
>   cloud sandbox with n8n's image from `ghcr.io` (ISSUES §3). Rust Ops' steps after the seal wait (`W-220`).
> - **Since (04:57 Cairo, 2026-12-22):** a failure the server handles is told through `reportServerTrouble`
>   (`app/src/lib/observability/server.ts`, `CL-241`, ADR-203, no migration, no setting), which writes the log line itself;
>   `console.error` elsewhere fails `npm run lint`. After the next deploy, read the new issues in Sentry by their `where`
>   tag before anything else: none of the 32 sites is measured live.
> - **Since (05:18 Cairo, 2026-12-22):** an Instagram container whose publishing got no answer keeps its row, and the next
>   minute asks it (`publishFinished` in `app/src/lib/publishing/channels/instagram.ts`, `CL-244`, no migration, no
>   setting). `developers.facebook.com` is not on this session's allowed hosts, so Facebook's own part of `BUG-72` waits.
> - **Since (05:39 Cairo, 2026-12-22):** YouTube and TikTok are asked about a last request whose answer was lost
>   (`askAfterLoss` in `app/src/lib/publishing/lost-answer.ts`, `CL-245`, no migration, no setting). `BUG-72` stays open
>   for Facebook (one page to read, blocked here) and for X, Pinterest and Snapchat (the owner's answer to the card on what
>   the window says). `developers.tiktok.com` is blocked here too.
> - **Since (06:27 Cairo, 2026-12-22):** a clip's preview starts at once and the person's browser keeps it a day
>   (`CL-248`: `lib/net/mp4-length.ts`, `partOfStream`, `keptUnder` in the clips route, `pacedFiles`); no migration, no
>   setting, nothing to install. After the next deploy, time one real clip on the owner's session (`W-272`).
> - **Since (06:03 Cairo, 2026-12-22):** every call to Supabase has a time limit (`within` in `app/src/lib/net/within.ts`,
>   used by `supabaseFetch` and the middleware, `CL-246`), and a page's lost read is really asked again (`CL-247`); no
>   migration, no setting. After the next deploy, read `supabase.unanswered` in Sentry: "no answer in 10 s" or "20 s" is a
>   limit reached, and many of them say the limit is wrong before they say Supabase is. `BUG-74` waits on the owner's card.
> - **Since (07:20 Cairo, 2026-12-22):** a run's publishing, a publish window's facts and an engine's readiness are asked
>   over HTTP beside the page's server actions (`CL-249`, ADR-169 amended: `workflows/publishing-follow.ts` over
>   `follow-reads.ts`, `publishing-read.ts`, three routes); no migration, no setting. A new read a page repeats or that
>   waits on a third party gets its route and a name in `app/src/test/page-reads.test.ts`. After the next deploy, read
>   `publishing.follow` and `publish.facts` in Sentry. What still stands in the line is `W-273`.
> - **Since (07:57 Cairo, 2026-12-22):** the editor is asked over HTTP too (`CL-250`: `workflows/editor-over-http.ts`, the
>   route `api/clips/[run]/editor/[ask]`); no migration, no setting. A page has one clip heard at a time (`oneAtATime`):
>   a new ask that hears a clip goes through the same lane. After the next deploy, read `editor.ask` in Sentry.
> - **Since (10:11 Cairo, 2026-12-22):** an engine's workflows, one's steps and a channel's videos are read over HTTP, and a
>   press waits through `useWork` (`lib/use-work.ts`), never an async transition, which held the change of page too
>   (`CL-251`); no migration, no setting. Every route a page asks answers through `answerOwnPage`. The UI gate has a group
>   `waits` (about five seconds). After the next deploy, read `engine.workflows` and `channel.videos` in Sentry.
> - **Since (10:30 Cairo, 2026-12-22):** `0038`'s `erasure_plan` answers with each organization's name and what one it erases
>   still holds, so an erasure's plan is one read (`CL-253`). The file changed in place, applied nowhere; د-٦٨'s links are
>   pinned to the new one, its check has seven columns, and it runs over its first draft. No setting.
> - **Since (10:49 Cairo, 2026-12-22):** `engine_connections` is read by the server alone (`SEC-59`, ADR-204):
>   `loadWorkspace` by `CONNECTION_COLUMNS`, `locateConnection` and the duplicate check, each under `org_id`. Migration
>   `0046` takes the clients' read away and is applied **after** the deploy that carries `3d76d81`, never before (د-٧١); going
>   back to an older build needs its Undo first. `attempt` in the SQL harness counts what a read found (`ME-311`).
> - **Since (11:48 Cairo, 2026-12-22):** the next deploy was rehearsed on `2616ff64` and its order is one page,
>   `OWNER_TASKS` د-٧٣: the database first (`0033`, `0034`, and with the owner's word `0032`, `0037`, `0038`), the merge by
>   merge commit and never a squash (38 conflicts), the deploy, `/api/health`, and only then `0046`. `0032` has its check
>   and its task (د-٧٢, `ME-312`), and a new migration is born with its check (`owner-check.test.ts`).
> - **Since (11:57 Cairo, 2026-12-22):** a signed release carries `Sequence`, its place among its server's releases;
>   `next_step` answers `Superseded` for an older one (`W-221` (د), ADR-183 amended). Whoever builds the signer gives each
>   server's next number once. `W-221` (ز) is new: an unhealthy release with nothing to roll back to blocks its own fix.
> - **Since (12:12 Cairo, 2026-12-22):** every ask that costs on the platform's own keys is counted once for the
>   organization, in its room (`withinAllowance`, ADR-205; `510022d`). It needs no migration and no setting: it goes out
>   with the next deploy (`OWNER_TASKS` د-٧٣).
> - **Since (12:35 Cairo, 2026-12-22):** Rust Agent applies a release end to end through `Home::apply` (`8ea84d0`,
>   ADR-183 amended): from the bytes it checked, across a reboot at any moment, and back to the release before it.
>   `W-221` keeps what is left: the `Host` adapter (it waits for how a managed server's stack is run), the signer, and
>   how a host gets the signer's public key.
> - **Since (12:50 Cairo, 2026-12-22):** the open `BUG-*` rows were read against the code: thirteen, now ten. A page that
>   needs the organization asks `getPageOrg` (`8f0b0a1`), since Next runs a page beside its layout. A lost answer from a
>   platform has one row, `BUG-72`, which now holds the owner's decision on X. `BUG-23` waits for a word to delete
>   `supabase/seed.sql`.
> - **Since (1:12 Cairo, 2026-12-22):** a form with an `action` and a field a person types in wears `ref={keepTyped}` and
>   `data-done` (`d29d3e0`), and one that waits on an engine is an `onSubmit` over `useWork`; a new form gets its line in
>   the UI gate's `FORMS`. `W-274`, a window nothing opens, waits for the same word as `BUG-23`.
> - **Since (1:30 Cairo, 2026-12-22):** the lines the Worker's minute reads for every organization are fair (`5f7376b`,
>   ADR-140 amended): what cannot move is left out or goes to the back, and one that throws is told and passed. The rule
>   for a new line is in CLAUDE.md's resilience section. `W-275` is the same shape in the drain of managed servers.
> - **Since (13:43 Cairo, 2026-12-22):** a post to X takes its place in three counts before X is asked (`8a29d18`,
>   ADR-205 amended, `W-105`), behind `X_POST_LIMITS`, off: its three refusals wait for the owner's word, and the switch
>   goes on before X's credits are bought (د-٥٠).
> - **Since (14:30 Cairo, 2026-12-22):** a managed server's agent can be let in (`498adb4`, ADR-206): `0047`, the door
>   `POST /api/ops/agent` behind `OPS_AGENT_DOOR`, the host's key and its two asks in `runtime/agent`, and the signed
>   request in one crate, `runtime/protocol`. Next on it: the token inside the first-boot data of a create or a
>   reinstall, Rust Ops' port that opens and ends an admission, then the agent's own client and program (`W-221` (ح)).
> - **Since (15:00 Cairo, 2026-12-22):** a server is ordered with the token that lets its agent in (`41be38e`, ADR-206
>   amended): the hosting door opens it (`prepareHost`), `ops_agent_open` belongs to the product's server, and
>   `Prepared` in `runtime/agent` reads the file. Next on it: the agent's own client and program, and how it reaches the
>   host (`W-221` (ح)).
> - **Since (15:25 Cairo, 2026-12-22):** the agent has its program (`8dff3c5`, ADR-207): `uwu-agent run`, its unit in
>   `runtime/agent/deploy/`, and one signed client in `runtime/protocol` for it and Rust Ops (`a19dfbf`). Next on it:
>   how the binary reaches a host and is checked there, and a watch for a server whose agent never came in (`W-221`
>   (ح)).
> - **Since (15:50 Cairo, 2026-12-22):** a server whose agent never came in is told to Sentry once, a day after its order
>   (`179136e`, ADR-206 amended): `ops_agents_unclaimed` in the unapplied `0047`, asked by the handover's minute. A report
>   its caller hears of once says `everyTime` (`ce83e91`, `ME-321`). Next on the agent: how the binary reaches a host and
>   is checked there (`W-221` (ح)).
> - **Since (16:14 Cairo, 2026-12-22):** a new server brings the agent's program and runs only the bytes its order named
>   (`5dee1a3`, ADR-208): `npm run agent:build` (app/) before the app's build, `startProgram` in `lib/ops/first-boot.ts`,
>   rehearsed by `runtime/agent/tests/first-boot.sh`. The Deploy does not run `agent:build` until the owner says so
>   (`OWNER_TASKS` د-٦٦, item 9). Left on R5: a first boot on the provider's own image, and nobody is told of an agent
>   refused by mistake (`W-221` (ح)).
> - **Since (16:31 Cairo, 2026-12-22):** an agent that had not come in yet is no longer refused when its server's
>   generation moves (`5295b48`, ADR-206 amended, `ME-323`): it hears `later` until the company is alone on the host,
>   then comes in. `ops_agents_unclaimed` goes by the server's stage. `0047` was edited in place and is applied nowhere.
> - **Since (18:04 Cairo, 2026-12-22):** a server whose owner approved its return is reinstalled by one command
>   (`2ddc822`, ADR-209): `reinstall` and `outcome` on the hosting wire, `0048` in the journal, `Restorer` in `uwu-ops`. It is
>   behind `OPS_REINSTALL`, and `0048` is applied nowhere. `0039` was edited in place: a return called off grows the
>   generation. An unknown reinstall the provider never records waits for a person with no page (`W-276`). Nobody can
>   reach `restore_approved` yet (`W-220` (١)), and the checks after `rebuilding` are next.
> - **Next task:** the rest of `W-220` (٣), proposed to the owner on 2026-12-21 (`v6/proposal-take-full-control.ar.md`,
>   with a card on what the export holds; answered on 2026-12-21: put off until pricing, so the button stays "Soon" and
>   nothing of the export's contents is built). The
>   start fence is built (`0043`, `CL-226`) and the doors that start a run or change a workflow take its lease
>   (`CL-227`), and publishing's doors with them (`CL-229`); the Worker's minute reports the freeze (`CL-231`) and drains (`CL-233`).
>   Waiting, Rust Ops' steps after the seal (revoking our access, the customer's setup): the seal waits on the export and
>   nothing here knows a reinstall yet. Next, ending what still waits on a
>   server that has gone (the automation's jobs and the held publications ask again each hour for ever), with its words
>   proposed first. Each migration waits for the owner's word as `0035`
>   to `0045` do. The owner's own door for his asks (`can()`, a
>   fresh sign-in) is a proposal first, since he sees it. `W-245` (past
>   about 750 allocations the recheck stretches) waits for that size, by its own row. `W-243` (send again a lost cancel the provider never took) waits on a measurement at Contabo
>   (`W-31`). At the owner's word only: `W-238` (an orderly stop), `W-239`
>   (wiping the transient secrets), `W-240` (an alert for what needs a person), `W-237` (a release build route).
> - **Waits on the owner:** the account erasure's two questions (`PRD-61`; the owner chose to build it now, and it is
>   built) (invitations to the person's address elsewhere; an organization with grant
>   records); `0038` (د-٦٨), then a deploy for the tool (د-٦٩), then `0046` (د-٧١, after that deploy and never before); `0039` to `0045` with Rust Ops' host (د-٦٦; `0040` drops `ops_advance`); a proposal for `W-252`'s words; `0033` in production (د-٧٤)
>   and `0034` right after it, approved on 2026-12-21 (د-٦٥); `0037` (د-٦٧, a new
>   organization once for each request; the code falls back without it); later د-٦٦, the Rust Ops host: `0035` and
>   `0036`, the binary, its two secrets made there, the database's verifier and `OPS_COMMAND_KEY`.
> - **Before every commit:** as in the block below; `npm run runtime:test:postgres` also builds `uwu-ops` and runs it
>   end to end, and the command client's one-minute test, so it runs when the journal, the program or `command.rs`
>   changes; `tests/program.rs` holds the unit and its example settings to the program. The push now runs
>   `cargo fmt --check` and `npm run typecheck` on HEAD's copy itself (`W-235`, about half a minute the first time a
>   tree of `app/` is pushed), so the old block's "the push gate runs neither" no longer holds.

> ## Update, 2026-12-21 (05:20 Cairo) — V6 on `claude/new-vision-rust`, read this first if you continue it
>
> - **State:** `claude/new-vision-rust` at `f4f7338`, pushed, stacked on PR #130's branch; not merged, nothing
>   deployed. What is built and why: `ROADMAP.md` (Current focus, its V6 bullet; the task log; the Done log) and
>   ADR-180…ADR-190. What is open: `ISSUES.md`, `W-218`…`W-235`.
> - **Next task:** Rust Ops' runner, `W-219` item (٥): a binary that loads the key, the journal and the door's address
>   and reconciles each allocation on a clock, measuring its clock against the door's before its first command (item
>   (٨)). Build it against `runtime/ops/tests/door` and `MemoryJournal`, then the local Postgres of
>   `npm run runtime:test:postgres`; no real call.
> - **Waits on the owner:** `0033` in production (د-٧٤) and the decision on running `0034` with it (د-٦٥); later
>   د-٦٦ (Rust Ops' key, then `0035`).
> - **Before every commit:** `npm run runtime:test` (it names the `command` feature), `npm run runtime:test:postgres`
>   when the journal changes, `npm run typecheck` when TypeScript changes; the push gate runs neither (`W-235`).
>   `graphify update .` after the last code commit, before the push (`ME-129`); a push the gate refuses is fixed, never
>   retried (`ME-264`).
> - **Bounds:** no subagents (ADR-176); no production write or migration, purchase, deletion or real provider call
>   without the owner's word; no crate beyond ADR-186's six and what ADR-187 and ADR-188 record.

> ## Update, 2026-12-20 — read this before anything below
>
> **The work is handed to a new agent, possibly on a teammate's Claude account.**
>
> **Production and servers** (probes of 2026-12-18):
> - production runs `6c4e7e3`;
> - customer zero's media service is 0.13.0, and the reviewer's stack is 0.9.0 (`INF-40`).
>
> **What to do:**
> - **The work:** `docs/plans/2026-12-20-youtube-official-source.md`. YouTube becomes an official source inside the
>   one Long to Shorts workflow (ADR-173, `PRD-58`). Google's compliance review wants an answer by about 2026-12-28.
> - **Start:** `docs/handover/2026-12-20-MASTER-PROMPT.ar.md`.
> - **Access:** `docs/handover/2026-12-20-owner-access-setup.ar.md`, in Arabic, for the owner.
>
> **What you have and what you must not do:**
> - Matt Pocock's skills are in `.claude/skills/` (ADR-174).
> - The V5 architecture package is an input to classify after Phase 1, not orders:
>   `REMASTER-PLAN/inputs/2026-12-20-implementation-v5/`.
> - **Nothing is deleted.** yt-dlp stays for other platforms, behind a guard that keeps it off YouTube.

> **Rewritten on 2026-11-06** by the Claude Code session on the owner's Windows machine (worktree
> `claude/akhbar-360b68`), from the registers, the record of the 2026-11-05/06 session and live probes.
> Present-tense facts come from the registers, the record of that session and probes on 2026-11-05 and
> 2026-11-06; anything older or not checked again is dated or marked as not verified.
> History: first written on 2026-10-24 (21:15 Cairo) in a cloud sandbox, so the work could continue in
> any environment and with any model; updated on 2026-10-25 (the factory hero) and 2026-10-27 (live
> statuses, the machine's tools). It replaced the handoff of 2026-08-05.
>
> This file is **not** one of the canonical docs (`CLAUDE.md` §11). It is a starting point.
> `ISSUES.md` is the living register and always wins. When this goes stale, rewrite or delete it.
>
> `REMASTER-PLAN/HANDOFF-2026-10-27.md` (Claude Desktop to Claude Code) is a snapshot of 2026-10-27.
> Its git state (`b920aed`), its production commit (`3331b05`), its "n8n-zero Connected" and its next
> step (`W-40`, closed as `CL-100` that day) are all out of date: read it for history only. The owner's
> own log, in Arabic, is `WORKLOG.ar.md`; its entry ٥٤ is the full record of the 2026-11-05/06 session.

> ## Update, 2026-11-11 (night) — `content-repost` is being built; read this first
>
> - **Decisions:** ADR-098 (a thin workflow over a media service; progress is facts from the producer, drawn
>   once by the control plane; no key is sent to the engine) and ADR-099 (no Claude or ElevenLabs in the
>   product; Gemini's cheapest paid tier until our own models exist; our models are never billed).
>   Contracts and tickets: `docs/CONTENT_REPOST_SPEC.md`.
> - **Built (`T1`, `T2`):** `app/src/lib/progress/`, migration `0019`, the run event's `progress`, the bar on
>   the Runs page, `/design-preview/progress`; `addons/media/` (Python's standard library and ffmpeg) with
>   the server check; `app/src/lib/templates/content-repost/n8n-workflow.json`.
> - **On customer zero (`<contabo-server>`):** the service is the container `uwu-media-media-1` on `n8n_default`
>   (compose project in `/opt/uwu/media/app`, keys under `/opt/uwu/media`, a source copy in
>   `/opt/uwu/media-src`). The workflow `uwuContentRepost` is published in n8n with three credentials.
>   Start a run: `python3 /opt/uwu/media-src/addons/media/install/start-run.py check`. After a change:
>   copy `addons/media` and the workflow file there, then run `install/install.sh` on them. Execution 1 in
>   n8n is an orphan of the first failed try; it ends by itself when its three-hour wait runs out.
> - **Pull request 2 is open and must not be merged yet (the owner, 2026-11-12).** The branch was pushed at
>   his word and its five checks passed. He then said not to merge: he will first try the product as an
>   ordinary user, then a review is held, and only then is the merge, and with it this build, decided. The
>   pull request is a draft for that reason, with Auto-fix on. Work continues on the same branch.
>   (ADR-100, a branch deployed to the site that exists, was a wrong reading of his words and is taken
>   back: `ME-88`.)
> - **He tries it on the development environment (ADR-101, 2026-11-12), never on production.** The Worker
>   `uwumat9-app-dev` at `https://uwumat9-app-dev.frosty-tree-6e8c.workers.dev`, published from the checked-out commit with
>   `cd app && npm run cf:deploy:dev` (about four minutes; it stops on a dirty tree, an `.env` file in
>   reach, packages that differ from the lockfile, or a configuration that shares anything with
>   production). Run it from a worktree: the main checkout holds `app/.env.local`. **`app/wrangler.jsonc`
>   is the development Worker; production's file is `app/wrangler.production.jsonc`, and every
>   production command names it.** Both files have wrangler run `scripts/wrangler-gate.mjs` before any
>   build: a deploy typed by hand stops (production from GitHub only, development from `cf:deploy:dev`
>   only), `wrangler types` and a local `wrangler dev` go through, and no bundle that carries `.env` values
>   runs. Name production by its file, never by `--name`. The owner's main checkout is on `main` and keeps
>   the old files (production as the default, no gate, a bundle of 2026-11-03 with production's keys)
>   until the merge reaches it: never run wrangler there (OWNER_TASKS د-٣٦). No database, by the owner's decision (ADR-102):
>   what needs data is tried on his machine, and database work is proven on the SQL harness before it is
>   applied. Its `TOKEN_ENCRYPTION_KEY` is a Worker secret made on the spot that nobody holds a copy of.
> - **Not deployed, and `0019` is not applied to the live database.** None of this shows on
>   `dashboard.uwumat9.com` until `T3`: the owner's د-٢٨, د-٣٢ and د-٢٩, then the migration and a Deploy,
>   each with his word, **in that order** (ADR-102): the code reads `progress`, and a database without `0019`
>   answers 42703, which now stops the write (a sync says nothing changed, a run event gets 503; `ME-89`).
>   After pasting 0019, `supabase/checks/after-0019.sql` reads four `true` before the Deploy (OWNER_TASKS د-٣٧).
>   A migration that creates a table writes its own grants: Supabase's announced default (ISSUES §3).
> - **Next:** `T3`, then `T4` (install from the dashboard) and `T5` (the egress gateway and the first real
>   stage, where `PRD-18` closes).
> - **Still his to answer (`PRD-22`):** learning limits and the golden set, and the central model service
>   of the model program; each was explained again in the reply of that night.
>
> ## Update, 2026-11-10
>
> Where this file and the block below differ, the block wins; `ISSUES.md` wins over both.
>
> - **Customer zero is Linux again.** The owner reinstalled `<contabo-server>` from Contabo's panel as Ubuntu
>   24.04.5 with Contabo's n8n app: n8n (stable) behind Caddy, both in Docker, files in `/opt/n8n`, served
>   as `<contabo-server>`. §4b's Windows rows are history. `SEC-49` closed as `CL-103`.
> - **Access:** `ssh -i ~/.ssh/contabo_ed25519 root@<the server's address, in Contabo's panel>` (key only; `00-uwu-hardening.conf`).
>   Contabo's firewall "MY Home" admits TCP 22 and 3389 from the owner's address only, so ports 80 and 443
>   do not answer from outside and n8n opens only from a browser on the server. The owner has a desktop
>   (XFCE, xrdp, user `uwu`). VNC Control in Contabo's panel is the way in when his address changes.
> - **Still open on that server (`INF-13`):** n8n's first sign-in and password (د-٣٢), a new Tunnel on
>   Support@ and its CNAME (د-٢٨), the API key into the platform, and the tailnet.
> - **The bought address is accepted (`PRD-18`, ADR-097 amended 2026-11-11).** The protocol is a tool,
>   `scripts/egress/` (66 tests, `npm run egress:test`); a copy is on the server in `/opt/uwu/egress`, with
>   Node, yt-dlp, deno and ffmpeg under `/opt/uwu`. The owner bought a dedicated IPRoyal address (Germany)
>   and says it is on a monthly term. The run folder is `/opt/uwu/runs/iproyal-de-1`. Both rounds passed and
>   the sampler finished (289 of 290 good). The owner dropped the vendor's written AUP answer from the plan,
>   so the tool records a waiver (`manual --aup waived`) and the verdict reads `KEEP_WITH_NOTES` (17:48 UTC
>   on 2026-11-11). **Do not ask him for that answer again.** The meter relay (`egress-relay`) still runs
>   with the test's 400 MiB budget and has about 37 MB left: the product's own gateway replaces it, and
>   nothing should be fetched through it until then. Still his to do: change the proxy password. `W-45`
>   lists what the tool's end-of-window evidence does not cover.
> - **Sub-agents:** the owner's rule since the evening of 2026-11-10 is two at most, on Opus 5.5, never
>   nested, their work reviewed in the main session (`ME-77`).
> - **The prototype has had two rounds (`PRD-22`).** The owner liked the first clips (2026-11-11) and asked
>   for professional noise reduction and larger captions. Round two is on `prototype/content-repost-clips`
>   at `25a3022`: the voice goes through DeepFilterNet3 before the chain's own spectral gate, and the
>   captions are a fifth larger. On the server: the cleaner is `/opt/uwu/proto/bin/deep-filter` (upstream's
>   0.5.6, its hash in `voice.py`), run only through `systemd-run` with no network as `nobody`; the DNSMOS
>   model is in `/opt/uwu/proto/models/dnsmos/`; the first round's code is kept in `/opt/uwu/proto/code-v1`
>   and its files in each clip's `out-v1/`. His copies are in his Videos folder, the second round in a
>   `v2` folder inside the first. He has not yet said which layout he prefers, nor heard round two.
> - **How to write to him (his rule, 2026-11-11 evening):** short and ordered, and every topic carries
>   its own why and an example where it is mentioned. He should never have to scroll up to recall what a
>   term means (`follow`, `dynamic`, Colab). Explain it again, in a line, each time.
> - **Next:** his ears on round two and his choice of layout (د-٣٣); his answers to the plan's eleven
>   questions, which were sent to him as one form on 2026-11-11; then the ADRs, the glossary terms, a spec
>   and tickets. He asked for the plan in twelve points and added a thirteenth (voice clean-up); it is
>   proposed in `REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md` (research in `docs/research/content-repost-*.md`).
>   No code before his answers.
> - `CLAUDE.md` §0.1 still says the Contabo server runs Windows; that line is fixed at the end of the
>   session (§15).

---

## الجزء أ · للمالك (زاك)

### ١) حدّث نسخة المشروع على جهازك
نسختك في `D:\n8n ERP ZAC CODES` على الفرع `main` عند `10496cf`، يعني ورا GitHub بكوميت واحد (`3535091`)، وهتتأخر
أكتر بكوميت التوثيق اللي بعده (اتقاس ٦ نوفمبر). افتح PowerShell:
```powershell
cd "D:\n8n ERP ZAC CODES"
git status                       # مفيش ملف متعدّل (modified)؛ الملفات اللي مش متتبَّعة بتاعتك عادي
git pull --ff-only origin main
npm run setup                    # بيسطّب حزم app وبيركّب الـhooks
```
لو `git status` طلّع ملفات متعدّلة: **ماتعملش pull**، وابعت النتيجة للموديل يقرّر معاك.

### ٢) الأدوات اللي بتشتغل بيها
- **Claude Code جوّه تطبيق Claude** (تبويب Code): ده اللي اشتغلنا بيه ٥ و٦ نوفمبر. بيقرا `CLAUDE.md` لوحده، وإعدادات Claude Desktop
  على الـAPI مكتوبة في `docs/CLAUDE_DESKTOP.md` (`ADR-092`). ولو عايزه في الترمينال: `winget install Anthropic.ClaudeCode`، وبعدين
  `cd "D:\n8n ERP ZAC CODES"` ثم `claude`.
- **OpenCode بمفتاحك** (بديل؛ الخطوات دي اتكتبت ٢٤ أكتوبر ومااتراجعتش من ساعتها):
  1. **التثبيت:** `npm install -g opencode-ai` (أو `scoop install opencode` أو `choco install opencode`).
  2. **افتحه في المشروع:** `cd "D:\n8n ERP ZAC CODES"` ثم `opencode`.
  3. **المفتاح:** جوّه OpenCode اكتب `/connect` ← اختار **Anthropic** ← الصق مفتاحك. المفتاح بيتعمل من Claude Console
     (`platform.claude.com` ← API keys)، وOpenCode بيحفظه على جهازك في `~/.local/share/opencode/auth.json`. **ماتحطّوش في أي ملف
     جوّه المشروع، ولا تبعته في أي شات.**
  4. **الموديل:** اكتب `/models`: `anthropic/claude-opus-5-5` للقرارات الكبيرة (معمارية وأمان وتصميم)، و`anthropic/claude-sonnet-5-5`
     أرخص للمهام الصغيرة.
  5. **قواعد المشروع بتتحمّل لوحدها:** `opencode.json` بيخلّي OpenCode يقرا `CLAUDE.md` مع كل جلسة، و`AGENTS.md` بيوجّه أي موديل للملف ده.
  6. **التكلفة:** `CLAUDE.md` بقى حوالي ٩٩ كيلوبايت (اتقاس ٦ نوفمبر)، وبيتبعت مع كل رسالة. لو التكلفة عالية، شيل سطر `instructions`
     من `opencode.json`، وقول للموديل يقرا `CLAUDE.md` بنفسه أول كل جلسة.
- **أول رسالة لأي موديل جديد:**
  > اقرأ `REMASTER-PLAN/HANDOFF.md` ثم `ISSUES.md` و`ROADMAP.md`. قولّي بالعربي البسيط وصلنا لفين والخطوة الجاية إيه.
  > ماتعدّلش أي ملف لسه.

### ٣) Blender MCP (لو رجعت لصورة البطل)
مش محتاجه دلوقتي: البطل خلص واتنشر (`ADR-086`)، ود-١٩ اتعمل. لو احتجته: خطوات `docs/OWNER_TASKS.md` د-١٩ من ١ لـ٣، وبدل خطوة ٤
حط ده في ملف الإعدادات العام بتاع OpenCode `C:\Users\MSi\.config\opencode\opencode.json` (لو الملف فيه حاجة، ضيف `mcp` جنبها):
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "blender": {
      "type": "local",
      "command": ["cmd", "/c", "uvx", "mcp-for-blender"],
      "enabled": true,
      "environment": { "DISABLE_TELEMETRY": "true" }
    }
  }
}
```
وبعدها: افتح بلندر ← **N** ← تبويب **MCP for Blender** ← **Start MCP Server**، وبعدين `opencode`. **احفظ شغلك في بلندر الأول.**
الإضافة بتشغّل كود بايثون من غير كلمة سر على `localhost:9876`، فماتفتحش البورت ده لبرّه جهازك.

### ٤) حدود ثابتة مهما كان البرنامج أو الموديل
- **النشر بموافقتك الصريحة بس**، ومن GitHub ← Actions ← **Deploy** ← اكتب `deploy` في خانة التأكيد. الخطوة دي بتعيد كل الفحوصات قبل
  ما تنشر. **ودلوقتي مفيش نشر قبل د-٢٩** (توكن لحساب Support@).
- **مفيش نشر من الجهاز أبدًا** (`npm run cf:deploy`): بيحط مفاتيح `app/.env.local` جوّه كود الـWorker، وده اللي حصل في نشرة ٣ نوفمبر
  (`SEC-48`، `ADR-095`).
- **الباسوردات بتكتبها إنت بس** (في التيرمنال أو الـRDP أو اللوحات)، والموديل بياخد اسم المستخدم بس، أبدًا الباسورد ولا التوكن.
- **الموديل مايقراش ملفات الأسرار:** `app/.dev.vars`، `app/.env.local`، `R2-CREDENTIALS.txt`.
- **مفيش مسح** لأي حاجة غير بعد ما الموديل يشرحها (هي إيه، وليه، وإيه اللي يحصل لو اتمسحت أو فضلت) وإنت توافق. و`reels-clips`
  مايتمسحش.
- **مفيش شرا، ولا توليد صور أو فيديو مدفوع،** غير بموافقتك.

### ٥) اللي مستنيك دلوقتي، بالترتيب (التفاصيل خطوة بخطوة في `docs/OWNER_TASKS.md`) *(اتحدّثت 2026-11-11)*
0. **د-٣٣:** اتفرّج على المقاطع التجريبية التلاتة (اتعملوا ليلة ١٠ لـ١١ نوفمبر على سيرفر العميل صفر) وقول رأيك، وجاوب على
   سؤالين في برنامج الموديل (`REMASTER-PLAN/MODEL-PROGRAM.ar.md`، القسم ٩).
1. **د-٣١:** رد IPRoyal المكتوب على سؤال يوتيوب في سياسة الاستخدام، ورقم الاستهلاك من لوحتهم يوم ١١ نوفمبر الصبح، وبعد
   القرار تمديد العنوان ٣٠ يوم، وتغيير باسورد البروكسي.
2. **د-٣٢:** أول دخول على n8n في سيرفر Contabo وتغيير الباسورد، وبعدين مفتاح الـAPI لما الـTunnel يشتغل.
3. **د-٢٨:** سجل CNAME واحد لـ`n8n-zero` في زون Support@، بعد ما يوصلك معرّف الـTunnel.
4. **Tailscale:** توافق على السيرفر مرة واحدة من اللينك.
5. **د-٢٩:** توكن Cloudflare لحساب Support@ في GitHub، وتأكيد إن الحساب على Workers Paid، وموافقة صريحة على النشر.
6. **د-١:** تغيير المفاتيح المكشوفة بعد أول نشرة.
7. **قرارات:** أيوه أو لأ على كل حاجة في الحساب القديم بعد الشرح؛ وأسئلة خطة `content-repost` لما توصلك.
   **ومفتوح من قبل:** د-٢٢ ود-٢٤ ود-١٨ ود-٢٠ ود-١٦ ود-١-ب، وإيميل ترخيص n8n (`PRD-11`).
   *(د-٣٠ اتعمل يوم 2026-11-10: السيرفر بقى Ubuntu ومفتاح الموديل عليه.)*

---

## Part B · For the agent (any model, any tool)

### 0 · The ninety-second version

UwUMat9 is an **engine-agnostic automation control plane** (Next.js 15.5 + React 19 on Cloudflare
Workers through OpenNext; Supabase for the database, auth and the vault). Read `CLAUDE.md` §0 and §0.1
before anything; it is the law of the project. The product runs: the public site, the dashboard, the
n8n and Make adapters, live statuses (ADR-091) and the operators' `/platform` page (ADR-087). The work of
2026-11-05/06 is infrastructure, not features:

1. **Production moved to the company's Cloudflare account** ("Support@uwumat9.com's Account", ADR-095),
   by hand: the zone and a hand-built bundle on 2026-11-03, the five Worker secrets on 2026-11-05. The
   bundle that serves is still that hand build (`/api/health` answers `"commit":null`), and it carries
   the values of `app/.env.local` (`SEC-48`). One Deploy replaces it, and that waits on a token scoped to
   the new account (`OWNER_TASKS` د-٢٩).
2. **Customer zero** moves from the AWS server to the Contabo VPS `<contabo-server>`, which the owner turned
   into a Windows server himself. n8n is not installed on it yet, the agent's key is not on it (د-٣٠), and
   `n8n-zero.uwumat9.com` does not resolve (`INF-13`).
3. **YouTube egress** for the first template (`content-repost`) is one bought, dedicated static ISP
   address (ADR-097): IPRoyal Germany first, Oxylabs as the backup, bought only after written support
   answers (د-٣١).

**Since 2026-11-10** (the lines above describe 2026-11-06; `ISSUES.md` `INF-13`, `PRD-18`, `PRD-22`, `PRD-23`
and `INF-16` are current):

4. **Customer zero's server is Ubuntu 24.04** with Contabo's n8n app, a desktop for the owner (`uwu`), and
   the agent's key (`root`, key only). The bought egress address (IPRoyal, Germany, monthly) passed both
   rounds of its acceptance test and is kept: the owner dropped the vendor's AUP answer from the plan, and
   the verdict reads `KEEP_WITH_NOTES` (2026-11-11).
5. **`content-repost` has a proposed plan** (`REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`) with eleven
   questions for the owner, and **a throwaway prototype** of its clip pipeline on the branch
   `prototype/content-repost-clips` (never merged): three clips made on customer zero's server, in two
   rounds (the second with a cleaned voice and larger captions), its verdict in
   `prototypes/content-repost/README.md` there. No template code is written from it.
6. **A model of our own is proposed** (`REMASTER-PLAN/MODEL-PROGRAM.ar.md`, research in
   `docs/research/own-model-program.md`). Nothing is trained. Measured: that server cannot run a
   4-billion-parameter language model (`INF-16`), so the proposal starts with the speech model.

**Nothing deploys, is bought or is deleted without the owner's explicit OK.**

### 1 · Where things are (2026-11-06)

| | |
|---|---|
| Repository | `github.com/godinfinity19/UwU` (private), default branch **`main`** |
| `origin/main` | `3535091` (docs; pushed 2026-11-05 22:31 UTC; CI run `42122161110` green). Since `0cc0213`, the last deployed commit, the only change under `app/` is the `account_id` line in `app/wrangler.jsonc`. The register edits of 2026-11-06 and this file go into the next docs commit |
| Production | "Support@uwumat9.com's Account" (`453f163f870a488f15968e131648c1c2`, the `account_id` in `app/wrangler.production.jsonc`), Worker `uwumat9-app`, hosts `uwumat9.com` and `dashboard.uwumat9.com`. It serves the hand-built bundle of 2026-11-03 (`/api/health` → `"commit":null`, re-measured 2026-11-06 09:48 UTC) with the five secrets the owner set by hand (version `921ed393`, 2026-11-05 12:59 UTC). The live socket answers 426, so the vault key is set; a `wrangler tail` at about 20:01 UTC on 2026-11-05 saw the minute's cron and the queue `uwumat9-engine-health` end `ok` |
| Last Deploy | run `40514322219`, 2026-10-27 13:41 UTC, shipped `0cc0213` to the **old** account. None since |
| Old account | the personal account `3a2f73a9…`. Its cron is empty (`schedules: []`); its last invocations were in the 14:00 UTC hour of 2026-11-05. It still holds the UwU leftovers: the old Worker with 10 secrets, its Queue, its Durable Object namespace, the Tunnel `customer-zero`, and the R2 bucket `reels-clips` (empty, kept on the owner's word). Each leftover is deleted only after an explanation and his yes; `reels-clips` never |
| Customer zero | Contabo `<contabo-server>`, Windows (§4b). The AWS server of 2026-10-25 is history (§4b) |
| Owner's checkout | `D:\n8n ERP ZAC CODES` on `main` at `10496cf`, one commit behind `origin/main` (`git worktree list`, 2026-11-06). Untracked there and his, never to be committed (as listed on 2026-10-27; the 2026-11-05 sweep saw the same kind of files): his personal and company PDFs, `.kiro/`, `n8n/`, `New Vision UwUMat9/`, a root `package-lock.json` (it makes Next pick the repo root as the workspace root and warn), and the production pack `UwUMat9_Blender_Production_Pack/` (with `07_DELIVERY/`, the factory's deliverables). Stage files by name. Claude Code sessions also work in worktrees under `.claude/worktrees/` (2026-11-05/06: `claude/akhbar-360b68`, pushed with `git push origin HEAD:main`) |
| Owner's git identity | `godinfinity19`; `core.hooksPath = scripts/hooks`, the hooks of the main checkout |
| Hosts | `uwumat9.com` (site) · `dashboard.uwumat9.com` (dashboard), one Worker `uwumat9-app` |
| Notion | a page "UwU" (`410dc3ed-41de-810f-ab46-e36da4374b61`) was created on 2026-11-06 as a draft, to mirror the project for the owner; its sub-pages come after the push (not verified when this was written) |

Commits made on the owner's machine carry his identity (Claude Code adds a `Co-Authored-By`
trailer); two from 2026-10-24 were authored as `Claude <noreply@anthropic.com>` in a cloud sandbox.

### 2 · Read order, and the rules that are easy to miss

`ISSUES.md` → `CLAUDE.md` → `ROADMAP.md` (Current focus) → `DECISIONS.md` (ADR-095 to ADR-097 are the
latest) → `docs/OWNER_TASKS.md` (Arabic, what only the owner can do; د-٢٨ to د-٣١ are the current ones)
→ `docs/MASTER_OVERVIEW.md` when you touch code. Then:

- **The memory loop (`CLAUDE.md` §0).** Close every task by updating `ISSUES.md`, `ROADMAP.md`,
  `CHANGELOG.md` and, when a shape was chosen, `DECISIONS.md`. Then append one block to
  `REMASTER-PLAN/SESSION-LOG.md` (append only, English, valid YAML; `npm run memory:strict` lints it).
  **New ids come from the banner at the top of `ISSUES.md`** (next free on 2026-11-06, after the docs
  commit: `SEC-50 · BUG-24 · INF-16 · PRD-22 · W-45 · ME-76 · CL-103 · ADR-098`; it moves, so re-read
  it). `ADR-094`, `W-44` and `ME-63` to `ME-70` are burned by `archive/channels-film`.
- **Every report carries a "Graph findings" section** (`CLAUDE.md` §0). The owner's main checkout has
  `graphify-out/`; worktrees have none, and lean-ctx refuses to read the main checkout's from a worktree.
  Say so when it applies.
- **Report to the owner in simple Egyptian Arabic.** Short, no jargon, no long dashes, and that includes
  the buttons and the progress notes: on 2026-11-05 several came out in English, and he answered with
  English button labels.
- **Editor and display set-up is not project work** (the owner, 2026-11-05): a VS Code setting he once
  asked for in this project's chat was recorded here by mistake and has been removed. Keep such requests
  out of the repository and out of project reports.
- **A tool or security setting that blocks you is his decision** (lean-ctx's shell allowlist, Claude
  Code's permission classifier). The classifier refused the scripted upload of the production secrets,
  SSH to customer zero and the CI change for `INF-15` (2026-11-04/05). Say what was blocked and ask; never
  route around it.
- **Deploy only with his explicit OK, only through the `Deploy` workflow, and not before د-٢٩**
  (`gh workflow run deploy.yml --ref main -f confirm=deploy`, or the Actions page). **Never
  `npm run cf:deploy` from a machine:** OpenNext bakes the local `.env*` files into the bundle (`SEC-48`).
  `README.md`, ISSUES §3 "النشر", `docs/OWNER_TASKS.md` د-٦ and `CLAUDE.md`'s hosting notes still call the
  laptop path a fallback; ADR-095 forbids it. Never deploy a build made in a sandbox without Google Fonts.
- **Ask before `wrangler tail` or the dashboard's "Begin log stream"**: the dashboard's stream restarts
  the Worker's Durable Objects and drops every open page's live socket (ISSUES §3), and a tail likely does
  the same. A tail ran on production at about 20:01 UTC on 2026-11-05 without asking; its effect was not
  measured.
- **Servers:** read the server before you ask for anything. `ssh -v` shows the SSH banner, the OS and the
  login methods (`ME-75`: rounds were spent on a `root` password for a server that runs Windows). Check
  every vendor panel path on the vendor's own help page and give a second way (`ME-74`). The owner types
  passwords himself, in a terminal tab or a panel; ask him for a username, never a password.
- **Deletes:** say what it is, why, and what happens if it is deleted or kept; then wait for his yes.
- **Subagents only when he grants them.** On 2026-11-05 the agent took "ultracode" being on as the grant
  and asked him to confirm; no answer yet.
- **Secrets:** never read `app/.dev.vars`, `app/.env.local` or `R2-CREDENTIALS.txt` into your context;
  never print a key; the Supabase `service_role` key is never the anon key. A public SSH key is named by
  its fingerprint. Contabo's four API credentials go only into Worker secrets on Support@
  (`lib/contabo/secrets.ts` names them).
- **Copy:** every string is a key in `lib/messages.ts` (English primary, Arabic complete). One version,
  one language (`copy-rules.test.ts`). No long dashes in the site's sentences. Hyphen-joined names go
  through `keepNamesWhole`. No price printed while nothing is sold.
- **Built or Soon has one source:** `lib/engines/registry.ts` and `lib/templates/catalog.ts` (ADR-058).
  Unbuilt things are shown locked with a Soon badge, never as working, never hidden. `content-repost` is
  still `soon`, and no template builder exists.

### 3 · Running and checking everything (owner's Windows machine)

**The machine's tools.** Claude Code here can do the work itself, so it does; it asks the owner only for
a sign-in, a secret, a paid or destructive approval, or a product decision.

- **Claude Code** (2.1.317 in the Claude desktop app on 2026-11-05) runs Git Bash and PowerShell tools;
  the owner's own terminal is PowerShell. It can open tabs in the owner's Terminal panel and read them:
  that is how he typed a password into tab `c2` on 2026-11-05 (`c1` was left at its prompt), and never
  in the chat.
- **lean-ctx** gates the commands. Refused between 2026-10-27 and 2026-11-06: `powershell`, `tasklist`,
  `tailscale`, `node -e`, `bash -c`, `timeout`, `eval`, sourcing a file (`. /etc/os-release`), and paths
  outside the worktree (the main checkout's `graphify-out/`). Write a script file and run `node <file>`.
  `lean-ctx allow tailscale` and `lean-ctx allow-path "D:/n8n ERP ZAC CODES"` would lift two of these;
  that is the owner's call.
- **git:** remote `https://github.com/godinfinity19/UwU.git` (private), credentials working. `pre-commit`
  runs `gitleaks git --staged` and fails closed; `pre-push` runs `memory-check`, which fails when the
  graph is older than `HEAD` (in a worktree with no `graphify-out/` it only warns). So: commit, then
  `graphify update .`, then push, each step gated on the one before (`&&` in Bash,
  `if ($LASTEXITCODE -eq 0) { … }` in PowerShell; `ME-60`).
- **gh:** signed in as `godinfinity19` (it listed the CI and Deploy runs on 2026-11-06). It dispatches and
  watches deploys: `gh workflow run deploy.yml --ref main -f confirm=deploy`, `gh run watch <id>
  --exit-status`, `gh run view <id> --log-failed`. `gh secret list` shows names and dates only; whether
  the agent may set a repository secret from here (`CLOUDFLARE_ACCOUNT_ID` after د-٢٩) is not verified.
- **wrangler** 4.151.1 (`app/node_modules`): OAuth login on Support@ (`workers` write, `connectivity`
  admin, `zone` read; it warns that some scopes are missing), as of 2026-11-05 20:00 UTC. It can create
  Tunnels but not DNS records. Use it to read (`npx wrangler deployments list`, `npx wrangler secret list`,
  `npx wrangler queues list`): **in `app/` these read the development Worker unless they say
  `--config wrangler.production.jsonc`** (ADR-101). Never `wrangler deploy` production by hand; ask before
  `wrangler tail`.
- **Claude's own connectors** (2026-11-05/06): the Cloudflare tool reaches only the personal account
  (17 Workers, most of them other projects); the Supabase tool sees two unrelated projects, not this one;
  Notion is the owner's personal workspace with no teams.
- **SSH keys on the owner's PC** (`~/.ssh`): `contabo_ed25519` (the agent's key for Contabo, created
  2026-11-02, `SHA256:YAwks5J4h6q11dddMWCSsK5Qs/GQub45dvgps55rdw4`), `uwu_aws_ed25519` (the AWS server)
  and `rf_deploy`. Never read a private key.
- **Local Worker checks:** `npm run cf:build`, then `wrangler dev --config wrangler.production.jsonc` with
  `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false`. Never run the scheduled or queue handler, nor sign an
  internal call, locally: `app/.env.local` holds the production Supabase keys and the production vault key
  (measured 2026-11-05). A Worker typecheck counts only from a clean clone without env files (`ME-58`).
- **graphify:** `graphify update .` is incremental and free; `graphify label` calls an LLM, so ask first;
  `graphify-out/` is gitignored (`ME-3`).
- **Browsers:** the owner uses Brave. Ask before signing in anywhere; never type a password.
- **Secrets on disk:** never read `app/.dev.vars`, `app/.env.local` or `R2-CREDENTIALS.txt` into the
  context, and never print a key.

Node **22** (`.nvmrc`), npm. From the repo root:

| What | Command |
|---|---|
| Install + hooks | `npm run setup` |
| Dev server | `npm run dev`. It reads `app/.env.local`, which the owner keeps; never print it |
| Type check · lint · unit tests | `npm run typecheck` · `npm run lint` · `npm test` (600 tests on 2026-10-27, per ROADMAP). CI runs the unit tests, the typecheck, lint, the build and the dead-class gate on every push; green on `3535091` |
| Production build | `npm run build`, or the Worker bundle: `cd app && npm run cf:build` |
| **UI gate** (ADR-076) | `cd app && npm run cf:build && npm run ui:check:worker`. It is a bash script: run it from **Git Bash**. It uses the installed Google Chrome and takes 20 to 40 minutes. One group: `UI_CHECK_ONLY=contrast` (also `pages`, `dialogs`, `menus`, `sheets`, `motion`) |
| Dead Tailwind classes | `node scripts/check-dead-classes.mjs` (the only gate for classes outside the replaced scales) |
| Memory files | `npm run memory:strict` · `npm run memory:test` (it also runs as `pre-push`). On 2026-11-06 09:25 UTC: 0 failures, 1 warning (no graph in the worktree) |
| Secrets in a commit | the `pre-commit` hook runs `gitleaks` and **fails closed** without it (`GITLEAKS_BIN=…` to point at it) |
| Semgrep | `npm run scan:code:diff`, or leave it to CI |
| Share card · hero | `cd app && npm run og:card` · the hero: render headless, then `npm run eco:hero -- --frames <dir>` (`app/scripts/eco-factory/README.md`; then `still.test.ts` passes). Its tools' own tests, which CI does not run (`W-34`): `npm run eco:test` and `python -m unittest discover -s scripts/eco-factory -p "test_*.py"` from `app/` |

The UI gate last ran inside Deploy run `40514322219` (`0cc0213`, 2026-10-27) on the bundle it shipped,
green. Run it yourself first if you touch UI; the Deploy workflow runs it again on what it ships.

### 4 · The hero: the automation factory (ADR-086)

**History.** The engine-orbit scene (ADR-084) was rejected on 2026-10-24; a toy-town terrarium was
"not professional"; a studio-product terrarium (v3e) never got a verdict. On 2026-10-25 the owner
sent his own production pack (`UwUMat9_Blender_Production_Pack/`, untracked: the approved reference,
White and Dark targets, element sheets, a 12 s loop specification, an acceptance checklist,
`scene_spec.json`) to be built in Blender and put in the hero. For the moving part he chose a
transparent video rendered in Blender, not a live GLB. It is live since `6dfef8f` (2026-10-25).

**What exists** (`app/scripts/eco-factory/`; its README has the commands):
- `factory/` builds the scene "UwU Automation Factory" from `config.py`'s numbers: the logo slab
  (from `logo_outline.json`, traced by `trace_logo.py`), a 160° belt whose slats hang from one
  rotating carrier, four processing gates with doors, two stations with lips, shutters and lit
  chambers, two arms (an analytic two-link solve keyed frame by frame), seven cubes on
  `Cube_Master`. `apply_mood` switches White and Dark on the same meshes, from
  `factory/moods/white.json` and `dark.json`; a render stamps its own mood's file only, so the
  site's stamp holds White's.
- The loop: 0–6 s the arms pick and place while the belt stands still; 6–11 s the belt advances one
  pitch in two halves, and in the dwell between them every gate's doors are shut while each cube
  becomes one step further (blank → gear → branch → stop → done); 11–12 s everything holds. Frame
  720 equals frame 0.
- `render.py` builds and renders headless: `blender -b --factory-startup -P render.py -- still |
  frames | sequence | views | blend …`. In `-b` it renders the window's scene only (ISSUES §3).
- `encode.mjs` (`npm run eco:hero -- --frames <dir>`) writes the two WebP stills, the WebM (VP9 with
  alpha, BT.709), the previews and the stamp, starting the web loop on `fromFrame` from `still.ts`.
- `HeroVisual.tsx` shows the still; on a capable desktop, after idle, the paused loop covers it and
  then plays, pausing off screen and in a hidden tab. Safari, iOS, phones, data-saver and reduced
  motion keep the still (`W-33`).
- The pack's deliverables that are not web assets (the `.blend`, 2400 px stills and 60 fps frame
  sequences in both moods, reference views, previews, the QA report) are in
  `UwUMat9_Blender_Production_Pack/07_DELIVERY/`, outside git, all rendered from the factory code
  committed in `bc06ac9`.

**If the owner asks for a change:** it goes into `config.py` (sizes, timings), `moods/white.json`
(colours, finishes, lights) or a part's module; then render White again (about an hour on his RTX 5060)
and `npm run eco:hero`, or `still.test.ts` fails. A change to `moods/dark.json` alone needs only the
pack's Dark renders. A HEVC-with-alpha loop for Safari needs a Mac (`W-33`).

**Blender MCP** is set up on his machine (د-١٩), but a long build through it stopped the addon's server
once (`ME-39`): use MCP to look and for small edits, and build and render headless. To use it again he
presses Start MCP Server in Blender's N panel (state as of 2026-10-25).

### 4b · Customer zero

**Now: the Contabo VPS `<contabo-server>`** (bought 2026-11-05).

| What | State |
|---|---|
| Server | "Cloud VPS 6 (2026)", region EU, `<the server's address, in Contabo's panel>`. Ordered with a Linux image (the panel showed user `root`); the owner then installed Windows on it himself, replacing Linux (his words, 2026-11-06). Edition and licence unknown: a VPS ordered with Linux carries no Windows licence from Contabo, and that is his call. It sits in the owner's Contabo account; our Contabo adapter did not order it, since its four API values are not set yet (د-١٨, `W-31`) |
| Ports | Measured 2026-11-06 09:18 UTC from the owner's line: 22 answers `OpenSSH_for_Windows_10.4 Win32-OpenSSH-GitHub` (methods publickey, password, keyboard-interactive); 3389 (RDP) accepts TCP; 5678 times out. Whether 22 and 3389 are open to the whole internet or only to his address is unknown, because the probe ran from his line |
| Access | There is no `root` on Windows, which is why every root password and key attempt was refused (`ME-74`, `ME-75`). The agent's key (§3) is not on the server. His Windows account was locked when he tried RDP at 00:11:03 UTC on 2026-11-06 (`0xd07`, too many logon attempts; who made them is unknown; `SEC-49`) |
| The way in (د-٣٠; guidance given, not confirmed done) | 1) Contabo's network firewall allows TCP 3389 and 22 from his address only, attached to `<contabo-server>` (his panel shows NETWORK → Firewall; Contabo's help calls it Network Services → Firewall). A public RDP port draws password-guessing bots that lock the account. 2) The lockout: wait it out (a Windows default is often about 10 minutes; not verified on this server) or use Contabo's VNC console (VNC Control on the VPS: enable, reboot, set a VNC password, connect with TightVNC or RealVNC; whether a console logon escapes the lockout is not verified). 3) In an elevated PowerShell, append the agent's public key to `C:\ProgramData\ssh\administrators_authorized_keys` (an administrator's key goes there, not in `~/.ssh/authorized_keys`), then `icacls` it with `/inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"`, because Windows ignores the file when others can write it. 4) He sends the Windows username only (probably `Administrator`; not verified). Contabo's "Reset Credentials" is meant for Contabo's own images and likely does not apply to his install (inference) |
| After the key works (the agent) | Turn off password SSH. Install Tailscale (he bought Tailscale Business for one year on 2026-11-05) and have him approve the device once from the link; then close 22 and 3389 to the internet. Install n8n natively on Windows as on AWS (`W-35`: n8n warns that native installs are deprecated, and customer servers are meant to be Linux + Docker; he kept Windows), cloudflared, and a new Tunnel `customer-zero` on Support@ with ingress `n8n-zero.uwumat9.com → http://localhost:5678`. Send him the Tunnel id for the CNAME (د-٢٨). Check `https://n8n-zero.uwumat9.com/healthz` and the `Manual N8N` card. Likely, though no register records it: a new n8n owner account and API key on this n8n (his, as on AWS), then "Replace key" on the card (ADR-071). The n8n settings that worked on AWS: `N8N_HOST`, `WEBHOOK_URL`, `N8N_PROTOCOL=https`, a secure cookie, `N8N_PROXY_HOPS=1` |
| `n8n-zero.uwumat9.com` | NXDOMAIN (2026-11-05 20:19 UTC and 2026-11-06 09:48 UTC). Its old CNAME pointed at the Tunnel on the old account, and a `cfargotunnel.com` target serves DNS records on its own account only. `Manual N8N` read error at its check of 2026-11-04 23:16 UTC (`INF-13`, high) |

**Before: the AWS server** (2026-10-25, `CL-90`), as recorded then and not re-checked since 2026-11-04.
The owner's EC2 instance played customer zero: Windows Server 2025 Datacenter, `eu-north-1` (Stockholm),
2 vCPU, 7.7 GB RAM, 100 GB disk. Whether it still runs is not verified, and what happens to it is his call.

| What | As recorded |
|---|---|
| SSH from the owner's PC | `ssh -i C:\Users\MSi\.ssh\uwu_aws_ed25519 Administrator@<public IPv4>` (the IPv4 is in his EC2 console). Port 22 was open to his home IP only, in the security group **and** in the Windows Firewall rule `OpenSSH-Server-In-TCP` (his home IP `/32` and `100.64.0.0/10`); RDP likewise |
| Tailscale | the server was `100.71.70.59` in the owner's tailnet. A device moved between accounts gets a new IP (ISSUES §3) |
| n8n | 2.44.6 on Node 24.22.1, published through the Tunnel `customer-zero` (`681ce89e-…`, the Windows service `cloudflared`, no inbound port) at `https://n8n-zero.uwumat9.com`, which stopped resolving with the zone move. Set to that address (`N8N_HOST`, `WEBHOOK_URL`, `N8N_PROTOCOL=https`, secure cookie, `N8N_PROXY_HOPS=1`). Ran from the scheduled task `uwu-n8n` (`C:\uwu\n8n-start.cmd`, at startup, restarts on failure), data in `C:\uwu\n8n-data`, log `C:\uwu\logs\n8n.log`. The owner created its account and API key himself |
| Download tools | `C:\uwu\bin` (on the machine PATH): `yt-dlp` 2026.10.21, Deno 2.9.8, ffmpeg 9.0.2, gost 3.3.1 |
| Open | `SEC-47`: a security-group rule from `0.0.0.0/0` whose port range reads "0" (د-٢٢) |

**YouTube egress (`PRD-18`, high):**
- **The pilot (2026-10-25):** from the AWS IP every client answered `LOGIN_REQUIRED` ("Sign in to confirm
  you're not a bot"). Through the owner's home WE line (a reverse SSH tunnel from his PC, with
  `gost -L http://127.0.0.1:8081 -F socks5://127.0.0.1:1081` in front of it) the download needed no login,
  no cookies and no PO token; the "most replayed" heatmap came back (100 points); a clip from its peak took
  13 s to download and 60 s to render 1080×1920 on 2 vCPU. **ffmpeg does not speak SOCKS** (ISSUES §3).
- **ADR-096** (the home line at run time, committed in `a0bbf1d` at 23:45 UTC on 2026-11-04) was
  superseded the next evening by **ADR-097** (the owner's word at 19:56 UTC on 2026-11-05): one bought,
  dedicated static ISP address. The owner's words: buy a professional ISP service; it need not
  guarantee YouTube, but it must be a 100% dedicated residential IP that not many used before us, of high
  quality. Mobile lines and an Egyptian quota were ruled out the same day.
- **Seven vendors were read on their own pages** (Bright Data, Oxylabs, Decodo, NetNut, IPRoyal, Rayobyte,
  SOAX; `docs/research/youtube-egress-options.md`, "Vendors checked"). None guarantees in writing that an
  IP was never used before or that it is a real household line. IPRoyal, Oxylabs and Decodo say their ISP
  IPs are hosted in data centres and registered to ISPs, and dedicated only while the order runs. Bright
  Data blocks youtube.com; Decodo's FAQ says streaming targets cannot be reached on ISP proxies; NetNut's
  domains were seized; SOAX has no static product; Rayobyte has a 5-IP minimum.
- **The pick:** IPRoyal Dedicated ISP, Germany, 1 IP: a 24 h test from about $1.80, then 30 days from
  about $2.70 (a single IP may cost about $4). **Backup:** Oxylabs Dedicated ISP Germany ($3.30 per IP;
  self-service purchases are non-refundable). **Before paying** (د-٣١): written support answers on the
  exact price, prior assignment, the ISP and ASN, YouTube under the AUP (IPRoyal §3.2–3.3) and extending
  24 h to 30 days with the same IP. Access by IP allow-list of `<the server's address, in Contabo's panel>`, never a proxy password.
- **Acceptance, from the engine server, within the refund window and under 400 MB:** the ASN, the
  reputation, YouTube. The command-level steps live only in the research run's output, outside the repo,
  in Linux commands (`iptables` counters, `dig`, `whois`, `jq`, `/usr/bin/time`, `sed`);
  `docs/research/youtube-egress-options.md` names the services only. The ADR-097 amendment of 2026-11-06
  names a Windows equivalent for each (the vendor's own traffic counter, `Resolve-DnsName`, bgp.tools'
  whois over TCP 43 from a PowerShell `TcpClient`, `ConvertFrom-Json`, `Measure-Command`, `-replace`),
  and they still have to be written into that file step by step before the purchase. A sixth support
  question (2026-11-06): is the one-day order refunded or replaced if the address fails our test? IPRoyal
  refunds only an unresolved connectivity problem (within 24 h, under 500 MB), and one of its pages says
  one-day plans are not refundable (ADR-097, amended).
- **Kept from ADR-096:** only YouTube traffic takes the proxy, as an **HTTP** proxy; no silent fallback
  to the datacenter address (a run answers `EGRESS_DOWN` and waits); sections, not whole videos. None of
  this is code yet (no `EGRESS_DOWN` in `app/`, no clip worker).
- **The official path** (YouTube Analytics' audience retention report plus the customer's own file) is an
  open product idea, not decided. `PRD-18` stays high until the first `content-repost` run downloads
  through the bought address.

### 5 · Next steps, in order (2026-11-06)

1. **Close the memory loop for 2026-11-06** (the main session, in progress): commit the register edits
   (ISSUES `SEC-49`, `INF-13`, `ME-75`, `PRD-18` and the banner; OWNER_TASKS د-٣٠ for Windows and its
   summary row; the ROADMAP current focus; the ADR-095 status note and the ADR-097 amendment), this file
   and `WORKLOG.ar.md`, with a CHANGELOG entry and a SESSION-LOG block; `memory-check --strict`; push.
   Then fill the Notion page "UwU" and send the owner its link.
2. **Close `INF-14`:** د-٢٩ → a Deploy on his explicit OK → accept it only when `/api/health` names the
   commit → the rotation list (د-١ #1, #4, #5 and #9; #2 any time) → an explained inventory of the old
   account's leftovers, deleted item by item on his yes, never `reels-clips`. The Deploy lands on Support@
   whatever `CLOUDFLARE_ACCOUNT_ID` says, because wrangler 4.151.1 reads the config's `account_id` first
   (read in `wrangler-dist/cli.js`, `getActiveAccountId`; not measured by a run). If the 2026-10-22 token
   cannot act on Support@, the run fails at "Deploy the Worker" after about half an hour of gates and
   production does not change. The secret `CLOUDFLARE_ACCOUNT_ID` then chooses nothing (the
   workflow hands it to `wrangler whoami` and to the deploy step, and wrangler prefers the config); it
   must stay non-empty, because the workflow's first check refuses to run without it. The Deploy ships `0cc0213`'s app code; it closes `SEC-48`'s bundle half, and the
   rotations close the rest.
3. **Close `INF-13` and `SEC-49`:** د-٣٠ (the owner) → the agent hardens the server, installs Tailscale,
   n8n, cloudflared and the Tunnel → د-٢٨ (the owner's CNAME) → `/healthz` and the card. Creating the
   Tunnel before the key, so د-٢٨ can run beside د-٣٠, was suggested by the 2026-11-05 sweep and not
   taken: د-٣٠ keeps the Tunnel after the key.
4. **The ISP address:** write the Windows acceptance steps → د-٣١ (support's written answers, then his
   purchase by card with `<the server's address, in Contabo's panel>` allow-listed) → the acceptance test from the Contabo server
   within 24 h and under 400 MB → extend to 30 days with auto-renew, or ask for the replacement or the
   refund inside 24 h.
5. **`content-repost` v1:** draft the spec and its open questions, then a grilling session with the owner
   (which platform first, which AI provider picks the moments and at what cost). Then build it: a thin n8n
   workflow, a clip worker on the engine server, our own AI endpoint, run events to the Runs page → the
   first run on his channel (it closes `PRD-18`) → publishing (platform OAuth back from
   `archive/reels-factory`, one platform first).

**While blocked, needing nothing from the owner:** `W-39` (close a removed member's live sockets),
`W-42` (a lighter health probe) and `W-21` (a periodic Make sync), test-first, shipped with the next
Deploy; `W-43` (measure the rooms' drop rate for a week after that Deploy, with no tail); `W-32`;
`W-34`; and `BUG-23` once the owner picks a fix (`seed.sql` fails on a fresh database; one way is a
deletion, so explain first). `W-4` closed as `CL-102`, and the stale lines that offered the laptop
deploy or put the Contabo check in Settings were fixed in the 2026-11-06 docs commit.
Remind the owner of `PRD-11`'s licence e-mail to n8n and of د-١٨.

### 6 · What is open (`ISSUES.md` on 2026-11-06: 18 open, 20 weak, 102 closed)

**A. Waiting on the owner** (`docs/OWNER_TASKS.md`, in Arabic, holds the step-by-step):
- **Now:** د-٣٠ (the key, for Windows), the Tailscale approval, د-٢٨ (the CNAME), د-٢٩ (the token, Workers
  Paid, then his OK for a Deploy), د-٣١ (support's answers, then the ISP address), د-١ (rotations, after
  the first Deploy).
- **Decisions:** each old-account leftover; the Windows licence; the official YouTube path; whether
  "ultracode" grants subagents; one of four ways out of `INF-15`; the URL shape for Arabic (`PRD-14`);
  the Arabic word for "API" (`PRD-15`, د-١٧).
- **Still open from before:** د-٢٢ (`SEC-47`), د-٢٤ (official engine logos, `W-38`), د-١٨ (the four
  Contabo API values as Worker secrets on Support@, then "Check connection" on `/platform`, `W-31`),
  د-٢٠ (`ANTHROPIC_BATCH_API_KEY`), د-١٦ (Dependabot alerts), د-١-ب (protect `main`), the licence e-mail to
  n8n (`PRD-11`), the legal review (د-١٠, `PRD-10`), د-١٥ (password reset and invitation trials), د-١١
  (Make on his own account, `W-22`), د-١٤ (his platform-administrator id: `PLATFORM_ADMIN_USER_IDS` is now
  one of the five secrets he set, so it may be done; not verified).

**B. Open in `ISSUES.md`:**
- **Security:** `SEC-47` 🟠 (the AWS rule from `0.0.0.0/0`), `SEC-48` 🟠 (the hand bundle carries
  `.env.local`), `SEC-49` 🟠 (RDP and SSH on the Contabo server, the locked account).
- **Product and infrastructure:** `PRD-18` 🔴 (YouTube egress), `PRD-11` 🔴 (reselling and n8n's
  licence), `INF-13` 🔴 (n8n-zero), `INF-14` 🟠 (the account move), `PRD-14` 🟠, `PRD-7` 🟠 (deletion
  leaves no durable record), `PRD-5` 🟠 (our own privacy and use policy), `INF-15` 🟡 (the CI false
  positive), `PRD-10` 🟡, `PRD-15` 🟡, `PRD-6` (the blog, planned), `INF-3` 🟡 (no CAA, re-checked
  2026-11-06), `INF-8` 🟡 (a deploy replaces the previous assets), `INF-7` (SPF `?all`; deferred, but
  the zone has MX and DMARC now, so the deferral is back with the owner), `BUG-23` 🟡 (`seed.sql` fails
  on a fresh database, measured on PGlite 2026-11-06).
- **Weak logic:** `W-9`, `W-18`, `W-21`, `W-22`, `W-26`, `W-27`, `W-28`, `W-30`, `W-31`, `W-32`,
  `W-33`, `W-34`, `W-35`, `W-36`, `W-37`, `W-38`, `W-39`, `W-41`, `W-42`, `W-43`. The ones next to the
  current work: `W-35` (n8n natively on Windows), `W-31` (Contabo adapter never tried live), `W-39`,
  `W-42`, `W-43`.

**C. Not built yet** (shown locked with Soon, ADR-058):
- the button that orders a server through the hosting port (ADR-081; `lib/hosting/port.ts` exists);
- installing a catalogue template (`content-repost` first);
- the egress code and the clip worker of ADR-097;
- capability slots, billing, the Zapier and Albato adapters, the RAG builder.

### 7 · Traps that bite next (ISSUES §3 and §5)

- **Deploy and Cloudflare:**
  - wrangler 4.151.1 takes `account_id` from `wrangler.jsonc` before `CLOUDFLARE_ACCOUNT_ID`.
  - OpenNext bakes `.env*` into the bundle: never deploy from a machine (`SEC-48`).
  - A Tunnel serves DNS records only on its own account, so every Tunnel moves with the zone; wrangler's
    OAuth login creates Tunnels but only reads DNS, so a new hostname needs the owner's CNAME (ADR-095).
  - "Begin log stream" restarts the Durable Objects, and `wrangler tail` likely does too: ask first.
  - The Worker's entry is `app/worker/index.ts`; `/api/internal/*` is answered only inside the Worker,
    and `internalRequest` must set the Host (`BUG-21`); publish after every status write (`publishLive`);
    the Queue `uwumat9-engine-health` must exist before a Deploy (`INF-12`).
  - `wrangler dev --local` replaces the Host header; check host-dependent behaviour with
    `--local-upstream dashboard.uwumat9.com`.
- **Servers and egress:**
  - `ssh -v` before any login step (`ME-75`); vendor panel paths from the vendor's help page, with a
    second way (`ME-74`).
  - ffmpeg cannot use SOCKS: YouTube egress is an HTTP proxy. A googlevideo URL is bound to the address
    that asked for it: one fixed exit per download. `yt-dlp -v` prints the full `--proxy` value: allow-list
    the server's IP instead of a password (ADR-097).
  - `npm install -g n8n` with npm 11 skips `sqlite3`'s install script, and n8n does not start (ISSUES §3).
  - Moving a device between Tailscale accounts changes its IP: read `tailscale ip -4` before configuring.
  - PowerShell 5.1's `-Encoding utf8` writes a BOM (`ME-40`).
  - After a zone move, compare every record of the old zone (`ME-72`); in a move between two accounts,
    read both before reporting a state (`ME-71`); one run is one measurement (`ME-73`).
- **git and the memory files:**
  - Run `graphify update .` after the commit, not before (ISSUES §3).
  - Two sessions share the owner's folder: an unpushed commit is not safe. Before starting, read
    `git reflog` and `git log origin/main..HEAD`; never leave a commit unpushed without saying so.
  - The memory files live at the root: run `git status` before every commit (`ME-15`).
  - `core.hooksPath` is one setting for every worktree; `npm run hooks:verify` says whether the hooks run.
- **UI (when you touch it):**
  - One URL space for site and dashboard paths (`ME-33`).
  - Judge an animation by samples on the page's clock, not one screenshot (`ME-34`); measure a token
    change on every surface that reads it (`ME-35`).
  - A generated still is stamped with its sources' hashes (`ME-36`, `still.test.ts`); run
    `gitleaks git --staged` on what a long render will stamp before it starts (`ME-41`).
  - The owner's npm is 11 and CI's is 10: check a lockfile with `npx -y npm@10.9.4 ci --dry-run
    --ignore-scripts` on a copy before committing it (`CL-86`).
  - The dashboard bar condenses past 18 px and opens only under 6 (`BUG-12` → `CL-82`).
  - Glass (ADR-083, ADR-089): text on glass is `ink-600` or darker, small links `brand-700`; a bar takes
    `.over-words` once the page scrolls under it; never dim a pane with `opacity`, and a reveal animates
    `--reveal`; the UI gate's `contrast` group is the check.

### 8 · What exists only in the cloud sandbox (and how to redo it locally)

- **Google Fonts mock** (`NEXT_FONT_GOOGLE_MOCKED_RESPONSES`). The sandbox could not reach Google
  Fonts. Locally you do not need it; never deploy a build made with it.
- **Blender** was the `bpy` wheel in a virtualenv (bpy 5.2.3 on Python 3.13). Locally: real
  Blender, or `pip install bpy` in the Python version the wheel targets.
- **A contrast replay tool** was a scratch script. It lifted `textRuns`, `contrastOf` and
  `settledRuns` out of `app/scripts/ui-check.mjs`, ran the contrast step on chosen paths four at
  a time, and saved the photograph of every look that failed. It is how the bar-edge flaw and
  `BUG-12` were found; rebuild it the same way if a contrast finding looks wrong.
  **A ~1.0:1 finding is almost always a measurement artefact, not the page.** On 2026-10-25 the
  cause of a family of them was found and fixed (`CL-87`): the gate measured the font's whole line
  box, whose empty top and bottom reach a chip's border or a badge's edge. To check a finding,
  photograph the exact rectangle the gate read, with the words transparent, before explaining it.

### 9 · Decisions since 2026-10-24, one line each

- **ADR-079:** the product is "the automation control plane". No "broker" in any string. One version,
  one language.
- **ADR-080:** two server modes. *Managed*: we host n8n closed. *Self-managed*: the customer installs n8n
  and can revoke us.
- **ADR-081:** a hosting port, with Contabo as the first adapter, month by month, from the company's
  account. Nothing orders a server yet.
- **ADR-082:** the brand line "Control the Eco" and "Eco Controller" (Arabic «تحكّم في منظومتك» ·
  «متحكّم المنظومة»). The descriptions keep "the automation control plane".
- **ADR-083:** clear glass and contrast measured on pixels. Bars are clear over sky and thick over words.
  The success ink is `#08613F`.
- **ADR-084:** the site is pages. Its block-by-block landing was withdrawn by ADR-088, and its live 3D
  hero was replaced by ADR-086.
- **ADR-085:** agent tooling that lowers the bill: a batch skill (`ANTHROPIC_BATCH_API_KEY`, د-٢٠),
  skills first, lean-ctx in Code Mode, per-message effort.
- **ADR-086:** the hero is the owner's automation factory, built in Blender from code: a still plus a
  transparent loop.
- **ADR-087:** operator tools live on `/platform` (platform administrators only), and no customer or
  visitor reads how we are built.
- **ADR-088:** the public site is a stage: objects arrive and leave with the scroll, and nothing snaps.
  Its whole-site scaling was withdrawn by ADR-090.
- **ADR-089:** a reveal never animates opacity; it animates `--reveal`.
- **ADR-090:** the site at its own size, on spacing roles. Its rose was replaced by ADR-093.
- **ADR-091:** live statuses: a Durable Object room per organisation, pages that reconnect and re-read,
  the minute's health check through a Queue, signed run events. Amended for `W-40`: an unchanged answer is
  recorded every quarter hour.
- **ADR-092:** Claude tooling: house rules in Claude Desktop's organization instructions, skills in one
  private plugin marketplace; Claude Desktop on the API (`docs/CLAUDE_DESKTOP.md`).
- **ADR-093:** the accent is the logo's own colours, measured from its pixels.
- **ADR-094:** burned on `main`; it is the archived film work (`docs/ARCHIVE_CHANNELS_FILM.md`).
- **ADR-095:** production lives on Support@'s account, compact: one Worker, one Queue, a Tunnel per engine
  server, five Worker secrets, deploys only through `Deploy`, and the old account cleaned on his yes,
  except `reels-clips`.
- **ADR-096:** YouTube from the home line at run time. Superseded by ADR-097.
- **ADR-097:** YouTube downloads leave through one bought, dedicated static ISP address: IPRoyal Germany,
  Oxylabs as the backup, written support answers first, an IP allow-list, an acceptance test, an HTTP
  proxy, `EGRESS_DOWN`. Amended on 2026-11-06 for the Windows server.

---

**Sources for Part A** (checked 2026-10-24):
- OpenCode: [Providers](https://opencode.ai/docs/providers) · [Rules](https://opencode.ai/docs/rules) ·
  [MCP servers](https://opencode.ai/docs/mcp-servers) · [Intro](https://opencode.ai/docs) ·
  [Models](https://opencode.ai/docs/models)
- Claude Code: [Quickstart](https://code.claude.com/docs/en/quickstart.md)
- Blender MCP: [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender)
