# YouTube as an official source — implementation plan

> **Written 2026-12-20** by the Claude Code session on the owner's Windows machine, for the agent that takes the
> branch next (any account, any machine, Claude Code local or cloud). The owner's decisions are recorded in
> `DECISIONS.md` ADR-173 and the handover rules in ADR-174. The prompt that starts the next agent is
> `docs/handover/2026-12-20-MASTER-PROMPT.ar.md`. Access the owner must give is
> `docs/handover/2026-12-20-owner-access-setup.ar.md`.
>
> **A `file:line` here is a claim, not a measurement (ME-10):** re-read it against the tree before you rely on it.
> Every external fact below names the page and the date it was read. Re-read the page before you code against it.

---

## 0. The one-paragraph version

Google's YouTube API Services compliance review sent an email on **Thu 2026-12-17 11:17** to support@, asking
within **seven business days** (about **Mon 2026-12-28**) for two things:
- an English screencast of what happens after a user pastes a YouTube link into "One video, by its link" or
  "Source: YouTube";
- a technical answer: how the video is retrieved, and what checks ownership beyond the checkbox «This video is
  mine, or I have the right to reuse it».

Today the only built YouTube source fetches the video with **yt-dlp** through a bought ISP proxy (ADR-097).
Developer Policies III.E forbid downloading "without YouTube's prior written approval", and III.I forbid any
technology other than the API Services. The owner decided to make **the YouTube source official, inside the one
existing n8n workflow, next to the current path, deleting nothing**:
- **The 29 Data Portability countries** get full automation: the export starts when YouTube's push notification
  arrives.
- **Everyone else** brings the file: upload, a connected cloud folder, or Google Takeout.
- **In both cases** the channel connection and a technical ownership match are mandatory, and the rights
  checkbox goes.

yt-dlp and ffmpeg stay for other platforms, behind a guard that makes YouTube unreachable for yt-dlp.

---

## 1. Deadline and order of work

| When | What | Gate |
|---|---|---|
| **Sun 12-20 → Tue 12-23** | Phase 1, slices YT-0 … YT-10 | Tests green, contract test on a throwaway n8n, installed on customer zero **and on the reviewer's stack** |
| **Wed 12-24** | Deploy at the owner's word (Deploy workflow only), record the screencast, finish the reply | The owner says "deploy" for that run (memory rule: no GitHub Action without his word) |
| **Wed 12-24 / Thu 12-25** | The owner sends the reply from support@ | Every sentence of the reply is visible in the screencast |
| **If Phase 1 is not live by Wed 12-24** | The owner sends the short status in §8.4 asking for a few more days | Honest, present tense, no promise beyond the plan |
| After sending | Phase 2 (YT-11 … YT-14) | — |
| After the review closes + scope verification (Google: "up to 10 days" for sensitive scopes) | Phase 3 (YT-15 … YT-17) | New scopes added to the **same** project only after the review closes |
| After the quota decision | Phase 4: the written-approval letter (§8.5) | Separate message, after everything above is live |

---

## 2. The owner's decisions (binding; ADR-173)

1. **The 29 countries get full automation** through the Data Portability API, started by YouTube's push
   notifications (PubSubHubbub/WebSub).
   - The 29 countries are the EU-27, Switzerland and the UK. Norway, Iceland and Liechtenstein are not included.
2. **Everyone else** adds the file. The link is never the source:
   - a resumable upload;
   - a connected cloud folder: OneDrive and Dropbox now, Google Drive by its file picker after the review;
   - Google Takeout, optional:
     - a notice shown **once** to someone outside the 29 suggests it;
     - once the videos sit in a connected folder, full automation runs on that folder;
     - a **reminder every two weeks** asks for a fresh Takeout. The owner's reasoning: the first pull is the whole
       library, say 50 videos and about 500 clips, which takes over a month to publish. A fortnight later the next
       Takeout brings a fresh batch.
   - His message of 2026-12-20 repeats "every week". The decision of 2026-12-18 that followed my proposal is
     **every two weeks**. Ask him once if unsure.
3. **In both cases:**
   - the YouTube channel connection is mandatory;
   - the identity and video match is mandatory and always on;
   - **the ownership checkbox is removed from the YouTube source.** Other platforms keep it until they have a
     technical check of their own (my call, recorded in ADR-173).
