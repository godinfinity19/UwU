# n8n — automation workflows

> **Phase 2.** This folder will hold exported workflow JSON files and import
> instructions. n8n is added to `docker-compose.yml` in Phase 2.

Planned workflows (see master prompt §8):
- `ingest-video` — download a source URL (yt-dlp) → create `source_videos` + upload to storage.
- `select-moments` — call the AI provider to pick best segments → create `clips` (draft).
- `cut-and-reframe` — ffmpeg cut + 9:16 crop/scale → write `vertical_path`.
- `publish-post` — post to a platform at `scheduled_at` → update `posts` + `metrics`.
- `fetch-metrics` — pull views/engagement for published posts → `metrics`.
- `agent-tool-router` — single entry the AI agent calls; routes by tool name.

The Next.js app calls these via webhooks only (server-side), using
`N8N_WEBHOOK_BASE` + the `N8N_SHARED_SECRET` header. n8n is not publicly exposed
except its webhook paths.
