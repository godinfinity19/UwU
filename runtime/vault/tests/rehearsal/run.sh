#!/usr/bin/env bash
# The rehearsal: the image, installed exactly as deploy/ says beside a throwaway n8n, the example flow imported and run
# against a stand-in door, then with the door shut. Prints what it measured. Run as root on a machine with Docker:
#
#   run.sh
#
# Everything is named uwu-vault-*, listens on loopback alone and is removed at the end. A machine behind a proxy gives
# its certificate to the build as UWU_REHEARSAL_CA=<file>.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
RUNTIME=$(cd "$HERE/../../.." && pwd)
WORK=$(mktemp -d /tmp/uwu-vault-rehearsal.XXXXXX)
NETWORK=uwu-vault-rehearsal
PROJECT=uwu-vault-rehearsal
VAULT=$PROJECT-vault-1
ENGINE=uwu-vault-n8n
DOOR=uwu-vault-door
IMAGE=uwu-vault:rehearsal
PORT=18090
ENGINE_IMAGE=${UWU_REHEARSAL_ENGINE:-ghcr.io/n8n-io/n8n:2.47.3}
TOKEN="0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 43)"

down() {
  docker rm -f "$ENGINE" "$DOOR" >/dev/null 2>&1 || true
  [ -f "$WORK/home/compose.yaml" ] && (cd "$WORK/home" && docker compose --project-name "$PROJECT" down) >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  docker image rm "$IMAGE" >/dev/null 2>&1 || true
  case $WORK in /tmp/uwu-vault-rehearsal.*) rm -rf -- "$WORK" ;; esac
}
trap down EXIT

docker network create "$NETWORK" >/dev/null
if [ -n "${UWU_REHEARSAL_CA:-}" ]; then
  mkdir -p "$WORK/home"
  printf 'services:\n  vault:\n    build:\n      network: host\n      args: [HTTP_PROXY, HTTPS_PROXY, NO_PROXY]\n      secrets: [ca]\nsecrets:\n  ca:\n    file: %s\n' \
    "$UWU_REHEARSAL_CA" > "$WORK/home/compose.override.yaml"
fi
printf '%s\n' "$TOKEN" | UWU_VAULT_HOME="$WORK/home" UWU_VAULT_PROJECT=$PROJECT UWU_ENGINE_NETWORK=$NETWORK \
  UWU_VAULT_PORT=$PORT UWU_VAULT_IMAGE=$IMAGE bash "$RUNTIME/vault/deploy/install.sh" "$RUNTIME" http://127.0.0.1:9100
KEY=$(cat "$WORK/home/secrets/inner.key")

echo "== run again with nothing but its folder: what was kept stands"
cp "$WORK/home/.env" "$WORK/env.first"
UWU_VAULT_HOME="$WORK/home" bash "$RUNTIME/vault/deploy/install.sh" "$RUNTIME" </dev/null >/dev/null
diff "$WORK/env.first" "$WORK/home/.env" || { echo "a second run wrote over the kept settings" >&2; exit 1; }
[ "$(cat "$WORK/home/secrets/inner.key")" = "$KEY" ] || { echo "a second run made a new inner key" >&2; exit 1; }

echo "== the stand-in door, on the program's own loopback"
docker run -d --name "$DOOR" --network "container:$VAULT" --entrypoint node -v "$HERE/stand-in.js:/stand-in.js:ro" \
  "$ENGINE_IMAGE" /stand-in.js >/dev/null

docker exec "$VAULT" /usr/local/bin/uwu-vault --health || { echo "the image's health check fails" >&2; exit 1; }
echo "runs as $(docker inspect -f '{{.Config.User}}' "$VAULT"), read-only root $(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$VAULT")"

echo "== a throwaway n8n on the engine's network, with the example flow and the key"
docker run -d --name "$ENGINE" --network "$NETWORK" --entrypoint sleep -e N8N_DIAGNOSTICS_ENABLED=false \
  -e N8N_ENCRYPTION_KEY="$(openssl rand -hex 24)" "$ENGINE_IMAGE" infinity >/dev/null
