# n8n workflow builders

These scripts **build + install** the project's n8n workflows via the n8n public
API (`POST /api/v1/workflows` + activate). They are the version-controlled source
of truth for the workflows that run on the owner's n8n — edit here, re-run to
redeploy. Each is idempotent (deletes the old workflow with the same name first).

## Source of truth: `build-unified.mjs`

`build-unified.mjs` installs **ONE** workflow — **Reels Factory — Unified** — that
owns the whole reels factory across every platform. n8n allows multiple webhook
trigger nodes in a single workflow, so the three former entrypoints live side by
side as independent sub-graphs (one Webhook node each):

| Webhook | Branch | What it does |
|---|---|---|
| `POST /webhook/clip-job` | draft factory | download → dedup + landscape guard → Gemini (3×95–120s) → clip 9:16 → draft clips |
| `POST /webhook/latest` | resolver | newest landscape upload (Data API) → dispatch to `/webhook/clip-job` |
| `POST /webhook/publish` | publish | fetch clip → **Switch on `body.platform`** → **`youtube`** (upload private Short) or **`tiktok`** (Content Posting API inbox draft) → record in `posts` + mark clip published |

The publish branch's **`Route by platform`** Switch (`n8n-nodes-base.switch` v3)
keys on `{{ $json.platform }}` (normalized by the Guard node from
`body.platform`, default `youtube`): output 0 = YouTube upload chain, output 1 =
TikTok chain, fallback output = an unsupported platform (left unconnected so it
dead-ends visibly rather than silently succeeding).

### TikTok token wiring (documented follow-up — owned by the dashboard agent)

The TikTok branch uploads to the user's **inbox as a draft** via the Content
Posting API (`POST /v2/post/publish/inbox/video/init/`, `source: PULL_FROM_URL`).
Inbox/draft upload uses the **`video.upload`** scope only — no `video.publish`, no
audit — the user reviews and posts from the TikTok app, which is exactly what
TikTok's app review expects.

Two per-request values must arrive in the **publish webhook body** (the dashboard
adapter, owned by another agent, must include them alongside the existing
`clipId`):

- **`platformToken`** — the org's decrypted platform access token (here, TikTok).
  It is stored in `org_secrets` (`key = 'tiktok_access_token'`) **AES-256-GCM
  encrypted**, and n8n cannot decrypt it inline. The pragmatic, implemented path is
  for the dashboard adapter to decrypt it server-side and pass it in the webhook
  body as `body.platformToken`. (Alternatives for later: store an n8n credential,
  or expose a short-lived server endpoint that returns a decrypted/refreshed
  token.) The `TikTok guard` node throws loudly if it is missing.
- **`storageUrl`** — a URL TikTok can fetch the media from (public or signed
  Storage URL). `PULL_FROM_URL` requires TikTok to pull the file itself, so an
  internal `storage_path` is not enough. The `TikTok guard` node throws loudly if
  it is missing.

Until the dashboard sends those two fields, the `/webhook/publish` **YouTube**
path is fully functional; the **TikTok** path fails fast at `TikTok guard` with a
clear message.

## Superseded (kept for reference/history, no longer the source of truth)

| Script | Installs | Webhook |
|---|---|---|
| `build-workflow.mjs` | **YouTube → Reels (draft)** — download → dedup + landscape guard → Gemini (3×95–120s) → clip 9:16 → draft clips | `POST /webhook/clip-job` |
| `build-resolver.mjs` | **YouTube: latest → clip-job** — newest landscape upload (Data API) → dispatch to the pipeline | `POST /webhook/latest` |
| `build-publish.mjs` | **YouTube: publish clip** — fetch clip from Storage → upload as private Short → record in `posts` | `POST /webhook/publish` |

> These three build **separate** workflows and predate the consolidation. Running
> any of them alongside `build-unified.mjs` would create a **duplicate webhook
> path** on the same n8n instance — run only `build-unified.mjs` for a live
> deploy. They remain checked in so the original single-purpose graphs stay
> readable; delete once the unified workflow is proven in production.

| Script | Purpose |
|---|---|
| `creds.mjs` | Creates the shared n8n credentials (media-worker / Gemini / Supabase) |
| `getn8n.mjs` | Helper: decrypts the stored n8n API key + webhook secret from `n8n_connections` |

## Run

```bash
# N8N_API_KEY is decrypted from the DB by getn8n.mjs (needs the pooler + TOKEN_ENCRYPTION_KEY).
N8N_API_KEY=$(ENC_KEY=... PGHOST=... PGUSER=... PGPASSWORD=... node getn8n.mjs | grep '^N8N_API_KEY=' | cut -d= -f2-)
N8N_API_KEY="$N8N_API_KEY" node build-unified.mjs   # the single unified workflow (source of truth)
```

All webhooks require the `x-rf-secret` header (n8n **Header Auth** credential
`RF Webhook`); the secret lives encrypted in the `org_secrets` vault
(`pipeline_webhook_secret`).

## Tech debt / next

- The scripts hardcode credential IDs, the demo `org_id`, and the Supabase/n8n
  URLs. For multi-tenant use, lift these into a config/env module (mirrors the
  app's `@/lib/env` pattern) so a new tenant is a config change, not an edit.
