#!/usr/bin/env bash
# Install the media service beside an n8n engine, and the Long to Shorts workflow in that engine: one workflow,
# holding the template's three doors and every stage of a run (ADR-115, ADR-163).
#
# The interim path, used on customer zero, until the control plane installs through the engine's own
# API (ISSUES INF-13). Run as root on the engine's server, when no run is in progress:
#
#   install.sh <folder holding this add-on> <the workflow document> [--new-keys]
#
# A second engine on the same server gets a stack of its own (UWU_MEDIA_STACK=<name>): its own folder
# (/opt/uwu/media-<name>), compose project (uwu-media-<name>), keys and volumes, on that engine's own network
# (UWU_ENGINE_NETWORK), since the service answers there as `uwu-media` and two of them on one network would
# answer for each other. The first stack is left as it is.
#
# It can be run again: the two keys are made once and kept, the image is rebuilt from the folder given,
# and the workflow and its credentials are replaced by their ids, never duplicated. A workflow that says the
# same as the one the engine has published is not imported again, since an import shuts its doors until it is
# published; after a change the install waits for the doors to answer. The one other exception is
# the run key: the dashboard's "Set up" writes its own into the engine (ADR-105), so run.key goes into the
# engine only while the engine holds no run key, or with --new-keys; an install run again never takes the
# dashboard's key back. Once that Set up has run, start-run.py's run.key no longer opens the doors.
# No key is ever put on a command line or printed. `--new-keys` makes both keys afresh, for when one may
# have been seen: the old ones stop working the moment the engine and the service have the new ones. It also
# puts run.key back in the engine in place of the dashboard's key: run the dashboard's Set up again after it.
set -euo pipefail

SOURCE=${1:?the folder that holds this add-on}
WORKFLOW=${2:?the workflow document (app/src/lib/templates/content-repost/n8n-workflow.json)}
NEW_KEYS=${3:-}

HOME_DIR=/opt/uwu/media
STACK=${UWU_MEDIA_STACK:-}
PROJECT=uwu-media
if [ -n "$STACK" ]; then
  [[ $STACK =~ ^[a-z][a-z0-9-]{0,19}$ ]] || { echo "UWU_MEDIA_STACK: a lowercase name of up to 20 letters, digits and dashes" >&2; exit 2; }
  HOME_DIR="$HOME_DIR-$STACK"
  PROJECT="uwu-media-$STACK"