4. **Nothing is deleted.** Only the YouTube source becomes official.
   - yt-dlp, ffmpeg and `addons/media/uwu_media/clips/youtube.py` stay. The other platforms (Facebook, Instagram,
     TikTok, still "soon") will use yt-dlp.
   - Everything is added inside the existing workflow and modified in place, never as a second workflow
     (ADR-115, ADR-163, memory "one n8n workflow per template").
   - The reviewers see the YouTube part. If they ask about other tools, the answer is the truth.
5. **Afterwards, ask YouTube for written approval to download.** The letter is professional (§8.5): no "we will
   never forget it", but the benefit to YouTube, the technical proof and the limits we accept.

**Corrections I made to his plan, which he accepted (2026-12-18):**
- **iCloud is out.** Takeout delivers by email link, Drive, Dropbox, OneDrive or Box, and to no iCloud.
- **Google Drive cannot be watched automatically now.** `drive.readonly` is a **restricted** scope with an annual
  CASA security assessment. So Drive is a manual pick through the Picker (`drive.file`), after the review closes.
- **Takeout delivers split zip or tgz archives.** We unpack them on the customer's server and keep only the
  videos.
- **The country is decided by Google's own eligibility, not by IP.** The IP picks the wording of the notice and
  nothing else. Never suggest a VPN.

---

## 3. Non-negotiables

- **No spaghetti.** Layering and ports per `CLAUDE.md` §2.
  - Every external API sits behind a port: YouTube Data, Data Portability, WebSub, Microsoft Graph, Dropbox and
    Workers AI.
  - No SDK outside its adapter, functions ≤ ~40 lines, files ≤ ~400 lines.
- **Matt Pocock's skills before every step.** They are in this repository under `.claude/skills/` (ADR-174). Use
  `grilling` or `grill-with-docs` before a non-trivial change, `tdd` for every behaviour, `diagnosing-bugs` for
  every failure, `codebase-design` and `improve-codebase-architecture` for module shape, `domain-modeling` for
  terms, and `code-review` before a PR.
- **n8n skills for every workflow change.** Use `czlonkowski/n8n-skills` and, when connected, the `n8n-mcp`
  server for node docs and validation.
  - **The repository file `app/src/lib/templates/content-repost/n8n-workflow.json` is the source of truth.**
    Never edit the live workflow by hand or through MCP. Change the file, prove it on a throwaway n8n (ADR-164),
    then install it with `addons/media/install/install.sh`.
- **TDD on a public seam:** red, then green, then refactor, one behaviour at a time.
- **Tenant isolation:** every query filtered by `org_id`. Server actions check `can()`.
- **Idempotency:** a notification that arrives twice, a stretch sent twice, or an export ready twice makes one
  run.
- **Backpressure:** one heavy run at a time per server, with library pulls queued.
- **Observability:** failures reach Sentry through `reportTrouble` (ADR-169).
- **Rollback:** every slice can be turned off by a source flag without touching the other path.
- **Truth to Google:**
  - only what is live, in the present tense, never "never";
  - nothing about intent, the IP or the past. If asked about the past, one true sentence;
  - **never write "we do not use yt-dlp"**. The true sentence is "YouTube content is not downloaded; the owner
    provides the file".
- **Never feed anyone's cookies to yt-dlp. Never work around Google's block on the hawser122 account.**
- **One Google project:** `uwu-technologies` (764680109079). The Developer Policies require exactly one API
  Project per API Client.
  - **Do not touch the OAuth consent screen until the review closes.** Changing scopes, name, logo or links
    triggers re-verification.
- **Nothing to production without the owner's word for that run.** That covers the Deploy workflow, a write to
  the production Supabase, a server install that changes customer zero, a purchase and a deletion.

---

## 4. Facts this plan rests on (read on the date shown)

