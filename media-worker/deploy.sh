#!/usr/bin/env bash
# Deploy the media-worker + the bgutil PO-token provider on the n8n network.
# The PO-token provider lets yt-dlp bypass YouTube's datacenter-IP bot check
# for free (no login/cookies for public videos).
set -euo pipefail

DIR=/docker/media-worker
NET="${N8N_NETWORK:-n8n_default}"
POT_IMAGE="brainicism/bgutil-ytdlp-pot-provider:latest"

# 1) PO-token provider (HTTP server on :4416).
docker pull "$POT_IMAGE" >/dev/null
docker rm -f bgutil-provider >/dev/null 2>&1 || true
docker run -d --name bgutil-provider --restart unless-stopped --network "$NET" "$POT_IMAGE"

# 2) media-worker.
cd "$DIR"
docker build -t rf-media-worker .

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
  -e POT_BASE_URL="http://bgutil-provider:4416" \
  -v rf_media_data:/data \
  rf-media-worker

sleep 5
echo "WORKER_SECRET=$SECRET"
docker ps --filter name=rf-media-worker --filter name=bgutil-provider --format '{{.Names}} | {{.Status}}'
echo "--- health ---"
curl -s -m 5 http://127.0.0.1:8099/health || echo "health FAILED"
echo