fi
SERVICE_CONTAINER="$PROJECT-media-1"
ENGINE_CONTAINER=${UWU_ENGINE_CONTAINER:-n8n-n8n-1}
ENGINE_NETWORK=${UWU_ENGINE_NETWORK:-n8n_default}
ENGINE_URL=${UWU_ENGINE_URL:-http://n8n:5678}
SERVICE_UID=10001
WORKFLOW_ID=uwuContentRepost
OLD_FILES_WORKFLOW_ID=uwuContentRepostClips
RUN_KEY_ID=uwuRunKey0000001
IN_ENGINE_TMP=''
ENGINE_SAID=''
RESTART_NEEDED=''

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
make_key "$HOME_DIR/run.key" root:root                              # start-run.py's, until the dashboard's Set up

echo "== the service"
rm -rf "$HOME_DIR/app/uwu_media" "$HOME_DIR/app/fonts"
cp -a "$SOURCE/uwu_media" "$SOURCE/fonts" "$SOURCE/Dockerfile" "$SOURCE/compose.yaml" "$SOURCE/requirements.txt" "$HOME_DIR/app/"
find "$HOME_DIR/app" -name __pycache__ -type d -prune -exec rm -rf {} +
# UWU_EGRESS_PROXY: http://host:port of the address bought for this server, `http://` in lowercase. Without it
# a clips run fails at its first stage; the server check needs no network and runs either way.
# UWU_REPORT_URL, UWU_REPORT_SECRET_FILE: where run events go, and the file with their signing secret; empty
# until the connection exists on the control plane.
# UWU_KEPT_RUNS_MAX_GB: how many GB ended runs may keep (empty: a quarter of the disk); UWU_KEPT_RUNS_MIN_DAYS: how
# many days a run stays before size alone may remove it (empty: 30). Nothing kept is removed by an install
# unasked: it looks first (uwu_media/kept.py) and stops when anything would go, unless UWU_KEPT_RUNS_AGREED=1.
# Each is taken from the environment, and an install given none keeps the value the last .env held, written
# there by an install or by hand: an install run again never silently drops an address or a secret's path.
kept() { # <name>: the value the last .env gave it, or nothing
  if [ -f "$HOME_DIR/app/.env" ]; then sed -n "s/^$1=//p" "$HOME_DIR/app/.env" | tail -n 1; fi
}
EGRESS_PROXY=${UWU_EGRESS_PROXY:-$(kept UWU_EGRESS_PROXY)}
REPORT_URL=${UWU_REPORT_URL:-$(kept UWU_REPORT_URL)}
REPORT_SECRET_FILE=${UWU_REPORT_SECRET_FILE:-$(kept UWU_REPORT_SECRET_FILE)}
KEPT_MAX_GB=${UWU_KEPT_RUNS_MAX_GB:-$(kept UWU_KEPT_RUNS_MAX_GB)}
KEPT_MIN_DAYS=${UWU_KEPT_RUNS_MIN_DAYS:-$(kept UWU_KEPT_RUNS_MIN_DAYS)}
cat > "$HOME_DIR/app/.env" <<EOF
UWU_ENGINE_NETWORK=$ENGINE_NETWORK
UWU_ENGINE_URL=$ENGINE_URL
UWU_SECRETS_DIR=$HOME_DIR/secrets
UWU_EGRESS_PROXY=$EGRESS_PROXY
UWU_KEPT_RUNS_MAX_GB=$KEPT_MAX_GB
UWU_KEPT_RUNS_MIN_DAYS=$KEPT_MIN_DAYS
UWU_REPORT_URL=$REPORT_URL
UWU_REPORT_SECRET_FILE=$REPORT_SECRET_FILE
EOF
compose() { docker compose --project-directory "$HOME_DIR/app" --project-name "$PROJECT" "$@"; }
# The new image looks at the runs the service keeps, before it takes the old one's place: the new service removes
# what is past its ceiling as soon as it starts.
compose build --quiet
looked=0
said=$(compose run --rm --no-deps -T media python3 -m uwu_media.kept /var/lib/uwu-media "$KEPT_MAX_GB" "$KEPT_MIN_DAYS" </dev/null) || looked=$?
if [ "$looked" != 0 ]; then
  echo "$said"
  if [ "${UWU_KEPT_RUNS_AGREED:-}" != 1 ]; then
    if [ "$looked" = 3 ]; then
      echo "stopped: this install would remove kept runs, and the service was left as it is. Run it again with UWU_KEPT_RUNS_AGREED=1 to go on, or set a higher UWU_KEPT_RUNS_MAX_GB." >&2
    else
      echo "stopped: the kept runs could not be looked at, and the service was left as it is." >&2
    fi
    exit 1
  fi
fi
compose up -d --build --quiet-pull --force-recreate
for _ in $(seq 1 45); do
  state=$(docker inspect -f '{{.State.Health.Status}}' "$SERVICE_CONTAINER" 2>/dev/null || echo starting)
  [ "$state" = healthy ] && break
  sleep 2
done
[ "$state" = healthy ] || { echo "the service did not become healthy" >&2; docker logs --tail 20 "$SERVICE_CONTAINER" >&2; exit 1; }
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
# What it said stays in ENGINE_SAID.
engine_did() { # <what it must say> <command...>
  local must_say=$1
  shift
  ENGINE_SAID=$(docker exec -u node "$ENGINE_CONTAINER" "$@" </dev/null 2>&1) || true
  out_of_engine
  if ! printf '%s\n' "$ENGINE_SAID" | grep -q "$must_say"; then
    echo "the engine did not say: $must_say" >&2
    printf '%s\n' "$ENGINE_SAID" | grep -v 'license SDK' | tail -4 >&2
    exit 1
  fi
  printf '%s\n' "$ENGINE_SAID" | grep -v 'license SDK' | tail -2
}

# The engine holds the shared key twice: once to send to the service, once to check the token that wakes a
# run; both are imported every time. It holds the run key once, to check the token that starts a run, asks
# about one or fetches a clip. The dashboard's Set up writes its own run key there, so run.key is imported
# only while the engine holds none, or with --new-keys. No key is ever sent to the engine.
#
# Whether it holds one is read from its own words (n8n 2.47.3): an export that names the credential's id holds
# it, and "No credentials found" holds none. Anything else is an engine that could not be asked, and the
# install stops there: taken for "holds none", it would put run.key back over the dashboard's key.
NO_RUN_KEY='No credentials found'
engine_has_run_key() { # the export carries the credential sealed, and is never printed
  local said
  said=$(docker exec -u node "$ENGINE_CONTAINER" n8n export:credentials --id="$RUN_KEY_ID" </dev/null 2>&1) || true
  case $said in
    *"$RUN_KEY_ID"*) return 0 ;;
    *"$NO_RUN_KEY"*) return 1 ;;
  esac
  echo "the engine did not say whether it holds a run key; nothing was given to it" >&2
  exit 1
}
echo "== the engine's credentials"
if [ "$NEW_KEYS" = "--new-keys" ] || ! engine_has_run_key; then
  give_run_key=$RUN_KEY_ID imported=3
