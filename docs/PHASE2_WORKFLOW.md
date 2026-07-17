# Phase 2 — n8n Pipeline: Progress & Troubleshooting Log

> Living log for building the YouTube → Reels pipeline. Newest updates at the top
> of each section. Problems, how they were solved, decisions, and what's next.

## Current status (last update: 2026-07-10)
- ✅ **Infrastructure (media-worker) DONE & verified live.** Secure yt-dlp+ffmpeg
  API on the n8n server; `/download` (+ Arabic transcript), `/clip` (9:16),
  `/cleanup` all pass end-to-end.
- ✅ **YouTube datacenter-IP block SOLVED, free & permanent** (see Problem #1).
- ✅ **Workflow "YouTube → Reels (draft)" LIVE & verified end-to-end.** 10 nodes,
  produced 3 real Arabic-captioned 9:16 draft clips from a live YouTube download;
  **dedup verified** (re-running the same video creates 0 duplicates).
- ✅ **Secrets vault live** (`org_secrets`, service-role only) — Gemini + YouTube
  Data API + YouTube OAuth client + webhook secret seeded encrypted.
- ✅ **Auto-latest LIVE & verified on the owner's channel** (`@fardousnashaat`):
  resolver "YouTube: latest → clip-job" picks the newest landscape upload
  (uploads playlist + Data API v3, ≥5min filter) → authenticated dispatch → the
  latest 51-min tarot video produced 3 Arabic-captioned 9:16 draft clips.
- ✅ **Pipeline hardened:** landscape guard (rejects vertical) + webhook
  header-auth (`x-rf-secret`; unauth → `403`).
- ⏭ **Next:** cleanup workflow (manual) + dashboard Pipeline UI (list drafts +
  preview + "Start clip job"/"Process latest") + optional Schedule trigger +
  rotate the chat-exposed secrets.

## Target pipeline
```
latest LANDSCAPE video from the channel  (YouTube Data API v3)
  → dedup check (source_videos table): already processed? skip : continue
  → media-worker /download (video + transcript)
  → AI: pick best 3–5 moments (+ virality score) from the transcript
  → media-worker /clip each moment (1080×1920)
  → AI: write a caption per clip (content policy below)
  → save clips as DRAFTS in Supabase (status=draft — nothing is published in test)
  → mark source video processed
  → (manual) cleanup node deletes the working files
```

## Caption content policy (confirmed with owner)
Simple, general, professional Arabic caption from the clip's speech. **Forbidden:**
hate, racism, profanity, insults, degradation. **Only allowed "negative" theme:**
الندب / lament about injustice done with dignity — "I was wronged", "endured and
came back stronger after injustice" (resilience-after-injustice). No names, no attacks.

## Decisions log
- 2026-07-10 — Run ffmpeg/yt-dlp via a **separate secure media-worker API**, NOT
  n8n Execute Command (avoids command-injection + arbitrary shell in n8n). [ADR-014 spirit]
- 2026-07-10 — YouTube auth via a **persistent logged-in Chromium** (live cookies)
  rather than manual cookie export (owner wanted hands-off/forever).
- 2026-07-10 — **AI = Google Gemini** (free, proven). **3 clips per video.**
  **Clip length 95–120s (hard floor 95s, never shorter).** **Triggers: both** —
  manual (paste URL) now + scheduled auto-latest later (needs channel + Data API).

## Node-by-node design (secure rebuild)
1. **Manual webhook** `POST /webhook/clip-job` — body `{url, secret}`; verify secret.
   (Later: **Schedule** trigger → "latest landscape video" via YouTube Data API v3.)
2. **HTTP → media-worker `/download`** (`x-worker-secret`) → id/title/duration/transcript.
3. **Dedup** — check Supabase `source_videos` for this video id; if present → stop;
   else insert (status=processing). (n8n → Supabase via secret key, in n8n vault.)
4. **Gemini — pick 3 moments** from the transcript; each **95–120s**; return JSON
   `[{start,end,reason,score}]`.
5. **Loop ×3 clips:** HTTP → media-worker `/clip` → then **Gemini — caption** per
   clip (content policy) → insert `clips` row (status=**draft**, caption, score, times).
6. **Mark `source_videos` processed** (downloaded=true, status=done).
7. **Cleanup** — a **separate** workflow/node (manual run) → media-worker `/cleanup`.

## Keys needed (go into n8n's encrypted credential vault — never in git)
- **GOOGLE_API_KEY** (Gemini) — from Google AI Studio (free).
- **Supabase secret key** (`sb_secret_...`) — Supabase → Project Settings → API Keys
  (lets n8n write drafts, bypassing RLS as a trusted server).
- (later, social step) **YouTube channel URL + Data API v3 key** — for auto-latest.

## Workflow source & audit (2026-07-10)
- **Source (trusted):** n8n **official** template #11584 "Extract viral clips with
  Gemini AI & FFmpeg". Smart pipeline: yt-dlp → transcript → Gemini picks 3–5 viral
  moments (+score) → ffmpeg cut → subtitle burn → Gmail notify.
- **Audit verdict: smart but NOT safe/professional as-is.** Findings:
  - 🔴 **Command injection** — the YouTube URL is passed unescaped into a shell
    `yt-dlp "{{ url }}"` Execute Command (a URL like `"; rm -rf /` could run).
  - 🔴 **ffmpeg injection** — AI-generated timestamps go straight into shell ffmpeg
    with no numeric validation.
  - 🟠 Everything runs via **Execute Command (arbitrary shell in n8n)**; no input
    validation; no error handling; hardcoded email PII; uploads the full video to
    Gemini (privacy + heavy on 2 vCPU).
  - 🟢 No hardcoded API keys; credentials in the n8n vault; domains legit.
- **Decision:** **reuse the proven *logic*** (AI moment-selection prompt + pipeline
  flow) but implement it **securely via our media-worker API** (inputs validated,
  no shell in n8n) + our features (Supabase drafts, caption policy, dedup,
  latest-video, cleanup, draft-only). Do NOT run the template as-is.

## Problems & solutions
### Problem #2 — Gemini model `gemini-2.5-flash` retired mid-build (HTTP 404)
- **Symptom:** "AI: pick moments" failed — `models/gemini-2.5-flash is no longer available to new users`.
- **Fix:** switched to `gemini-flash-latest` (an alias that tracks the current stable free flash → future-proof against the next retirement).

### Problem #3 — YouTube rate-limited subtitle downloads (HTTP 429), killing the job
- **Symptom:** the whole `/download` failed on `Unable to download video subtitles … 429 Too Many Requests` even though the video downloaded fine. Root cause: `--sub-langs ar.*,en.*` fetched ~13 subtitle tracks → rate-limit.
- **Fix (media-worker):** decoupled — download the **video** first (must succeed), then fetch subtitles as a **best-effort** second call (`.catch`), narrowed to `ar,en` (2 tracks) + `--sleep-requests 1 --retries 5`. A subtitle failure can never break the pipeline now.

### Problem #4 — Gemini returned truncated JSON → 0 moments (silent success)
- **Symptom:** "Parse moments" produced 0 items, the workflow reported *success*, and 0 drafts were written — a silent skip.
- **Fixes:** (a) `responseSchema` (typed ARRAY of {start,end,score,caption}) + `maxOutputTokens:2048` + `thinkingConfig.thinkingBudget:0` → Gemini always returns a complete, well-formed array; (b) Parse node made **resilient** (repairs a truncated array) and **fails loudly** if it can't produce ≥1 valid moment (no more fake success); (c) the prompt now pins start/end within `[0, duration]` so the AI can't hallucinate timestamps past the video.

### Problem #5 — n8n "invalid syntax" building the Gemini request
- **Symptom:** "AI: pick moments" threw `invalid syntax` before sending — a large object literal (with `responseSchema`) inline in an `={{ }}` expression doesn't parse.
- **Fix:** assemble the full Gemini request body in the **"Build prompt" Code node** (reliable JS) and let the HTTP node send just `={{ JSON.stringify($json.geminiBody) }}`.

### Problem #6 — Enhanced-clip pipeline death-spiral (clips uploaded but never saved)
- **Symptom:** after adding the video enhancement, every run errored at the **Clip**
  node with *"connection aborted, perhaps the server is offline"* after ~15 min;
  the 3 clips got cut + uploaded to Storage but **no rows were saved** to the DB,
  and the server `load average` climbed to **17× on 2 vCPU**.
- **Root cause (found by measurement, not guessing):** the n8n HTTP node fires the
  **3 /clip requests CONCURRENTLY**, so 3 `ffmpeg` encodes fought over 2 cores.
  Under that contention each clip blew past the node timeout; when n8n aborted the
  request, the media-worker's `ffmpeg` **kept running** (orphan), and orphans
  accumulated into a thrash spiral. `smartblur` (the "AI-look" skin smooth) made it
  far worse — ~24 min/clip alone.
- **Fixes (all in `media-worker/server.mjs` + `build-workflow.mjs`):**
  1. **Encode mutex** (`withEncodeLock`) — one `ffmpeg` at a time regardless of how
     many /clip requests arrive concurrently. This is the key fix (load → ~2-3).
  2. **Orphan kill** (`killOrphans` at each `/download`) — a new video clears any
     leftover `ffmpeg` from a prior failed job, so encodes never pile up.
  3. **Dropped `smartblur`** (too heavy for 2 vCPU); lighter/faster chain
     (`bicubic` scale + `hqdn3d` + `cas` + grade, preset `veryfast`, CRF 20) ≈
     5 min/clip.
  4. **Retry** on the AI + Download nodes (Gemini returns transient 503s).
  5. **30-min** timeout on the Clip/Download HTTP nodes (margin for 3 serial clips).
- **Verified:** a full video ran clean (`ffmpeg`=1, load ~3) and saved 3
  previewable draft clips. **Constraint learned:** on 2 vCPU the enhancement MUST
  stay light + serialized; heavier looks (smartblur/AI) need a bigger box or GPU.

### Problem #1 — YouTube blocks the datacenter IP ("Sign in to confirm you're not a bot")
- **Tried & failed (free):** all yt-dlp player clients (tv/android/ios/mweb/web_safari/web_embedded); PO-token provider alone; Deno alone.
- **Root cause:** Hostinger IP is hard-flagged → players return `LOGIN_REQUIRED` → an authenticated session (cookies) is mandatory.
- **Solution (free, permanent):** persistent Chromium (owner logs in once) → live cookies via `yt-dlp --cookies-from-browser` **+** bgutil PO-token provider **+** Deno **+** `--remote-components ejs:github` (signature/nsig solving). Verified working end-to-end.
- **Requirement/maintenance:** keep the browser logged in (session is long-lived); if it ever logs out, re-open `https://browser.srv…hstgr.cloud` and sign in again.

## n8n credentials (created via API, live in n8n's encrypted vault) — 2026-07-10
- `RF media-worker` (httpHeaderAuth, `x-worker-secret`) → id **GcSCWEKaNHBNCpew**
- `RF Gemini` (httpQueryAuth, `?key=`) → id **uWjDpgJwwaNaqLXV**
- `RF Supabase` (httpCustomAuth, apikey+Bearer) → id **z4lsCKzUHC8cEwDU**
- n8n API key + webhook shared secret are stored (encrypted) in `n8n_connections`;
  decrypt helper: `scratchpad/db/getn8n.mjs` (uses `TOKEN_ENCRYPTION_KEY`).
- **Next:** build the workflow JSON referencing these credential IDs → install via
  `POST /api/v1/workflows` → test with a manual YouTube URL.

## Live components on the server
| Container | Role | Reachable at |
|---|---|---|
| `rf-media-worker` | download/clip/cleanup API | `http://rf-media-worker:8080` (n8n net) |
| `bgutil-provider` | PO-token generator | `http://bgutil-provider:4416` |
| `rf-browser` | persistent logged-in Chromium | `https://browser.srv1818288.hstgr.cloud` |
