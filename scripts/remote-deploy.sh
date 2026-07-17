#!/bin/sh
# Server side of scripts/deploy.ps1 — runs on the VPS in /root/reels.
# Usage: sh remote-deploy.sh [with-workflow|skip-workflow]
#
# Rebuilds the dashboard image from the uploaded source, optionally reinstalls
# the unified n8n workflow, then waits for the container to report healthy.
# /root/reels/.env (the real secrets) is OUTSIDE app/ and is never touched.

set -u
MODE="${1:-with-workflow}"
cd /root/reels || exit 1

# ---- unpack ---------------------------------------------------------------
rm -rf app
# Windows zips embed backslash separators; unzip warns (exit 1) but extracts.
unzip -q -o app.zip 2>/dev/null
if [ ! -d app/src ]; then echo "EXTRACT FAILED — app/src missing"; exit 1; fi
echo "extract OK"

# ---- rebuild --------------------------------------------------------------
echo "--- rebuilding the dashboard ---"
if ! docker compose up -d --build web 2>&1 | tail -3; then
  echo "BUILD FAILED"; exit 1
fi

# ---- unified n8n workflow --------------------------------------------------
# The n8n API key lives encrypted in the vault; getkey.mjs decrypts it inside the
# container (which already holds TOKEN_ENCRYPTION_KEY) so the value never lands
# in a shell history or a log.
if [ "$MODE" = "with-workflow" ] && [ -f build-unified.mjs ] && [ -f getkey.mjs ]; then
  echo "--- installing the unified workflow ---"
  docker cp build-unified.mjs reels-factory-web-1:/app/build-unified.mjs >/dev/null
  docker cp getkey.mjs reels-factory-web-1:/app/getkey.mjs >/dev/null
  KEY=$(docker exec -w /app reels-factory-web-1 node /app/getkey.mjs)
  # Must fail the deploy: a silent install failure once left the org with no
  # workflow while this script still printed "live".
  if ! docker exec -w /app -e N8N_API_KEY="$KEY" reels-factory-web-1 node /app/build-unified.mjs 2>&1 | head -6; then
    echo "WORKFLOW INSTALL FAILED"; exit 1
  fi
  # -u root: docker cp lands files owned by root, but the image runs as `nextjs`.
  docker exec -u root reels-factory-web-1 rm -f /app/build-unified.mjs /app/getkey.mjs
fi

# ---- health ---------------------------------------------------------------
echo "--- waiting for health ---"
i=0
while [ $i -lt 40 ]; do
  STATUS=$(docker ps --filter name=reels-factory-web --format '{{.Status}}')
  case "$STATUS" in
    *healthy*) echo "$STATUS"; exit 0 ;;
  esac
  i=$((i + 1))
  sleep 3
done
echo "TIMED OUT waiting for healthy — last status: $STATUS"
docker logs reels-factory-web-1 --tail 20
exit 1
