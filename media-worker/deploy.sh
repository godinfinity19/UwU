#!/usr/bin/env bash
# Deploy: PO-token provider + persistent Chromium (for a one-time YouTube login,
# then live auto-refreshing cookies) + the media-worker, all on the n8n network.
set -euo pipefail

DIR=/docker/media-worker
NET="${N8N_NETWORK:-n8n_default}"
POT_IMAGE="brainicism/bgutil-ytdlp-pot-provider:latest"
BROWSER_HOST="${BROWSER_HOST:-browser.srv1818288.hstgr.cloud}"

secret_or_new() { # $1 = file
  if [ -f "$1" ]; then cat "$1"; else v="$(openssl rand -hex "${2:-24}")"; printf '%s' "$v" > "$1"; chmod 600 "$1"; printf '%s' "$v"; fi
}

# 1) PO-token provider.
docker pull "$POT_IMAGE" >/dev/null
docker rm -f bgutil-provider >/dev/null 2>&1 || true
docker run -d --name bgutil-provider --restart unless-stopped --network "$NET" "$POT_IMAGE"

# 2) Persistent Chromium behind Traefik (auto-HTTPS via the existing certresolver).
BPASS="$(secret_or_new "$DIR/.browser-pass" 12)"
docker pull lscr.io/linuxserver/chromium:latest >/dev/null
docker rm -f rf-browser >/dev/null 2>&1 || true
docker run -d --name rf-browser --restart unless-stopped --network "$NET" \
  --shm-size=1g \
  -e PUID=1000 -e PGID=1000 -e TZ=Africa/Cairo \
  -e CUSTOM_USER=admin -e PASSWORD="$BPASS" \
  -e CHROME_CLI="https://www.youtube.com/" -e TITLE="Reels Factory" \
  -l traefik.enable=true \
  -l 'traefik.http.routers.rfbrowser.rule=Host(`'"$BROWSER_HOST"'`)' \
  -l traefik.http.routers.rfbrowser.tls=true \
  -l traefik.http.routers.rfbrowser.entrypoints=web,websecure \
  -l traefik.http.routers.rfbrowser.tls.certresolver=mytlschallenge \
  -l traefik.http.services.rfbrowser.loadbalancer.server.port=3000 \
  -v rf_browser_config:/config \
  lscr.io/linuxserver/chromium:latest

# 3) media-worker (mounts the browser profile read-only for live cookies).
cd "$DIR"
docker build -t rf-media-worker .
SECRET="$(secret_or_new "$DIR/.worker-secret" 24)"
# Supabase Storage creds (clip preview) live in a gitignored server-side file:
#   $DIR/.supabase.env  ->  SUPABASE_URL=... / SUPABASE_SERVICE_KEY=... / STORAGE_BUCKET=clips
[ -f "$DIR/.supabase.env" ] && set -a && . "$DIR/.supabase.env" && set +a
docker rm -f rf-media-worker >/dev/null 2>&1 || true
docker run -d --name rf-media-worker --restart unless-stopped \
  --network "$NET" -p 127.0.0.1:8099:8080 \
  -e WORKER_SECRET="$SECRET" -e DATA_DIR=/data \
  -e POT_BASE_URL="http://bgutil-provider:4416" \
  -e BROWSER_PROFILE="/browser/.config/chromium" \
  -e SUPABASE_URL="${SUPABASE_URL:-}" \
  -e SUPABASE_SERVICE_KEY="${SUPABASE_SERVICE_KEY:-}" \
  -e STORAGE_BUCKET="${STORAGE_BUCKET:-clips}" \
  -v rf_media_data:/data \
  -v rf_browser_config:/browser:ro \
  rf-media-worker

sleep 5
echo "WORKER_SECRET=$SECRET"
echo "BROWSER_URL=https://$BROWSER_HOST"
echo "BROWSER_USER=admin"
echo "BROWSER_PASS=$BPASS"
docker ps --filter name=rf-media-worker --filter name=rf-browser --filter name=bgutil-provider --format '{{.Names}} | {{.Status}}'
echo "--- health ---"; curl -s -m 5 http://127.0.0.1:8099/health || echo "health FAILED"; echo
