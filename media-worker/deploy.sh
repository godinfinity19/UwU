#!/usr/bin/env bash
# Build + run the media-worker on the n8n server, joined to the n8n network.
# Generates a WORKER_SECRET (shared with n8n), prints it, and health-checks.
set -euo pipefail

DIR=/docker/media-worker
NET="${N8N_NETWORK:-n8n_default}"

cd "$DIR"
docker build -t rf-media-worker .

# Reuse an existing secret if present, else generate one.
if [ -f "$DIR/.worker-secret" ]; then
  SECRET="$(cat "$DIR/.worker-secret")"
else
  SECRET="$(openssl rand -hex 24)"
  printf '%s' "$SECRET" > "$DIR/.worker-secret"
  chmod 600 "$DIR/.worker-secret"
fi

docker rm -f rf-media-worker >/dev/null 2>&1 || true
docker run -d --name rf-media-worker --restart unless-stopped \
  --network "$NET" -p 127.0.0.1:8099:8080 \
  -e WORKER_SECRET="$SECRET" -e DATA_DIR=/data \
  -v rf_media_data:/data \
  rf-media-worker

sleep 3
echo "WORKER_SECRET=$SECRET"
docker ps --filter name=rf-media-worker --format '{{.Names}} | {{.Status}}'
echo "--- health ---"
curl -s -m 5 http://127.0.0.1:8099/health || echo "health FAILED"
echo
echo "--- tools ---"
docker exec rf-media-worker sh -c 'yt-dlp --version; ffmpeg -version | head -1' || true