| Fact | Source, date read |
|---|---|
| Downloading YouTube audiovisual content is forbidden "without YouTube's prior written approval". The approval is requested through the same form the audit uses (`support.google.com/youtube/contact/yt_api_form`, which offers only "compliance audit for more quota" or "keep current quota") | Developer Policies §III.E and the form, 2026-12-18 (policies last updated 2026-11-06) |
| Exactly one API Project per API Client; no masking of identity | Developer Policies, 2026-12-18 |
| `videos.list` part `fileDetails` is **owner-only**, readable with `youtube.readonly`, and carries `fileName`, `fileSize` (bytes), `durationMs` and `creationTime` | YouTube Data API videos resource, 2026-12-18 (page of 2026-12-03) |
| Studio's own download gives **720p or 360p** only, at most **5 times a day** per video | YouTube Help 56100, 2026-12-18 |
| `captions.download` needs `youtube.force-ssl` or `youtubepartner` | captions.download reference, 2026-12-18 |
| Analytics retention comes as **100 points** (`audienceWatchRatio` × `elapsedVideoTimeRatio`) | YouTube Analytics metrics and dimensions, 2026-12-18 |
| Data Portability: 29 countries; consent once, 30 or 180 days; **one initiate per 24 h** (a second returns `FAILED_PRECONDITION`); YouTube resources take no time filter, so `youtube.public_videos` returns the whole public catalogue in original format; the state call returns signed Cloud Storage URLs; the CSV holds Video ID, duration and Channel ID; preparation takes hours to days | Data Portability docs, 2026-12-18 |
| The restricted list of Data Portability names `youtube.private_videos` and `youtube.channel`, **not** `youtube.public_videos`. So `public_videos` goes through sensitive verification ("up to 10 days"), with no CASA | Google Cloud help 13464325, 2026-12-18 |
| `drive.readonly` and `drive.metadata*` are restricted (annual CASA, help 13465431). `drive.file` sees only files opened or picked through the Picker | Drive scopes page (2026-09-03) and Google Cloud help, 2026-12-18 |
| Takeout: delivers by email, Drive, Dropbox, OneDrive or Box, with **no iCloud**; makes zip or tgz split archives; takes minutes to days; scheduled exports run every 2 months for a year | Google Account Help 3024190, 2026-12-18 |
| Push notifications: the hub at `pubsubhubbub.appspot.com` and the topic `https://www.youtube.com/xml/feeds/videos.xml?channel_id=ID`. Each Atom entry carries `yt:videoId` and `yt:channelId`, and arrives on upload and on title or description changes. The page says nothing of quota, so do not claim zero | YouTube push notifications guide, 2026-12-18 (page of 2026-12-03) |
| Workers AI `@cf/openai/whisper-large-v3-turbo`: **$0.0005 per audio minute**; the free 10,000 neurons a day are about 214 minutes | Cloudflare Workers AI pricing, 2026-12-18 |
| Workers: $0.30 per million requests and $0.02 per million CPU ms past the $5 plan | Cloudflare Workers pricing, 2026-12-18 |
| No request body past **95 MiB** from a Worker (ADR-171). Larger goes in stretches | ADR-171 |
| Production runs `6c4e7e3` (both hosts' `/api/health`). Customer zero's media service is **0.13.0** and the reviewer's stack is **0.9.0** | Probes 2026-12-18 |
| Run **1385** (2026-12-18 19:05 CET) failed at `fetch-info` with `youtube-asked-sign-in` (INF-39 again) | The server's run folder, 2026-12-18 |

---

## 5. Target design

### 5.1 One picture

```
                       ┌────────────── control plane (Worker + Supabase) ───────────────┐
 creator ── connects ─▶│ YouTube OAuth (youtube.readonly, youtube.upload)                 │
 channel               │ OwnershipGuard: videos.list(fileDetails) → OwnerRecord           │
                       │ Doors: UploadDoor · CloudFolderDoor · TakeoutDoor · PortabilityDoor
                       │ WebSub callback ─▶ NewUploadEvents (idempotent) ─▶ Scheduler     │
                       │ Transcription gateway (Workers AI) · Model seat (Gemini, ADR-150)│
                       └──────────────┬───────────────────────────────────▲──────────────┘
                                      │ run request: source + OwnerRecord │ facts, progress
                       ┌──────────────▼────── engine: ONE n8n workflow ─────┴──────────────┐
                       │ Run requested → Recipe → Open the run → Which kind of run? →      │
                       │ Open the ledger → **Where does the video come from?** (Switch)    │
                       │   ├─ youtube-official → Receive the owner's file → Check the owner's│
                       │   │    file → Hear the words → Choose the moments → Cut the sections│
                       │   └─ link (other platforms) → Read the video → … (today's stages) │
                       │ both → Read the words → hooks → presenter → render → checks → keep │
                       └──────────────┬─────────────────────────────────────────────────────┘
                                      │ doors (webhooks), one stage at a time (ADR-163)
                       ┌──────────────▼──── media service on the customer's server ─────────┐
                       │ new: intake · verify · unpack-takeout · hear · pick-from-words ·   │
                       │      cut-local          kept: everything else, yt-dlp guarded     │
                       └────────────────────────────────────────────────────────────────────┘
```

### 5.2 Who owns what

| Concern | Lives in | Why there |
|---|---|---|
| OAuth tokens: YouTube, Data Portability, Microsoft, Dropbox | Control plane vault (`org_secrets`, AES-256-GCM) | Keys never go to the engine (ADR-098) |
| Ownership check (`fileDetails`, channel match) | Control plane, before a run starts | It needs the creator's OAuth token |
| The public WebSub callback, the 24 h export budget, the cloud webhooks | Control plane (Worker routes + Queue + Supabase) | They need a public HTTPS endpoint and durable state |
| **Every stage of the work** (receive, verify, transcribe, choose, cut, words, hooks, render, check, keep) | **Nodes of the one n8n workflow** | The owner's order and ADR-115/163: the workflow conducts the product |
| Heavy bytes (unpacking, ffprobe, ffmpeg, audio split) | Media service on the customer's server | It sits beside the file, and the engine holds no key |
| Downloads the engine performs | Short-lived URLs only: Graph `@microsoft.graph.downloadUrl`, Dropbox temporary link, Data Portability signed URLs, our own signed intake | The engine never holds a customer's cloud or Google token |

### 5.3 The ownership guard (both groups, always on)

- **Input:** a link or a video id typed by a person, and the connected channel.
- **Call:** `videos.list(part=snippet,contentDetails,status,fileDetails, id=…)` with the creator's token.
- **Verdict** (a pure function, fully unit-tested):
  - **no connected channel:** refused, «connect your channel first»;
  - **the video is not found, or its `snippet.channelId` differs from the connected channel:** refused, «this
    video is not on your connected channel»;
  - **`fileDetails` is absent:** refused, because owner-only data not returned means not the owner;
  - **the video is a live broadcast now or upcoming:** refused;
  - **otherwise an `OwnerRecord`:** `{ videoId, channelId, fileName, fileSizeBytes|null, durationMs, publishedAt,
    privacyStatus }`. It is stored with the run request and with `source_files` (§5.8).
- **The match when a file arrives** (media service `verify`, a pure core):
  - **an exact `fileSize`:** `match=original`;
  - **otherwise `|durationMs − probe| ≤ 1000 ms`:** `match=duration`. This covers a Studio copy or a re-export.
  - **otherwise:** refused, `file-does-not-match`, with both numbers in the log and not on a screen.
- **The checkbox `runsetup.source.rights` disappears from the YouTube source.** The link field becomes "which
  video", and the file comes from a door.

### 5.4 The doors

| Door | Phase | Trigger | How bytes move | Automation |
|---|---|---|---|---|
| **Upload** (resumable) | 1 | A person adds a file to a run | Browser → Worker `/api/intake/…` in stretches ≤ 32 MiB (under ADR-171's 95 MiB) → engine door `uwu/content-repost/intake` → media service `intake` appends at the declared offset; `HEAD` gives the offset to resume | Manual by design |
| **WebSub** (all connected channels) | 2 | YouTube's hub POSTs an Atom entry to `/api/youtube/websub` | — (an event only) | Turns "a new video exists" into a pending `OwnerRecord` for every group |
| **OneDrive folder** | 2 | Microsoft Graph change notification or delta on the chosen folder | Pre-authenticated `downloadUrl` → media service `intake --from-url` | Full: a new file matched by name or size to a pending video starts a run |
| **Dropbox folder** | 2 | Dropbox webhook → `list_folder/continue` | `get_temporary_link` → `intake --from-url` | Full, same rule. **Verify where Takeout writes in Dropbox.** If outside our app folder we need full-Dropbox access and Dropbox's production approval |
| **Takeout** | 2 | The person exports to OneDrive or Dropbox (or uploads the archive) | Media service `unpack-takeout`: zip read by Range (central directory, then each video entry), tgz streamed; non-video entries discarded at once | Full once the archive lands in a connected folder. A **library pull** queues one run per matched video (backpressure) |
| **Data Portability** (29 countries) | 3 | WebSub event → budget scheduler → `portabilityArchive.initiate(["youtube.public_videos"])` → poll state | Signed Cloud Storage URLs → `intake --from-url`; the CSV Video ID picks the new video | Full |
| **Google Drive Picker** | 3 | The person picks files once | `drive.file` + file id → short-lived download by the control plane | Manual pick |

**WebSub details:**
- Subscribe per connected channel with `hub.secret`. Verify `X-Hub-Signature` (HMAC-SHA1 per the spec) on
  every POST. Answer `hub.challenge` on GET.
- Renew leases from the existing minute cron before `lease_seconds` ends.
- Dedupe on `(channelId, videoId)`. Title or description updates for a known video change nothing.
- Then check `status` and `publishAt` through `videos.list`: a private or scheduled video waits until it is
  public, because `public_videos` exports public videos only.

**The Data Portability budget:**
- One initiate per 24 h per authorization, and never several grants to dodge it.
- Initiate after an adaptive window learned from the channel's own rhythm: 30 min by default, up to 2 h for
  channels that publish in bursts. One export then covers a burst.
- A second video inside the 24 h waits for the next allowed slot, unless a cloud door already brought it.
- The customer sees the expected time.

### 5.5 The workflow (`app/src/lib/templates/content-repost/n8n-workflow.json`, 99 nodes today)

- **Today's stages, in order:**
  1. `Read the video` (yt-dlp facts)
  2. `Choose the moments` (heatmap)
  3. `Fetch the sections` (yt-dlp)
  4. `Read the words` (captions)
  5. `Find the presenter`
  6. `Render the clips`
  7. `Check the clips`
  8. `Keep the clips`

  Hooks and thumbnails are side lanes (ADR-166, ADR-167).
- **Add, after `Open the ledger`,** a Switch **`Where does the video come from?`**:
  - `youtube-official` → the new lane;
  - `link` → today's stage 1, unchanged.
- **The new lane** follows the existing pattern: an HTTP request to the media service, then a Wait resumed by the
  service, then an If gate, then a Stop on failure (ADR-163). Its nodes:
  1. `Receive the owner's file` (intake, or `--from-url`), `File received`, `Go on after the file?`, `Stopped at
     the file`;
  2. `Check the owner's file` (verify against the `OwnerRecord`), `File checked`, `Go on after the check?`,
     `Stopped at the check`;
  3. `Hear the words` (whole-file transcript through the gateway), `Words heard`, …;
  4. `Choose the moments` from words, chapters and description, through the model seat (ADR-150), with a
     deterministic fallback;
  5. `Cut the sections` locally (ffmpeg stream copy with ±10 s margins);
  6. then join `Read the words`, with words taken from the transcript, not from captions.
- **Sticky notes** explain the lane in plain English, as the existing ones do.
- **Node names are the owner's interface in n8n:** short English verbs, as today.
- **Prove the change** on a throwaway n8n with the contract test (ADR-164, W-179). Then install it on customer
  zero, the reviewer's stack (ADR-162) and dev with `install.sh`, after a SQLite backup of n8n
  (`customer-zero-server-access` notes).

### 5.6 The media service (`addons/media/`, Python, 0.13.0 → 0.14.0)

The seam is `uwu_media/kinds/clips.py`. Graph: its `STAGES` tuple and its imports of `youtube.py`, `pick.py`,
`render.py` and the rest. Add a source abstraction:
- **`clips/source.py` — the port:** `Facts`, `words_for(section)`, `cut(section)`. It has two adapters:
  - **`LinkSource`** wraps the existing `youtube.py` and yt-dlp flows **unchanged**, for other platforms;
  - **`OwnerFileSource`** reads the received file with ffprobe, cuts locally and takes words from the transcript.
- **New stages:**
  - `receive`: intake, or a URL with an allowlisted host and a size ceiling;
  - `verify`: a pure core, plus ffprobe;
  - `hear`: split audio into ≤ 10-min mono chunks, call the gateway, stitch word timings;
  - `unpack-takeout`;
  - `pick-from-words`;
  - `cut-local`.
  Progress expectations go into the same progress contract (`lib/progress/`).
- **The guard** (§5.7) lives here too.
- **Tests:** pure unit tests for verify, the stitching and the zip central-directory reader, plus a contract test
  through the stand-in (`tests/contract/stand_in.py`).
  - The dev stack's `uwu-dev-model` container runs that stand-in, and on 2026-12-18 it was unhealthy. Check its
    health probe first (INF-41).

### 5.7 The yt-dlp guard (three locks + one test)

1. **Host check before any yt-dlp call.** Refuse `youtube.com`, `*.youtube.com`, `youtu.be`,
   `youtube-nocookie.com` and `*.googlevideo.com`, with `refused:youtube-official-only`.
2. **yt-dlp's own extractor exclusion.** Use `--use-extractors default,-youtube…`, and confirm the exact syntax on
   the pinned yt-dlp `2026.10.26` with `--list-extractors` before relying on it.
3. **Network.** Map the YouTube entry hosts to `0.0.0.0` with `extra_hosts` in every media stack's compose file
   (customer zero, review, dev), and add a deny rule for them in the egress meter relay.
4. **Test:** hand a YouTube link to the link path and assert the refusal. Inside the container, prove that
   `yt-dlp https://www.youtube.com/watch?v=…` fails.

**`youtube.py` stays in the tree, unrouted.** It returns only under written approval from YouTube that names this
method. Nothing in the YouTube lane may import `LinkSource`.

### 5.8 Data (one migration, server-write-only by default, SEC rules in `CLAUDE.md`)

- **`youtube_videos_seen`** `(org_id, channel_id, video_id, first_seen_at, published_at, status, owner_record jsonb)`:
  the idempotency anchor for WebSub, and the pending list the doors match against.
- **`source_files`** `(org_id, run_id, door, video_id, bytes, sha256?, match, received_at)`: what came in and how
  it matched.
- **`portability_exports`** `(org_id, authorization_id, initiated_at, state, job_id, expires_at)`: the 24 h budget.
- **`websub_subscriptions`** `(org_id, channel_id, lease_until, secret_ref)`.
- **`cloud_folders`** `(org_id, provider, folder_id, cursor, secret_ref)`.
- **`takeout_reminders`** `(org_id, enabled, next_at, notice_shown_at)`.

Run every migration on PGlite first (`npx vitest run src/test/sql`). A client role writes nothing. **Applying it to
production needs the owner's word.**

### 5.9 Screens (English primary, Arabic complete, keys in `lib/messages.ts`)

- **Run setup for YouTube:**
  - the channel is required;
  - the link field means "which video";
  - a door picker offers Upload (Phase 1), plus Cloud folder and Takeout (Phase 2);
  - **the rights checkbox is gone for YouTube.**
- **Remove the download wording** from the YouTube source: `clips.why.download-failed`, `download-slow`,
  `youtube-not-answering` and `no-egress` stay only where a non-YouTube source can still show them. Otherwise
  replace them with file-door wording.
- **Notices:**
  - the country notice, once;
  - the Takeout guide, with the exact clicks: only YouTube → videos, delivered to OneDrive or Dropbox, and the
    largest archive size;
  - the reminder every two weeks, which can be switched off;
  - a coverage line per channel, saying which door covers it.
- **Follow the design contract** in `CLAUDE.md` (Liquid Glass) and the UI gate (`npm run ui:check`) on every UI
  change.

### 5.10 Cost (the early-stage budget rule: measure, then state)

| Item | 0 customers | 50 | 100 | 1,000 |
|---|---|---|---|---|
| Transcription (Workers AI, 20 h of video per customer per month, $0.0005 a minute) | $0 | ~$30 | ~$60 | ~$600 |
| WebSub, Graph, Dropbox, Data Portability calls | $0 | ~$0 | ~$0 | ~$0 |
| Worker CPU for the new routes | inside the $5 plan | inside | inside | a few $ |

A one-time archive of 300 videos of 30 minutes costs about $4.50. Measure real minutes in Phase 1 and correct this
table.

---

## 6. Slices (tickets): each is red → green → refactor, its own commit, its own register rows

| # | Slice | Done when | Phase |
|---|---|---|---|
| **YT-0** | Baseline: read the memory loop, `graphify update .`, all suites green on a fresh worktree from `origin/main` | The numbers are recorded in the slice's report | 1 |
| **YT-1** | The yt-dlp guard (§5.7) | The guard test is red without each lock and green with all three. `youtube.py` is unrouted for the YouTube source | 1 |
| **YT-2** | `OwnershipGuard` in the control plane (§5.3): a port, an adapter and a pure verdict | Unit tests for every verdict, plus a fake-Supabase boundary test that the `OwnerRecord` carries `org_id` | 1 |
| **YT-3** | Screens: channel required, link = which video, checkbox gone for YouTube, download wording replaced, keys in both languages | The copy-rules, messages and UI-gate tests are green; axe is clean at four widths in both languages | 1 |
| **YT-4** | The upload door: resumable stretches through the Worker to the engine door and the media service | Resume after a cut; idempotent per (run, offset); a ≥ 2 GB file passes on the dev stack; memory stays bounded in n8n and in the Worker (measure) | 1 |
| **YT-5** | `verify` (§5.3) in the media service, plus the workflow nodes | Tests for an exact size, a duration within tolerance and a mismatch | 1 |
| **YT-6** | The transcription gateway (Worker AI binding, run-token auth) plus `hear` | Word timings stitched across chunks; cost logged per run; an Arabic and an English sample | 1 |
| **YT-7** | `pick-from-words`: the model seat with a chapter and energy fallback | The same run picks ≥ the asked number of moments without a heatmap | 1 |
| **YT-8** | `cut-local`, and words per section from the transcript | Sections are identical in length to the plan ±1 frame; the existing render stages pass | 1 |
| **YT-9** | Workflow assembly (§5.5): the Switch, the new lane, notes | The contract test on a throwaway n8n is green; installed on customer zero, review and dev after backups; one real run from upload to clips | 1 |
| **YT-10** | The Google package (§8): reviewer stack updated to the current media service (INF-40), reviewer test kit, site and privacy wording on the same URLs, screencast script, reply draft | Every sentence of the reply has a timestamp in the screencast | 1 |
| **YT-11** | WebSub: subscribe, callback, verify, renew, dedupe | Replayed and forged notifications are refused or deduped; renewal proven with a short lease | 2 |
| **YT-12** | The OneDrive and Dropbox doors | A file dropped in the folder starts exactly one run; a non-matching file starts none | 2 |
| **YT-13** | Takeout: archive reading, the library-pull queue, the country notice, the two-week reminder | A real Takeout of a test channel produces one run per video, one at a time | 2 |
| **YT-14** | Dashboard speed (§9) | Measured before and after on the owner's session | 2 |
| **YT-15** | The Data Portability door with its 24 h budget scheduler (after the review closes and the scope is verified) | Consent, initiate, poll, signed URLs, CSV Video ID → run, on an EU test account | 3 |
| **YT-16** | The Google Drive Picker (`drive.file`) | Pick → run | 3 |
| **YT-17** | Proposals waiting for the owner's word: official retention curve, `captions.download`, two waves of clips | Built only at his word | 3 |

**Each slice ends with:**
- `ISSUES.md`, `CHANGELOG.md` and `ROADMAP.md` (`CLAUDE.md` §0);
- an ADR when a shape is chosen;
- a `SESSION-LOG.md` block;
- `node scripts/memory-check.mjs --strict`;
- `graphify update .`;
- a full diff review before the PR (`code-review` skill).

---

## 7. Decisions the next agent settles with evidence (not the owner's)

| # | Question | Default | How to settle |
|---|---|---|---|
| D1 | Do upload stretches go through an n8n webhook, or through a tunnel route to the media service? | n8n webhook, ≤ 32 MiB a stretch | Measure n8n memory with a 2 GB upload on the dev stack. Choose the tunnel route only with an ADR, because it opens a new door |
| D2 | Transcription: Workers AI Whisper, or Gemini audio through the model seat? | Workers AI Whisper turbo | Compare cost per hour and word timing quality on two samples (Arabic and English) |
| D3 | Takeout zip: Range read, or full download? | Range read (central directory, then entries) | Prove Range support on Graph and Dropbox temporary links |
| D4 | Where Takeout lands in Dropbox | — | One real export of a test account |

**Decisions only the owner takes** (ask once, in Egyptian Arabic, with a recommendation):
- IPRoyal: cancel it, or keep it for other platforms;
- Caddy's public door on 80/443 beside the tunnel (INF-42);
- cleaning the server's disk (explain each item first);
- the Rust triggers proposal;
- the lighter-glass design change;
- YT-17.

---

## 8. The Google package

### 8.1 Rules

- Send only after Phase 1 is live on production **and** on the reviewer's stack.
- Present tense. Every sentence is visible in the screencast.
- Data Portability is not described as live while it is not.
- If they ask about the past, one true sentence.
- No "others do it" argument.

### 8.2 The screencast (English, 5 to 7 minutes)

1. Sign in, connect the channel, with the consent screen visible.
2. «One video, by its link»: paste a link of the connected channel's video. The ownership check passes (show the
   verdict).
3. Add the file by upload. The match is shown (`original`, the byte count equal).
4. The run's stages, with the new lane visible in the dashboard's progress.
5. The clips, and publishing one back to YouTube with `videos.insert`. Show it in Studio.
6. Paste a link of a video from another channel: refused.
7. A Studio copy of a video: matched by duration.

### 8.3 The reply

- Numbered **1, 2a, 2b**, with screencast timestamps.
- It opens with a sentence that says "One video, by its link" now needs a connected channel and a file provided
  by the channel's owner.
- It names the endpoints that run at each stage: `videos.list` (snippet, contentDetails, status, fileDetails),
  `videos.insert`, and the rest of the API surface already declared on 2026-12-13.
- It says no third-party tool retrieves YouTube content: the file comes from its owner.

### 8.4 If Phase 1 is late (the owner sends; the agent drafts)

The status says that the change is in progress, the date it will be live, and that the full answer follows that
day. No technical detail that is not live yet.

### 8.5 The written-approval letter (Phase 4, separate message)

- **What it asks for:** owner-verified retrieval for creators' own uploads. Ownership is proven by `fileDetails`
  and the channel match.
- **The limits we accept:**
  - the file is kept 72 h;
  - no offline playback;
  - no redistribution;
  - the output goes back to YouTube as Shorts through `videos.insert`.
- **Two more points:** the audit-ready log the letter offers, and the benefit to YouTube.
- **Tone:** professional; no emotional promises.

---

## 9. Dashboard speed (added 2026-12-18 at the owner's word)

**Evidence:**
- **The clip route** `app/api/clips/[run]/[name]/route.ts` repeats the same work for every Range request:
  - a session check, 3 to 4 reads and `paced()`, which allows 30 a minute per person;
  - a call to the engine's n8n webhook;
  - a read of the whole small copy, because n8n gives no length;
  - then `no-store`.
- **The site page** shows 34 blurred panes over an animated sky, with 38 animations running, and ships 1.48 MB of
  raw JS (488 KB gzip).
- **Cold starts** take about 1 s; a warm request takes 50 to 130 ms.

**The work:**
1. **A fast path for clip files** (W-202; done on `claude/new-vision-rust` on 2026-12-22, `CL-248`, without the edge
   cache: the site and the privacy policy say we keep no copy):
   - a browser cache keyed by the versioned URL (`?v=` already changes when a file changes);
   - an edge cache behind the permission check, keyed by organization, run and name;
   - no whole-file re-read on every Range request;
   - gallery files kept out of `paced()`, or given their own budget.
2. **Measurement with the owner signed in** to the app's browser pane while the window is visible. A hidden pane
   holds requestAnimationFrame at 1 fps.
3. **Lighter glass while working:** the sky stops on the dashboard or while a video plays. This is a design change
   under ADR-060, so show it to the owner before it lands (W-203).
4. **No Rust rewrite.** Optional measured triggers per the owner's later word.

---

## 10. Server findings to handle (from 2026-12-18 probes)

- **INF-40:** the reviewer's media stack runs **0.9.0** while customer zero runs **0.13.0**. Update it before the
  recording (YT-10).
- **INF-41:** the dev stack's `uwu-dev-model` reports unhealthy. Its health probe gets "connection refused". It
  runs the contract stand-in (`tests/contract/stand_in.py`).
- **INF-42:** `n8n-caddy-1` publishes 80/443 publicly beside the tunnel. It is the owner's Firefox path to n8n,
  so it is his call.
- **The disk:** 41 of 193 GB are used. The candidates to clean are `/opt/uwu/proto` (6.7 GB), `/opt/uwu/llm`
  (4.6 GB), the build cache (4.4 GB), the orphan volume `uwu-rc-home` (1.9 GB) and the exited container
  `uwu-rc-cleaner`. Nothing is deleted without explaining each item and his yes.

---

## 11. The V5 package (`REMASTER-PLAN/inputs/2026-12-20-implementation-v5/`)

**What it is:** a ChatGPT-made target architecture for the whole company, written from GitHub at `6c4e7e3`. It
covers:
- OVH for the company and Contabo per customer;
- TypeScript for the UI and the backend, a Rust Ops service and a Rust Agent;
- Vault Function and AI Builder;
- PostgreSQL and Redis;
- the Root hand-over.

**It is input to classify, not orders to execute:**
- after Phase 1 ships, audit it per the owner's own prompt (in the master prompt);
- classify each item as exists, needs improvement, new, conflicting or needs verification;
- merge only compatible rules into the memory files;
- **ask before changing anything that conflicts** with ADR-080, ADR-095, ADR-166, ADR-167 or newer;
- do not build a parallel system for something that exists and works.

**Its "TypeScript stays for the product; Rust only for separate small binaries"** agrees with the measurement of
2026-12-18:
- Python's own stages take about 0 s of a 950 s run;
- render alone is 65%, and it is ffmpeg in C.

---

## 12. Out of scope until the owner says otherwise

- Cookies, VPNs, rotating proxies or PO-token plugins for YouTube.
- Automating Studio's download button.
- Multiple Data Portability grants to dodge the 24 h limit.
- Any change to the OAuth consent screen during the review.
- A second Google project.
- Manual deploys.
- Writes to production Supabase.
- Purchases.
- Deleting anything on the server.
- Cancelling IPRoyal.
