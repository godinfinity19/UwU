#!/usr/bin/env bash
# Install the media service beside an n8n engine, and the content-repost workflow in that engine.
#
# The interim path, used on customer zero, until the control plane installs through the engine's own
# API (ISSUES INF-13). Run as root on the engine's server:
#
#   install.sh <folder holding this add-on> <the workflow document> [--new-keys]
#
# It can be run again: the two keys are made once and kept, the image is rebuilt from the folder given,
# and the workflow and its three credentials are replaced by their ids, never duplicated. No key is ever
# put on a command line or printed. `--new-keys` makes both keys afresh, for when one may have been seen:
# the old ones stop working the moment the engine and the service have the new ones.
set -euo pipefail

SOURCE=${1:?the folder that holds this add-on}
WORKFLOW=${2:?the workflow document (app/src/lib/templates/content-repost/n8n-workflow.json)}
NEW_KEYS=${3:-}

HOME_DIR=/opt/uwu/media
ENGINE_CONTAINER=${UWU_ENGINE_CONTAINER:-n8n-n8n-1}
ENGINE_NETWORK=${UWU_ENGINE_NETWORK:-n8n_default}
ENGINE_URL=${UWU_ENGINE_URL:-http://n8n:5678}
SERVICE_UID=10001
WORKFLOW_ID=uwuContentRepost
FILES_WORKFLOW_ID=uwuContentRepostClips
IN_ENGINE_TMP=''

umask 077
install -d -m 700 "$HOME_DIR" "$HOME_DIR/app"
install -d -m 500 -o "$SERVICE_UID" -g "$SERVICE_UID" "$HOME_DIR/secrets"

make_key() { # <file> <owner>: made once, then kept; made afresh with --new-keys
  if [ "$NEW_KEYS" = "--new-keys" ]; then rm -f "$1"; fi
  [ -s "$1" ] || openssl rand -hex 32 > "$1"
  chown "$2" "$1"
  chmod 400 "$1"
}
make_key "$HOME_DIR/secrets/media.key" "$SERVICE_UID:$SERVICE_UID" # shared by the engine and the service
make_key "$HOME_DIR/run.key" root:root                              # starts a run; the control plane's to hold

echo "== the service"
rm -rf "$HOME_DIR/app/uwu_media" "$HOME_DIR/app/fonts"
cp -a "$SOURCE/uwu_media" "$SOURCE/fonts" "$SOURCE/Dockerfile" "$SOURCE/compose.yaml" "$SOURCE/requirements.txt" "$HOME_DIR/app/"
find "$HOME_DIR/app" -name __pycache__ -type d -prune -exec rm -rf {} +
# UWU_EGRESS_PROXY: http://host:port of the address bought for this server. Without it a clips run fails
# at its first stage; the server check needs no network and runs either way.
cat > "$HOME_DIR/app/.env" <<EOF
UWU_ENGINE_NETWORK=$ENGINE_NETWORK
UWU_ENGINE_URL=$ENGINE_URL
UWU_SECRETS_DIR=$HOME_DIR/secrets
UWU_EGRESS_PROXY=${UWU_EGRESS_PROXY:-}
EOF
docker compose --project-directory "$HOME_DIR/app" up -d --build --quiet-pull --force-recreate
for _ in $(seq 1 45); do
  state=$(docker inspect -f '{{.State.Health.Status}}' uwu-media-media-1 2>/dev/null || echo starting)
  [ "$state" = healthy ] && break
  sleep 2
done
[ "$state" = healthy ] || { echo "the service did not become healthy" >&2; docker logs --tail 20 uwu-media-media-1 >&2; exit 1; }
echo "the service is healthy"

# What the engine imports passes through a file inside its container. The file is made new each time with a
# name no one can guess (so nothing can be waiting at its path), readable by the engine's user alone, and
# removed as soon as it has been read.
new_engine_file() { # run on its own line, never in a pipe: a pipe's side is a subshell and would lose the name
  IN_ENGINE_TMP=$(docker exec -u node "$ENGINE_CONTAINER" mktemp /tmp/uwu-install.XXXXXXXXXXXX </dev/null)
  [ -n "$IN_ENGINE_TMP" ] || { echo "no file could be made in the engine's container" >&2; exit 1; }
}
into_engine() { # stdin becomes that file
  docker exec -i -u node "$ENGINE_CONTAINER" sh -c 'cat > "$1"' sh "$IN_ENGINE_TMP"
}
out_of_engine() {
  [ -z "$IN_ENGINE_TMP" ] || docker exec -u node "$ENGINE_CONTAINER" rm -f "$IN_ENGINE_TMP" >/dev/null 2>&1 || true
  IN_ENGINE_TMP=''
}
trap out_of_engine EXIT

# The engine's command line answers 0 even when it imported nothing, so each step is checked by what it said.
engine_did() { # <what it must say> <command...>
  local must_say=$1 said
  shift
  said=$(docker exec -u node "$ENGINE_CONTAINER" "$@" </dev/null 2>&1) || true
  out_of_engine
  if ! printf '%s\n' "$said" | grep -q "$must_say"; then
    echo "the engine did not say: $must_say" >&2
    printf '%s\n' "$said" | grep -v 'license SDK' | tail -4 >&2
    exit 1
  fi
  printf '%s\n' "$said" | grep -v 'license SDK' | tail -2
}

# The engine holds the shared key twice: once to send to the service, once to check the token that wakes
# a run. It holds the run key once, to check the token that starts one. No key is ever sent to the engine.
echo "== the engine's three credentials"
new_engine_file
python3 - "$HOME_DIR/secrets/media.key" "$HOME_DIR/run.key" <<'PY' | into_engine
import json
import sys

media, run = (open(path, encoding='ascii').read().strip() for path in sys.argv[1:3])
print(json.dumps([
    {'id': 'uwuMediaKey00001', 'name': 'UwU media key', 'type': 'httpHeaderAuth', 'data': {'name': 'x-uwu-media-key', 'value': media}},
    {'id': 'uwuResumeKey0001', 'name': 'UwU resume key', 'type': 'jwtAuth', 'data': {'keyType': 'passphrase', 'secret': media, 'algorithm': 'HS256'}},
    {'id': 'uwuRunKey0000001', 'name': 'UwU run key', 'type': 'jwtAuth', 'data': {'keyType': 'passphrase', 'secret': run, 'algorithm': 'HS256'}},
]))
PY
engine_did 'Successfully imported 3 credentials' n8n import:credentials --input="$IN_ENGINE_TMP"

install_workflow() { # <document> <id>: imported under its own id, so a second install replaces it
  echo "== the workflow $2"
  new_engine_file
  python3 - "$1" "$2" <<'PY' | into_engine
import json
import sys

document = json.load(open(sys.argv[1], encoding='utf-8'))
print(json.dumps([{**document, 'id': sys.argv[2], 'active': False}]))
PY
  engine_did 'Successfully imported 1 workflow' n8n import:workflow --input="$IN_ENGINE_TMP"
  engine_did "Publishing workflow with ID: $2" n8n publish:workflow --id="$2"
}
install_workflow "$WORKFLOW" "$WORKFLOW_ID"
# The control plane's questions about a run (where it is, one of its clips) go through the engine too: the
# service publishes no port. The document sits beside the run workflow's.
install_workflow "$(dirname "$WORKFLOW")/n8n-files-workflow.json" "$FILES_WORKFLOW_ID"

echo "installed: workflows $WORKFLOW_ID and $FILES_WORKFLOW_ID, service uwu-media on $ENGINE_NETWORK"