else
  give_run_key='' imported=2
  echo "the engine keeps the run key it holds (the dashboard's, once its Set up has run): run.key is not given to it"
fi
new_engine_file
python3 - "$HOME_DIR/secrets/media.key" "$HOME_DIR/run.key" "$give_run_key" <<'PY' | into_engine
import json
import sys

media, run = (open(path, encoding='ascii').read().strip() for path in sys.argv[1:3])
credentials = [
    {'id': 'uwuMediaKey00001', 'name': 'UwU media key', 'type': 'httpHeaderAuth', 'data': {'name': 'x-uwu-media-key', 'value': media}},
    {'id': 'uwuResumeKey0001', 'name': 'UwU resume key', 'type': 'jwtAuth', 'data': {'keyType': 'passphrase', 'secret': media, 'algorithm': 'HS256'}},
]
if sys.argv[3]:  # the run key's id, when the engine is to be given run.key
    credentials.append({'id': sys.argv[3], 'name': 'UwU run key', 'type': 'jwtAuth', 'data': {'keyType': 'passphrase', 'secret': run, 'algorithm': 'HS256'}})
print(json.dumps(credentials))
PY
engine_did "Successfully imported $imported credentials" n8n import:credentials --input="$IN_ENGINE_TMP"

# Until ADR-163 a second workflow answered the dashboard's two questions about a run (where it is, one of its
# clips). The one workflow answers them now, and n8n lets one published workflow hold a webhook's path: the old
# one is unpublished first, and left in the engine, unpublished, until the owner says it may be deleted.
if docker exec -u node "$ENGINE_CONTAINER" n8n list:workflow --active=true --onlyId </dev/null 2>/dev/null | grep -qw "$OLD_FILES_WORKFLOW_ID"; then
  echo "== the old second workflow $OLD_FILES_WORKFLOW_ID, unpublished: its doors are the one workflow's now"
  engine_did 'Workflow unpublished successfully' n8n unpublish:workflow --id="$OLD_FILES_WORKFLOW_ID"
fi

# An import unpublishes the workflow it replaces, so its doors are shut until the engine takes the publish up:
# a run that starts then is lost. So the engine is asked first whether it has published this very workflow.
# n8n 2.47.3 hands it back with members of its own added and in its own order, and every member it was given as
# it was: what is compared is each member the document says.
published_as_given() {
  docker exec -u node "$ENGINE_CONTAINER" n8n export:workflow --id="$WORKFLOW_ID" --published </dev/null 2>/dev/null |
    python3 -c '
import json
import re
import sys

said = sys.stdin.read()
at = re.search(r"^\[\{", said, re.M)
if not at:
    sys.exit(1)
published = json.JSONDecoder().raw_decode(said, at.start())[0][0]
with open(sys.argv[1], encoding="utf-8") as source:
    document = json.load(source)
sys.exit(any(published.get(name) != value for name, value in document.items() if name not in ("id", "active")))
' "$WORKFLOW"
}

