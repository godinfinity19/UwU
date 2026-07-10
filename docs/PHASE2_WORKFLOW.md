# Phase 2 — n8n Pipeline: Progress & Troubleshooting Log

> Living log for building the YouTube → Reels pipeline. Newest updates at the top
> of each section. Problems, how they were solved, decisions, and what's next.

## Current status (last update: 2026-07-10)
- ✅ **Infrastructure (media-worker) DONE & verified live.** Secure yt-dlp+ffmpeg
  API on the n8n server; `/download` (+ Arabic transcript), `/clip` (9:16),
  `/cleanup` all pass end-to-end.
- ✅ **YouTube datacenter-IP block SOLVED, free & permanent** (see Problem #1).
- ⏳ **Now building:** the n8n workflow (the "brain" that orchestrates everything).
- ⛔ **Blocked on owner input:** YouTube channel URL + Data API v3 key (needed only
  at the "latest video from channel" node — the social-media step).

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
