# media-worker

A small, **secure** HTTP service around `yt-dlp` + `ffmpeg` for the pipeline. n8n
calls it over the internal Docker network; it is never exposed publicly.

## Why not n8n Execute Command?
Community "YouTube → Shorts" workflows shell out to ffmpeg/yt-dlp via n8n's
**Execute Command** node — that's command-injection-prone and gives n8n arbitrary
shell. This service runs every tool via `execFile` with an **argument array (no
shell)**, validates all inputs, and requires a shared-secret header. Safer and
professional.

## Endpoints (all POST except health; header `x-worker-secret: <secret>`)
- `GET  /health` — liveness.
- `POST /download` `{ url }` → downloads (≤1080p mp4) + auto-subtitles; returns
  `{ id, title, channel, duration, width, height, upload_date, path, transcript[] }`.
- `POST /clip` `{ id, start, end, index }` → cuts + crops to 1080×1920 (9:16);
  returns `{ path, duration }`.
- `POST /cleanup` `{ id }` → deletes that video's working files.

## YouTube on a datacenter IP
YouTube blocks server IPs with "Sign in to confirm you're not a bot". We solve it
**for free, no login/cookies** using the **bgutil PO-token provider** — a sidecar
container that generates the Proof-of-Origin token a real browser would (BotGuard).
yt-dlp fetches the token via the `bgutil-ytdlp-pot-provider` plugin (pip) pointed
at `POT_BASE_URL` (e.g. `http://bgutil-provider:4416`). Cookies remain optional for
age/region-restricted or private videos (`/data/cookies.txt`).

## Deploy (on the n8n server)
`deploy.sh` runs the PO-token provider **and** the media-worker on the n8n network:
```bash
bash /docker/media-worker/deploy.sh   # builds + runs bgutil-provider + rf-media-worker
```
n8n reaches the worker at `http://rf-media-worker:8080`; the worker reaches the
token provider at `http://bgutil-provider:4416`.
