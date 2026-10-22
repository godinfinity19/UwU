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
#
# This container is a full logged-in browser holding the owner's YouTube session.
# Anyone who reaches it and gets past the password IS that YouTube account. Two
# independent doors guard it, on purpose:
#
#   (a) Traefik over HTTPS at $BROWSER_HOST, protected by CUSTOM_USER/PASSWORD.
#       The password is 96 bits of `openssl rand` — not guessable — and the
#       websecure entrypoint means it is never sent in the clear.
#   (b) A loopback publish on 127.0.0.1:$BROWSER_LOCAL_PORT, added below, which
#       is reachable ONLY through an SSH tunnel (recipe printed at the end).
#
# (b) does NOT replace (a): removing the Traefik route would lock the owner out
# of the one action only a human can perform — the YouTube GUI login — and a
# hardening step that breaks the recipe it is meant to protect gets reverted in
# a hurry, usually by disabling something else. Defence in depth means a second
# door, not a demolished first one.
BPASS="$(secret_or_new "$DIR/.browser-pass" 12)"
BROWSER_LOCAL_PORT="${BROWSER_LOCAL_PORT:-3001}"
docker pull lscr.io/linuxserver/chromium:latest >/dev/null
docker rm -f rf-browser >/dev/null 2>&1 || true
docker run -d --name rf-browser --restart unless-stopped --network "$NET" \
  --shm-size=1g \
  -p "127.0.0.1:$BROWSER_LOCAL_PORT:3000" \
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
# TIKTOK_DIRECT_POST=1 switches the TikTok uploader from Inbox drafts
# (video.upload) to Direct Post with the creator's post_info (video.publish —
# granted by TikTok only after App Review). Off by default; export it before
# running this script on a server whose app has passed review (PRD-1).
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
  -e TIKTOK_DIRECT_POST="${TIKTOK_DIRECT_POST:-0}" \
  -v rf_media_data:/data \
  -v rf_browser_config:/browser:ro \
  rf-media-worker

sleep 5

# Neither secret is printed. This script's output goes to a deploy log, a CI
# transcript and a scrollback buffer, and a secret echoed once is a secret that
# now lives in all three — the file on disk is chmod 600, the log is not.
# `BROWSER_PASS=…` used to be the last line here; that is why item 12 in the
# rotation register exists (docs/OWNER_TASKS.md §د-١).
echo "WORKER_SECRET   -> $DIR/.worker-secret   (cat it when you need it)"
echo "BROWSER_PASS    -> $DIR/.browser-pass    (cat it when you need it)"
echo "BROWSER_USER    = admin"
echo
echo "Two ways in to the browser. Prefer the tunnel; use the URL when you must."
echo
echo "  1. SSH tunnel (nothing is exposed to the internet):"
echo "       ssh -N -L ${BROWSER_LOCAL_PORT}:127.0.0.1:${BROWSER_LOCAL_PORT} root@\$(hostname -f)"
echo "     then open  http://127.0.0.1:${BROWSER_LOCAL_PORT}  in your own browser."
echo
echo "  2. Public HTTPS (for the one-time YouTube sign-in from any machine):"
echo "       https://$BROWSER_HOST"
echo
docker ps --filter name=rf-media-worker --filter name=rf-browser --filter name=bgutil-provider --format '{{.Names}} | {{.Status}}'
echo "--- health ---"
# `youtubeCookies:false` here means yt-dlp has no session and every /download
# will be refused with 503 — sign in once via one of the two routes above.
curl -s -m 5 http://127.0.0.1:8099/health || echo "health FAILED"
echo
