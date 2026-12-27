#!/usr/bin/env bash
# The Long to Shorts contract test (ADR-163, ADR-164): the real installer puts the real workflow into a throwaway n8n of
# the version customer zero runs, the media service is swapped for a stand-in that does no media work
# (stand_in.py), and scenarios.py drives the workflow through its own doors as the dashboard does, then reads
# what n8n kept: the executions it saved and the ledger's lines. One setting of the workflow's Recipe is changed for
# the test, the seconds before YouTube is asked again (ADR-165), so its three waits take half a minute, not five.
#
# Run as root on a server with Docker, when no install is in progress there:
#
#   run.sh <folder holding the add-on> <the workflow document> [--keep | --down]
#
# Nothing of customer zero's engine or service is touched: everything here is named uwu-contract or
# media-contract, the add-on is built under an image tag of its own, and the engine answers on 127.0.0.1 alone.
# --keep leaves the engine up to be looked at (through an SSH tunnel to 127.0.0.1:5679); --down removes it.
set -euo pipefail

KEEP=${3:-}
NETWORK=uwu-contract
ENGINE=uwu-contract-n8n
STAND_IN=uwu-contract-stand-in
STACK=contract
WORK=/opt/uwu/contract
DATA=$WORK/n8n
COPY=$WORK/add-on
IMAGE=uwu-media:contract

down() {
  docker rm -f "$STAND_IN" "$ENGINE" >/dev/null 2>&1 || true
  if [ -d "/opt/uwu/media-$STACK/app" ]; then
    docker compose --project-directory "/opt/uwu/media-$STACK/app" --project-name "uwu-media-$STACK" down -v >/dev/null 2>&1 || true
  fi
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  docker image rm "$IMAGE" >/dev/null 2>&1 || true
  rm -rf "$WORK" "/opt/uwu/media-$STACK"
}
if [ "$KEEP" = --down ]; then down; echo "the contract's engine and service are gone"; exit 0; fi

SOURCE=$(cd "${1:?the folder holding the add-on}" && pwd)
WORKFLOW=$(realpath "${2:?the workflow document}")
HERE=$(cd "$(dirname "$0")" && pwd)
ENGINE_IMAGE=${UWU_CONTRACT_ENGINE_IMAGE:-$(docker inspect -f '{{.Image}}' n8n-n8n-1)}
down # whatever an earlier run left
trap '[ "$KEEP" = --keep ] || down' EXIT
umask 077

echo "== a throwaway engine, $ENGINE_IMAGE"
install -d -m 700 "$WORK"
install -d -m 700 -o 1000 -g 1000 "$DATA"
printf 'N8N_ENCRYPTION_KEY=%s\n' "$(openssl rand -hex 24)" > "$WORK/engine.env"
docker network create "$NETWORK" >/dev/null
docker run -d --name "$ENGINE" --network "$NETWORK" -p 127.0.0.1:5679:5678 -v "$DATA:/home/node/.n8n" --env-file "$WORK/engine.env" \
  -e WEBHOOK_URL=http://127.0.0.1:5679/ -e N8N_PORT=5678 -e N8N_LISTEN_ADDRESS=0.0.0.0 -e N8N_SECURE_COOKIE=false -e N8N_DIAGNOSTICS_ENABLED=false \
  -e N8N_RUNNERS_ENABLED=true -e N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true \
  -e EXECUTIONS_DATA_PRUNE_HARD_DELETE_INTERVAL=1 "$ENGINE_IMAGE" >/dev/null
for _ in $(seq 1 90); do curl -fsS http://127.0.0.1:5679/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:5679/healthz >/dev/null || { echo "the engine did not start" >&2; docker logs --tail 20 "$ENGINE" >&2; exit 1; }

echo "== the add-on, built under $IMAGE"
cp -a "$SOURCE" "$COPY"
sed -i "s#^\(    image: \)uwu-media:.*#\1$IMAGE#" "$COPY/compose.yaml"
[ "$(grep -c "image: $IMAGE" "$COPY/compose.yaml")" = 2 ] || { echo "the add-on's image could not be renamed" >&2; exit 1; }

echo "== the workflow, its Recipe set as an owner sets it: YouTube asked again after 5 seconds, not 45"
python3 - "$WORKFLOW" "$WORK/workflow.json" <<'PY'
import json
import sys

with open(sys.argv[1], encoding='utf-8') as source:
    document = json.load(source)
recipe = next(node for node in document['nodes'] if node['name'] == 'Recipe')
fields = {field['name']: field for field in recipe['parameters']['assignments']['assignments']}
fields['recipe.youtubeWaitSeconds']['value'] = 5
with open(sys.argv[2], 'w', encoding='utf-8') as copy:
    json.dump(document, copy)
PY

echo "== the real installer, into the throwaway engine"
UWU_MEDIA_STACK=$STACK UWU_ENGINE_CONTAINER=$ENGINE UWU_ENGINE_NETWORK=$NETWORK UWU_ENGINE_URL=http://$ENGINE:5678 \
  bash "$COPY/install/install.sh" "$COPY" "$WORK/workflow.json"

echo "== the stand-in, in the service's place on the engine's network"
docker stop "uwu-media-$STACK-media-1" >/dev/null
docker run -d --name "$STAND_IN" --network "$NETWORK" --network-alias uwu-media --read-only --cap-drop ALL \
  --tmpfs /tmp --tmpfs /var/lib/uwu-media:uid=10001,gid=999,mode=700 \
  -v "/opt/uwu/media-$STACK/secrets:/run/uwu:ro" -v "$HERE:/contract:ro" \
  -e UWU_MEDIA_KEY_FILE=/run/uwu/media.key -e UWU_MEDIA_HOME=/var/lib/uwu-media -e "UWU_ENGINE_URL=http://$ENGINE:5678" \
  -e PYTHONPATH=/srv --entrypoint python3 "$IMAGE" /contract/stand_in.py >/dev/null
for _ in $(seq 1 30); do docker logs "$STAND_IN" 2>&1 | grep -q 'stand-in listening' && break; sleep 1; done
docker logs "$STAND_IN" 2>&1 | grep -q 'stand-in listening' || { echo "the stand-in did not start" >&2; docker logs --tail 20 "$STAND_IN" >&2; exit 1; }

# A published workflow's doors open a moment after the engine says so: until then the engine says 404.
for _ in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:5679/webhook/uwu/content-repost || true)
  [ "$code" != 404 ] && break
  sleep 2
done
[ "$code" != 404 ] || { echo "the workflow's doors did not open" >&2; exit 1; }

echo "== the scenarios"
python3 "$HERE/scenarios.py" "/opt/uwu/media-$STACK/run.key" "$DATA/database.sqlite"
