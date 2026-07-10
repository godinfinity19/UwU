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

## Deploy (on the n8n server)
```bash
docker build -t rf-media-worker /docker/media-worker
docker run -d --name rf-media-worker --restart unless-stopped \
  --network <n8n-network> \
  -e WORKER_SECRET=<shared-secret> -e DATA_DIR=/data \
  -v rf_media_data:/data \
  rf-media-worker
```
n8n reaches it at `http://rf-media-worker:8080`.