# The doors that ask for a key, a "METHOD path" each. One that asks for none would run on being knocked on.
DOORS=$(python3 - "$WORKFLOW" <<'PY'
import json
import sys

for node in json.load(open(sys.argv[1], encoding='utf-8'))['nodes']:
    asked = node.get('parameters', {})
    if node.get('type') == 'n8n-nodes-base.webhook' and not node.get('disabled') and asked.get('authentication', 'none') != 'none':
        print(asked.get('httpMethod', 'GET'), asked['path'])
PY
)

closed_doors() { # prints the doors the running engine does not know: a knock without a key answers 404 there
  # shellcheck disable=SC2086  # a method and a path each, neither holding a space
  docker exec -i -u node "$ENGINE_CONTAINER" node - $DOORS <<'JS'
const [port, webhooks] = [process.env.N8N_PORT || 5678, process.env.N8N_ENDPOINT_WEBHOOK || 'webhook']
const asked = process.argv.slice(2)
const doors = asked.flatMap((method, i) => (i % 2 ? [] : [[method, asked[i + 1]]]))
const shut = ([method, path]) =>
  fetch(`http://127.0.0.1:${port}/${webhooks}/${path}`, { method, signal: AbortSignal.timeout(5000) })
    .then((answer) => (answer.status === 404 || answer.status >= 500 ? path : ''))
    .catch(() => path)
Promise.all(doors.map(shut)).then((all) => {
  const closed = all.filter(Boolean)
  if (closed.length) console.log(closed.join(', '))
  process.exitCode = closed.length ? 1 : 0
})
JS
}

# n8n's command line tells a running engine nothing: the engine reads what it left every 15 s (2.47.3,
# publicationOutboxPollIntervalMs), and until then the doors from before still answer. So after a change they are
# believed only once they have answered for longer than that: nine looks in a row, sixteen seconds of waits.
await_doors() { # <how many looks in a row>
  local answered=0 closed=''
  for _ in $(seq 1 45); do
    if closed=$(closed_doors); then answered=$((answered + 1)); else answered=0; fi
    if [ "$answered" -ge "$1" ]; then echo "the engine answers at the workflow's doors"; return 0; fi
    sleep 2
  done
  echo "the engine does not answer yet at the workflow's doors: ${closed:-it could not be asked}. A run started now is lost: look again before one is"
}

LOOKS_AFTER_A_CHANGE=9
looks=1
if published_as_given; then
  echo "== the workflow $WORKFLOW_ID: the engine has published this very one, and it is not imported again"
else
  echo "== the workflow $WORKFLOW_ID"
  new_engine_file
  python3 - "$WORKFLOW" "$WORKFLOW_ID" <<'PY' | into_engine
import json
import sys

document = json.load(open(sys.argv[1], encoding='utf-8'))
print(json.dumps([{**document, 'id': sys.argv[2], 'active': False}]))
PY
  # The import leaves the workflow unpublished (n8n 2.47.3 unpublishes one it replaces), so the publish is never a
  # republish, which n8n's command line refuses. The engine says "Publishing workflow…" before it tries: what it
  # says once it has published is when the change applies, and that is what is checked.
  engine_did 'Successfully imported 1 workflow' n8n import:workflow --input="$IN_ENGINE_TMP"
  engine_did 'this change' n8n publish:workflow --id="$WORKFLOW_ID"
  case $ENGINE_SAID in *'Restart n8n'*) RESTART_NEEDED=yes ;; esac
  looks=$LOOKS_AFTER_A_CHANGE
fi

echo "installed: workflow $WORKFLOW_ID, service $PROJECT on $ENGINE_NETWORK"
if [ -n "$RESTART_NEEDED" ]; then
  # n8n's command line cannot hand a running engine its new webhooks unless the engine runs its publication service
  echo "the engine takes the workflow once it starts again: restart $ENGINE_CONTAINER when no run is in progress"
else
  await_doors "$looks"
fi