python3 - "$KEY" "$RUNTIME/vault/examples/moments.n8n.json" "$WORK" <<'PY'
import json
import sys

key, flow, work = sys.argv[1:]
credential = [{'id': 'uwuVaultKey00001', 'name': 'UwU Vault key', 'type': 'httpHeaderAuth',
               'data': {'name': 'x-uwu-vault-key', 'value': key}}]
json.dump(credential, open(f'{work}/credential.json', 'w'))
document = json.load(open(flow))
json.dump([{**document, 'id': 'uwuVaultExample1'}], open(f'{work}/flow.json', 'w'))
PY
for file in credential flow; do docker exec -i -u node "$ENGINE" sh -c "cat > /tmp/$file.json" < "$WORK/$file.json"; done
docker exec -u node "$ENGINE" n8n import:credentials --input=/tmp/credential.json | grep "Successfully imported 1"
docker exec -u node "$ENGINE" n8n import:workflow --input=/tmp/flow.json | grep "Successfully imported 1"

run_flow() { # the run's data, as n8n prints it
  docker exec -u node "$ENGINE" n8n execute --id=uwuVaultExample1 --rawOutput 2>"$WORK/flow.err" || true
}
last_node() { python3 -c 'import json,sys
text = sys.stdin.read(); data = json.JSONDecoder().raw_decode(text, text.index("{"))[0]
print(data["data"]["resultData"]["lastNodeExecuted"])'; }

echo "== the flow, with the door answering"
answered=$(run_flow)
[ "$(printf '%s' "$answered" | last_node)" = "Your sink" ] || { echo "the flow did not reach the sink" >&2; printf '%s\n' "$answered" | tail -c 2000 >&2; exit 1; }
printf '%s' "$answered" | python3 -c 'import json,sys
text = sys.stdin.read(); data = json.JSONDecoder().raw_decode(text, text.index("{"))[0]
out = data["data"]["resultData"]["runData"]["Your sink"][0]["data"]["main"][0][0]["json"]
print("sink:", json.dumps(out))'
echo "what the door received:"; docker logs "$DOOR" 2>&1

echo "== the flow, with the door shut"
docker rm -f "$DOOR" >/dev/null
shut=$(run_flow)
[ "$(printf '%s' "$shut" | last_node)" = "Run it again later" ] || { echo "the flow did not end at 'Run it again later'" >&2; printf '%s\n' "$shut" | tail -c 2000 >&2; exit 1; }
echo "ended at: Run it again later"

echo "== measured"
echo "image: $(docker image inspect -f '{{.Size}}' $IMAGE) bytes"
memory() { # the program's own, not that of the small init above it
  pid=$(pgrep -P "$(docker inspect -f '{{.State.Pid}}' "$VAULT")")
  grep -E "^Vm(RSS|HWM)" "/proc/$pid/status" | tr -s ' \t' ' ' | tr '\n' ' '
}
docker restart "$VAULT" >/dev/null
sleep 3
echo "memory at rest: $(memory)"
docker run --rm --network "$NETWORK" -e KEY="$KEY" --entrypoint node -v "$HERE/load.js:/load.js:ro" "$ENGINE_IMAGE" /load.js
echo "memory after eight callers at once: $(memory)"
echo "container as docker counts it: $(docker stats --no-stream --format '{{.MemUsage}}' "$VAULT")"

started_ms() { date +%s%3N; }
docker stop "$VAULT" >/dev/null
begin=$(started_ms)
docker start "$VAULT" >/dev/null
until curl -fsS --max-time 1 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; do sleep 0.02; done
echo "start to healthy: $(($(started_ms) - begin)) ms"
echo "log lines of the program:"; docker logs "$VAULT" 2>&1 | grep -c '"event":"call"'
if docker logs "$VAULT" 2>&1 | grep -qF -e "$KEY" -e "$TOKEN" -e "moments-my-video" -e "one habit"; then
  echo "the log holds what it must not" >&2; exit 1
fi
echo "no key, token, id or caption in the log"
