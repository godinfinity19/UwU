#!/bin/bash
# Rebuild + restart ONLY the media-worker (leaves bgutil-provider + rf-browser —
# and its YouTube login — untouched). Run on the server after updating server.mjs.
set -e
DIR=/docker/media-worker
cd "$DIR"
docker build -t rf-media-worker . 2>&1 | tail -1
[ -f "$DIR/.supabase.env" ] && set -a && . "$DIR/.supabase.env" && set +a
SECRET=$(cat "$DIR/.worker-secret")
docker rm -f rf-media-worker >/dev/null 2>&1 || true
docker run -d --name rf-media-worker --restart unless-stopped \
  --network "${N8N_NETWORK:-n8n_default}" -p 127.0.0.1:8099:8080 \
  -e WORKER_SECRET="$SECRET" -e DATA_DIR=/data \
  -e POT_BASE_URL="http://bgutil-provider:4416" \
  -e BROWSER_PROFILE="/browser/.config/chromium" \
  -e SUPABASE_URL="${SUPABASE_URL:-}" \
  -e SUPABASE_SERVICE_KEY="${SUPABASE_SERVICE_KEY:-}" \
  -e STORAGE_BUCKET="${STORAGE_BUCKET:-clips}" \
  -e R2_ACCOUNT_ID="${R2_ACCOUNT_ID:-}" \
  -e R2_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID:-}" \
  -e R2_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY:-}" \
  -e R2_BUCKET="${R2_BUCKET:-}" \
  -e ENC_PRESET="${ENC_PRESET:-medium}" \
  -v rf_media_data:/data -v rf_browser_config:/browser:ro \
  rf-media-worker >/dev/null
sleep 4
docker ps --filter name=rf-media-worker --format '{{.Names}} | {{.Status}}'
curl -s -m 5 http://127.0.0.1:8099/health; echo
