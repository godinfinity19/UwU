# `content-repost` — build spec

> The build document for the first template the control plane installs: one long video in, vertical clips out.
> The product plan and the owner's answers are `REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`; the decisions are
> ADR-098 (the shape) and ADR-099 (the models). This file says what is built, how the parts talk, and what
> comes next, in order. It changes with the code.

## 1. Where it stands (2026-12-14)

| Part | State |
|---|---|
| A run's progress: the contract, the stored column, the picture, the bar on the Runs page | **built** |
| The media service: runs one at a time, reports, wakes the engine, ends a run a restart cut short | **built** |
| The server check, the service's first kind of run | **built**, run on customer zero |
| **The one n8n workflow, Long to Shorts** (ADR-115, ADR-163): its three doors, a clips run conducted a stage at a time (a call, a wait and a decision each), its own failures; 45 working nodes, none that runs code | **built in code** on 2026-12-14 with media 0.10.0, which works a `stepped` run a stage at a time; not installed yet. Customer zero's n8n and the reviewer's still run the two thin workflows it replaces, "Content repost" (7 nodes) and "Content repost: runs and clips" (8 nodes), which media 0.10.0 still serves (ISSUES `PRD-30`) |
| **A clips run**, the second kind (ADR-105): one YouTube video in (since ADR-173 from its owner's file, not its link), up to three vertical captioned clips out | **built** without a language model, run on customer zero on 2026-11-13: run 7 made two clips of three in 7.5 minutes (one section refused by YouTube's bot check, `W-56`); after one page request a run, run 14 made all three (63, 60 and 59 s, about 77 MB each) in 10.6 minutes; on service 0.2.1, run 16 made all three (65, 62 and 63 s, 51 to 56 MB) in 15.0 minutes, its sections fetched with YouTube's certificate checked, and was read back after a restart of the service. **Since 0.2.2 (2026-11-15)** a section keeps the video's clock, so captions sit on the speech (ADR-109; measured within 0.07 to 0.11 s at the median). **Since 0.3.0 (2026-11-15, on customer zero)** a run takes `quality` (`max`, 2160 lines, the default; `fast`, 1440), cleans each section's voice, masters the sound ahead of the render, and writes a small copy of every clip: the same three clips of a 4K video in 527 s where 0.2.1 took 839 s, and in 386 s at `fast` (ADR-111, ADR-112) |
| The doors that tell where a run is and hand out one of its clips | **built**; the second and third doors of the one workflow since ADR-163, and of the old second workflow until it is installed; a 90 MB clip came back through that one whole in 3 s |
| The dashboard: "Set up", the field and "Process video", "Customise", the last screen, the run's bar, its clips to watch and download | **built**, on the workflow's own page since 2026-11-16 (`/workflows/long-to-shorts`; ADR-114 built it with a setup window in five steps, and **ADR-211** (2026-12-24, not merged or deployed) replaced that window with one field, one button and a truthful last screen, described below; the run's place in the queue, History with a window per video; `/workflows/clips`, its address since 2026-11-15, redirects there; Processing follows a run while it works); the Workflows card shows a connection when its engine holds the run workflow, or when the template was set up on it and its engine has not said otherwise; it offers "Set up again" where a door refuses the key, and says to turn the workflow on where its start door is missing. `0019` is on production since 2026-11-13, and the card was deployed the same day after the merge of pull request 2, both at the owner's word; the form's choice of picture followed on 2026-11-15 |
| Installing from the dashboard | "Set up" writes the run key into the engine's credential; the workflow and the service are still installed by `install.sh`, which unpublishes the old second workflow and keeps it until the owner's word; the template stays `soon` in the catalogue |
| The voice cleaner | **built** (ADR-111): a second container of the service's image with no network, sharing one folder with it; on customer zero since 0.3.0. Its answer is bounded before it is read since 0.3.1, which is in code and not yet installed (ISSUES `INF-20`) |
| Watching a clip in the page | **built**, on production since 2026-11-15 (`665d45a`; ISSUES `BUG-28`): the dashboard plays the clip's small copy in a dialog and answers it in parts. Not yet watched there by the owner, nor on a real iPhone. The clip itself is what is downloaded and published |
| Listening (our recogniser), `dynamic`, Gemini's words and English | not in the first try (ADR-105): YouTube's words stand in for listening |

### One video on the page (ADR-173, ADR-211)

- **The field** (`long-to-shorts/source-field.tsx`). Its start chooses the way: from the computer (built); the cloud (OneDrive, Dropbox, Google Drive) and a Google Takeout archive are locked "Soon", and so is "your YouTube channel", listed only inside the 29 countries. A file dropped or chosen is looked for on the connected channel at once (`findOwnVideo`), a page of 50 published videos a request.
- **The match** (`lib/youtube/match.ts`):

| The file and a video of the channel | Result |
|---|---|
| the exact size in bytes | that video, at once (two of one size: refused) |
| a length within 1 s, and the video's title is the file's name (without the extension and a copy's number): a YouTube Studio download | that video, once the list ends (two: refused) |
| a length within 1 s, without the title | never taken: "length alone is not enough" |
| neither | refused |

- **Customise** (`customise-window.tsx`): one window, processing above publishing, each change kept as it is made, one "Done". **Process video** waits until the field holds a video; the server checks ownership and the match again (`startFromVideo`) before the engine is asked.
- **The last screen** (`last-screen.tsx`, `started.tsx`) says one true thing at a time: sending, stopped (with its reason and "Go on"), the file still needed, asking, unreachable, or going. The upload is held by the dashboard shell (`components/uploads/`, its rules in `lib/uploads/`): it goes on between pages and stops if the tab closes or the workspace changes.
- **The sample.** `workflow_installs.config.sample` (`videoId`, `accountId`, `fileName`, `fileSizeBytes`, `durationMs`) names a video whose file the operator put at `ready/<video id>/file` on the service's volume (0.16.0); the field offers it with no upload (`OWNER_TASKS` د-٦٤).

## 2. The parts

```
dashboard ──(1) run key──▶ engine (n8n): Run requested ─▶ Open the run ─▶ Answer ─▶ Which kind of run?
                                                │ (2) shared key            a clips run: ask a stage ─▶ wait ─▶ go on? ─▶ ask the next …
                                                ▼                                   │ (6)       ▲ (4)
                                         media service: plan ─▶ gate ─▶ stage ─▶ gate ─▶ stage ─▶ … ─▶ end
                                                │ (3) signed run event, with progress
                                                ▼
                                         control plane: validate ─▶ keep the newest ─▶ tell open pages ─▶ bar
```

- **The engine's workflow** (`app/src/lib/templates/content-repost/n8n-workflow.json`, "Long to Shorts", ADR-163) holds the template's three doors and conducts a run. A clips run is opened `stepped`: each of its eight stages is a call that asks the service for it, a wait the service wakes when the stage ends (its suffix is the stage's name, its limit its own), and a decision that goes on only when the stage says `done`; anything else, or a wait that ran out, goes to "How did the run end?", which fails the execution with the service's own word unless the run succeeded. A burn of hook lines and the server check are worked in one piece and woken once. If anything in a run fails, the workflow's Error Trigger asks the service to let the run go. It runs no code, and every key is a stored credential.
- **Its second and third doors** answer the control plane's two questions about a run from the service, behind the same run key: where the run is (`POST /webhook/uwu/content-repost/run`) and one of its clips (`POST /webhook/uwu/content-repost/clip`). A question never fails the execution: a service that does not answer is told as 503, so only a run's failure is kept in n8n and wakes the error path. Nothing a door answered is kept.
- **The media service** (`addons/media/`) is a container on the engine's Docker network, reached as `http://uwu-media:8080`, with no published port. One run at a time; a second waits its turn.
- **The control plane** keeps a run's newest report in `workflow_runs.progress` and draws it (`app/src/lib/progress/`).

## 3. The calls

| # | From → to | Carries | Proof |
|---|---|---|---|
| 1 | dashboard → engine `POST /webhook/uwu/content-repost` | `{ kind, input }`; `input.start` is the start's key (ADR-202) | a token signed with the run key that expires in a minute; the engine checks it with a stored credential |
| 2 | engine → service `POST /v1/runs` | `{ kind, run: { id, workflowId, workflowName, resumeUrl }, input, stepped }`, `stepped` true for a clips run | the shared key, a header credential in the engine |
| 3 | service → control plane `POST /api/hooks/runs/<connection>` | the run event of `docs/api.md`, with `progress` | HMAC over `<timestamp>.<body>` with the connection's webhook secret |
| 4 | service → engine `POST /webhook-waiting/<run>/<stage>` | after each stage of a stepped run but the last, `{ runId, step, outcome: 'done', ended: false, findings }`; at the run's end `{ runId, outcome, error, result }`, with `step` and `ended: true` when stepped, at the wait of the stage it ended at (a single run's wait has no stage in its path) | a token signed with the shared key that expires in a minute |
| 5 | dashboard → engine `POST /webhook/uwu/content-repost/run` or `/clip` → service `GET /v1/runs/<id>` or `/v1/files/<id>/<name>` | `{ runId }`, the run's id or since media 0.18.0 the key it was started under, or `{ runId, name }`; the run's view, or the clip itself | the run-key token, as call 1; the engine reads the service with the stored media key |
| 6 | engine → service `POST /v1/runs/<id>/steps/<stage>` | `{ resumeUrl }`, once per stage, in the plan's order | the shared key, as call 2 |
| 7 | engine → service `POST /v1/runs/<id>/abandon` | `{}`, from the workflow's Error Trigger | the shared key, as call 2 |

- **The run key is derived, not stored** (ADR-105): HMAC-SHA256 of the connection's own webhook secret with a fixed label, written into the engine's credential by the dashboard's "Set up" through n8n's API.

- **No key is sent to the engine.** It keeps the headers of calls 1 and 4 in clear in its database for as long as it keeps the run (measured: `W-46`), so they carry a token; the key in call 2 is the engine's own stored credential and that call's headers are not kept.
- The run's id is the engine's own execution id, so a pushed event and a pulled sync land on the same row.
- **One run for each start's key** (ADR-202, media 0.18.0): a start whose answer was lost is never sent again blind. Call 5 is asked with its key, and a second start under a key is refused (409, `already-started`) by call 2, whichever execution carries it.
- Calls 2 and 6 are safe to repeat: the same run id starts nothing twice, and a stage asked for again is answered as known (200) and started once. A stage asked for before it is due is refused (`out-of-order`), so the order is the service's to keep, not the workflow's to remember.
- Call 4 uses the path of the address the engine gave, and its query when that query is plain (n8n 2.x signs a resume address with `?signature=`, ISSUES §3), with a stage's name added to the path for a stage's own wait (n8n's wait suffix; the signature is the run's, not the path's), on the engine's own address from the service's settings; the host the engine gave is never used.
- A stepped run waits at a gate before each stage for call 6, ten minutes at most (`GATE_SECONDS`), and keeps its turn meanwhile, so runs are still worked one at a time. Since 0.16.0 the pick of an owner file's run and every store wait two gates, twenty minutes (`LONG_GATES`, ISSUES `BUG-89`). A run whose workflow stopped asking, or that call 7 let go, fails at its gate as `<stage>: abandoned` and wakes nobody. The one longer gate is `receive`, while the run's owner is still sending its file: two hours in all and half an hour without a new byte, then `receive: file-late`, which wakes the workflow's wait for the file (ADR-173, `addons/media/README.md`).
- No call carries a customer's media, a transcript, a title or a path. An error is `<stage>: <plain-word>`.

## 4. Progress

**What a report is.** The whole state of the run's stages, every time, with `seq` rising:

```json
{ "seq": 9, "stages": [
  { "id": "tools",  "expected": 2,  "state": "done",    "elapsed": 1.2 },
  { "id": "encode", "expected": 36, "state": "running", "fraction": 0.46, "elapsed": 17.1 },
  { "id": "save",   "expected": 1,  "state": "pending" } ] }
```

- `expected` is seconds on this server: the work to do divided by what the server check measured.
- `fraction` is absent for a stage that cannot measure itself; it is then drawn by its time and held at 90%.
- `n` / `of` say which item a stage is on (clip 2 of 3).
- States: `pending`, `running`, `done`, `failed`, `skipped`. One stage runs at a time. At most 40 stages.
- A stage's name comes from `addons/media/stages.json`; the page names every stage in that file (a test on each side).

**What the control plane keeps.** The newest report by `seq`, its own time of receipt, and `floor`, the highest share any report has shown.

**The picture** (`drawProgress(progress, now)`), the one function every surface uses:

| Rule | Value |
|---|---|
| Share done | stages weighed by `expected`; never below `floor`; never whole before the run ends |
| Movement between reports | at the pace the running stage has kept (`elapsed / (fraction × expected)`), for at most 12 s |
| A stage's end | never drawn by the clock: held at 99% until the producer says done |
| Quiet | no report for 30 s while a stage runs: the bar stops and says so; no time left is shown |
| Time left | the running stage's remainder at its own pace, plus the stages ahead as planned |
| Clock | the control plane's, as the page heard it (`runningNow()`); never the visitor's |

**Cadence.** The service reports at every change of stage and at least every 5 s while a stage runs. The page redraws once a second and a spring carries the bar between drawings.

## 5. A real run's stages

A name is real only once it is in `stages.json` with a module behind it. Since 2026-11-13 the `clips` kind has eight:
`fetch-info`, `pick` (from the replay curve, no model), `fetch`, `words` (YouTube's own words placed by the
section's own clock, which its file keeps from the video: ADR-109; no model), `frame` (`follow`), `render`,
`inspect`, `store` (the clips stay on the server).
`listen` and `clean` are not in the first try (ADR-105).

| Stage | Does | Needs |
|---|---|---|
| `fetch-info` | the video's data, captions and replay curve | the egress gateway |
| `pick` | the strongest moments, complete and distinct | captions and the replay curve; Gemini when configured |
| `fetch` (per clip) | the chosen sections at the best quality | the egress gateway |
| `listen` (per clip) | the words with their times, compared with the platform's captions | the recogniser on the server |
| `words` | corrected captions and their translation | Gemini |
| `frame` (per clip) | faces, the speaker, and the camera path: `follow` or `dynamic` | the frame models |
| `clean` (per clip) | the voice cleaned before the cut | the cleaner, sandboxed |
| `render` (per clip) | the edited clip, the raw one and a preview | ffmpeg |
| `inspect` (per clip) | loudness, black or frozen frames, joins | ffmpeg |
| `store` | the files in the library | storage |

## 6. What a customer sets

Per install, in `workflow_installs.config`, edited in the template's settings in the dashboard:

- **Frame:** `follow` (the default) or `dynamic`. Both are built; the customer chooses.
- **Clips:** how many, and their length range.
- **Voice clean-up:** on by default in speech modes; stronger, lighter or off.
- **Review:** a new customer's first five clips are reviewed before anything is published.
- **Source:** a YouTube channel, an uploaded file, or a Drive link.

## 7. Security

- The service runs as its own user on a read-only root with every capability dropped; its secrets are files, never variables; it publishes no port.
- A request without the shared key gets 401 and nothing else, whatever its address; the one exception is `GET /healthz`, which answers `{ ok: true }` and nothing more (the version is in the service's own log). A request Python's HTTP server cannot read or route at all (an unknown method, a broken request line) is answered by that server, 501 or 400, before any key is checked. A body is refused past 64 KB before it is read; a silent connection is dropped after ten seconds.
- ffmpeg is always run from a list of arguments, never a shell line, and its own messages stay in the run's folder.
- A clips run reaches YouTube only through the address bought for the server, written with `http://` in lowercase (ffmpeg ignores any other spelling and would use the server's own address, so the service refuses it at start). The customer's link never reaches yt-dlp: its id does. Section downloads check YouTube's certificate against the bundle the image carries.
- The control plane streams a clip to the browser no faster than the browser reads it (ADR-106), and never holds one whole.
- The control plane refuses a report it does not recognise, drops any member the contract does not name, and stores the organisation the connection names, never one the body names.
- The workflow types no secret into a node: every key is a stored credential. No key travels to the engine, so what it keeps of a run (its request headers, for a waiting, a failed and a just-finished run) holds only a token that has expired. What stays weak is ISSUES `W-46`.

## 8. When things go wrong

| What happens | What the customer sees |
|---|---|
| A stage fails | the run is failed, with "Stopped at stage 3 of 5" and the stage's name |
| The service restarts mid-run | at start it ends the run as failed (`interrupted`), reports it and wakes the workflow |
| The control plane is slow or down | the run is unaffected; only the newest event is retried; the bar goes quiet, then catches up |
| The service never wakes the workflow | the stage's wait runs out (six hours for the first, which covers a run waiting its turn; from fifteen minutes to three hours for the others) and the engine's run fails |
| The workflow fails anywhere in a run, or is stopped | its Error Trigger lets the run go; a workflow that stops asking without failing leaves the run at its gate, which fails it after ten minutes, so the next run is never held for long |
| The owner's file does not arrive in time | the run fails with "The video's file did not arrive in time"; the runs in line waited for it until then (ISSUES `W-211`) |
| The file brought matches no video of the channel | the field says which of the three refusals (no match, the same length only, more than one), before anything is sent |
| The sample is no longer on the server (410 `no-sample`) | "The sample video is not on the server any more. Choose a file instead." and no run |
| The upload stops | the last screen says why and offers to go on, or to choose the file again |
| Two reports arrive out of order | the newer stays; the bar never moves back |
| A clip fails a step of a clips run | it is dropped and named with a plain word; the other clips go on; the run fails only when none is left |
| The service restarts after a run has ended | the run's clips are still listed and handed out: its result is kept on disk beside them |
| The engine stops taking the dashboard's key (an install run with `--new-keys`, a credential changed by hand) | the card says so and offers "Set up again" to a role that can manage engines |
| The run workflow is in the engine but turned off (its start door answers 404) | the card says to turn "Long to Shorts" on under "In your engines"; setting up again would not help |
| The engine no longer holds the run workflow | the card is not shown for that connection, and nothing is written to or started on that engine |
| The engine cannot be asked when the page opens | asked once more after six seconds; a connection the template was set up on keeps its card meanwhile, one never set up is not offered |
| A run id comes back (the engine reinstalled or restored) | the earlier run's folder is cleared before the new run starts: none of its clips, log or result is read or handed out as the new run's |

## 9. Tickets, in order

Each is one slice through every layer, test first. `[x]` is done.

- [x] **T1 · Progress.** Contract, column (`0019`), ingest, picture, bar, preview. *Done when:* the UI gate passes on every state in both languages.
- [x] **T2 · Service and workflow.** The media service, the server check, the thin workflow on customer zero. *Done when:* a run started in n8n ends there as succeeded and every report is on disk.
- [ ] **T3 · First live bar.** The control plane reaches customer zero's engine; the connection exists; the service signs to it; `0019` applied; a Deploy. *Needs the owner:* `docs/OWNER_TASKS.md` د-٢٨, د-٢٩, د-٣٢. *Done when:* a check started on customer zero moves the bar on `dashboard.uwumat9.com`. *2026-11-12:* the control plane reaches the engine again and the connection holds the owner's new key (ISSUES `CL-107`); left: the service signs to it, `0019` on production (د-٣٧), a Deploy.
- [ ] **T4 · Install from the dashboard.** `installWorkflow` through the engine port, a `workflow_installs` row, the builder registered, the add-on installed on a managed server, "Check this server" on the Servers page. *Done when:* the catalogue shows the template as built for a managed server and a click installs it.
- [ ] **T5 · The egress gateway and `fetch-info`.** A closed network only the service can use, the bought address behind it, and the first real stage. *Done when:* `PRD-18` closes: a run fetches through the address and nothing else can. *2026-11-13:* `fetch-info` is built and fetches only through the address (`UWU_EGRESS_PROXY`); the closed network is not.
- [ ] **T6 · `pick` and the settings.** Moments without a model; the settings of §6 stored and edited. *Done when:* changing a setting changes the next run's plan. *2026-11-13:* `pick` is built; the settings are not.
- [ ] **T7 · A clip.** `fetch`, `listen`, `frame` (`follow`), `clean`, `render`, `inspect`, each its own slice. *Done when:* three real videos give clips that pass inspection, and the bar's time left is within a fifth of the truth. *2026-11-13:* built for the first try without `listen` and `clean` (ADR-105).
- [ ] **T8 · The library.** Storage, the clip's page, download, and the review of the first five. *2026-11-13:* the clips stay on the customer's server and the dashboard shows and hands them out through the engine; how long they stay and the review are not built.
- [ ] **T9 · Gemini behind the model port.** Choosing, captions, translation, titles; a paid key (an owner task); the batch interface for what can wait.
- [ ] **T10 · `dynamic`.** The second frame, chosen in the settings.
- [ ] **T11 · Other sources.** An upload and a Drive link.
- [ ] **T12 · Publishing.** Per platform, against each one's rules: TikTok, Facebook beyond 90 seconds as a Page video, YouTube, and Redz once researched. *2026-11-13 (ADR-108, the owner's order):* Facebook Page Reels and Instagram Reels are built on `claude/meta-publishing` — accounts and publications (`0020`), Meta's sign-in, the Publishing page, "Publish" under each clip, the clip streamed from the engine into Meta's upload — and not yet live (`W-70`, `OWNER_TASKS` د-٤٠). Left: the words each platform gets written by Gemini (`T9`), publishing without a page open, a clip longer than 90 s as a Page video, TikTok, YouTube.
- [ ] **T13 · Housekeeping.** Run folders on the engine's server age out; the ingest's read-then-write becomes one statement (ISSUES `W-47`).

**The pages and the one workflow (ADR-114, ADR-115; the owner's order of 2026-11-16).** People read the template as "Long to Shorts"; its id stays `content-repost`.

- [x] **T14 · The Workflows list** (ADR-114 #1; built 2026-11-16). The board's frame 01: figures, a filter, a search, one row a workflow, a locked row for what is not built. *Done when:* the UI gate passes on the list in every state, in both languages, and as a viewer.
- [x] **T15 · The workflow's page** (ADR-114 #2 to #4; built 2026-11-16). `/workflows/long-to-shorts`: the band, four tabs, the two cards, the strip; `/workflows/clips` redirects with its `run`. *Done when:* every control on it does something real or says "Soon", and the gate passes.
- [x] **T16 · The setup window** (ADR-114 #5 to #9; built 2026-11-16: the picture and the count are live, the other four choices are listed locked until `T21`). Five steps; a registry for sources, one for processing choices, and the platforms' own; the rights confirmation; `startClips` takes the choices. *Done when:* a run started from the window carries its picture and its count, and a choice the engine does not take cannot be made. *2026-12-24 (ADR-211):* the five-step window was replaced by the field, Customise and the last screen, and `startClips` by `startFromVideo`.
- [x] **T17 · The run's request** (ADR-114 #10; built 2026-11-16, with `0022` for the check `0019` left open). Migration `0021`; the video's public title and picture read on the server; the destinations kept and ticked at publish. *Done when:* the library names a video by its title, and the SQL harness passes on `0021` under both defaults.
- [x] **T18 · The start and the queue** (ADR-114 #11; built 2026-11-16). *Done when:* a started run shows its place and its stage in the window within one read.
- [x] **T19 · The tour** (ADR-114 #12, ISSUES `PRD-28`; built 2026-11-16; that a person has seen it is kept in the browser, `W-82`). One component, its steps data beside the workflow. *Done when:* it opens once for a browser, plays again on request, and passes the gate's dialog check from the keyboard.
- [ ] **T20 · A YouTube channel as the source** (ISSUES `PRD-31`). Google's sign-in, read only, and the channel's videos to choose from. Drawn in its place and locked until then. *Needs the owner:* the Google app's id and secret.
- [ ] **T21 · One deep workflow** (ADR-115, ISSUES `PRD-30`). The doors merged into one workflow; the stages walked in the engine; Gemini in nodes; a door a stage in the media service; the processing choices honoured (shape, captions, length); every clip's caption timing measured against its own sound (ISSUES `BUG-29`). *Needs the owner:* the server's door (ISSUES `INF-20`) and a Gemini key. *2026-12-14 (ADR-163):* the doors merged, the stages walked in the engine and a door a stage in the service are built in code (media 0.10.0); left: installing it on customer zero (a copy of n8n's database first, and the owner's word), the model's nodes through our gateway (ADR-150), and the processing choices.
- [ ] **T22 · The advanced space.** The owner's picture for the look; the board's screens 10 to 12, 19, 20 and 22 for the structure. The real workflow's stages on a full-bleed canvas, each stage's real settings, Run and Validate; adding a node stays locked.

## 10. Where the tests stand

| Seam | Test |
|---|---|
| The picture of a run | `app/src/lib/progress/model.test.ts`, every guard broken once |
| What a producer may send, what the database hands back | `schema.test.ts`, `src/test/sql/tenancy.test.ts` (0019) |
| A run event with progress, at its boundary | `app/src/lib/live/run-ingest.test.ts` |
| The words under the bar, in both languages | `app/src/lib/progress/words.test.ts` |
| The bar itself | the UI gate, on `/design-preview/progress` and `/design-preview/runs` |
| The workflow document | `app/src/lib/templates/content-repost/n8n-workflow.test.ts` |
| The service | `addons/media/tests/` (`npm run media:test`) |
| The two sides agree | the signature vector and `stages.json`, asserted on both sides |
| The Workflows list: its rows, figures and filter | `app/src/app/(dashboard)/workflows/workflow-list.test.ts` |
| The choices' draft and the queue | `app/src/app/(dashboard)/workflows/long-to-shorts/setup-model.test.ts` |
| The field: its states, the search and the sentences | `long-to-shorts/source-field-model.test.ts`, `source-field.test.tsx` |
| Which video a file is | `app/src/lib/youtube/match.test.ts`, `app/src/lib/automation/find-video.test.ts`, `workflows/find-actions.test.ts` |
| The sample, on the page and on the server | `workflows/sample-actions.test.ts`, `addons/media/tests/test_intake.py` |
| The last screen and the upload | `long-to-shorts/started.test.tsx`, `lib/uploads/upload-model.test.ts` |
| Sources, processing choices and platforms: built or soon | each registry's own test, held to the tree |
| Starting with choices, and the request kept with its run | `clips-actions.test.ts` (the fake Supabase), `src/test/sql` (0021) |
| A video's picture, handed on by the control plane | `app/src/lib/templates/content-repost/video-picture.test.ts` |
| Where a tour's note sits | `app/src/lib/tour.test.ts` |
| The pages, the window and the tour | the UI gate, on `/design-preview/workflows` and `/design-preview/clips`, and its `DIALOGS` |
