#!/usr/bin/env bash
# The API's move rehearsed on one machine: the release as the Deploy packs it, put in place by install.sh itself, behind
# the Worker of the same build and a stand-in for the tunnel, on the database stack.
#
#   a part (rehearsal/*.part.mjs) -> the Worker (wrangler dev) -> the tunnel's stand-in -> uwu-app -> gateway, redis
#
#   sudo ./rehearse.sh              all of it: up, every part, down
#   sudo ./rehearse.sh up           sets the scene and leaves it standing
#   sudo ./rehearse.sh run homes    one part, or several, on a scene that stands
#   sudo ./rehearse.sh down         takes everything away again
#
# It needs Docker and systemd-creds; the database stack up (infra/database/stack), its secrets.env named in
# UWU_STACK_SECRETS; and `npm run cf:build` with `npm run release:pack` done in app/. What it makes is named uwu-api-*,
# but for the people and organisations it leaves in that database, whose names begin with `api-`.
#
# Everything runs in containers on networks with no way out. A Worker under `wrangler dev` is not cut off by itself: when
# an action redirects, Next asks for the page by the site's own name, and on a machine with a network the real site
# answers. Here that name is the Worker's own, and there is nothing else to reach.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$HERE/../../../app" && pwd)
W=${UWU_REHEARSAL_DIR:-${TMPDIR:-/tmp}/uwu-api-rehearsal}
CADDY=$(sed -n 's/^ *image: \(caddy:.*\)/\1/p' "$HERE/../../database/stack/compose.yaml")
NODE=$(sed -n 's/^FROM \([^ ]*\).*/\1/p' "$HERE/../Dockerfile")
SITE_NAMES=(uwumat9.com dashboard.uwumat9.com)
ORIGIN_NAME=origin.uwumat9.com
ENGINE_NAME=engine.example.com
RESOLVER_NETWORK=uwu-api-resolver
MINE=uwu-api-rehearsal  # the label of every container this script starts itself

PROJECT=uwu-api
OUT_NETWORK=uwu-api-out

export SYSTEMD_CREDENTIAL_SECRET=$W/credential.secret
export REHEARSAL_DIR=$W REHEARSAL_CERTS=$W/certs REHEARSAL_APP=$APP REHEARSAL_PROJECT=$PROJECT

stop() { echo "$*" >&2; exit 1; }
of_stack() { sed -n "s/^$1=//p" "$UWU_STACK_SECRETS"; }
address() { sed -n "s/.*\"$1\": \"\([0-9.]*\)\".*/\1/p" "$HERE/rehearsal/addresses.json"; }

# One container of the scene, at its own address on the network that plays the outside: documentation addresses, which
# the app takes for public ones.
start() {
  local name=$1; shift
  docker run --detach --name "uwu-api-$name" --label "$MINE" --network "$OUT_NETWORK" "$@" > /dev/null
}

# waits up to a minute until the command says yes
until_it() {
  for _ in $(seq 120); do ! "$@" > /dev/null 2>&1 || return 0; sleep 0.5; done
  stop "it did not come up: $*"
}

make_certificates() {
  mkdir "$W/certs"
  (
    cd "$W/certs"
    local key=(-newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes) names
    names=$(printf 'DNS:%s,' "${SITE_NAMES[@]}" "$ORIGIN_NAME" "$ENGINE_NAME")
    openssl req -x509 "${key[@]}" -days 2 -subj '/CN=a rehearsal' -keyout ca.key -out ca.pem
    openssl req "${key[@]}" -subj "/CN=${SITE_NAMES[0]}" -keyout site.key -out site.csr
    openssl x509 -req -in site.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -out site.pem \
      -extfile <(echo "subjectAltName=${names}IP:$(address outside),IP:$(address resolver)")
    chmod 0644 ca.pem
  ) 2> /dev/null
}

# A folder of settings as "The first time" (../README.md) has it written, and the same settings as a Worker reads them.
make_settings() {
  local tracker database
  tracker="SENTRY_DSN=https://rehearsal@$(address outside):5679/1"
  cp -r "$HERE/.." "$W/api"
  rm -rf "$W/api/tests" "$W/api/releases"
  cp "$HERE/rehearsal/compose.override.yaml" "$W/api/"
  printf '%s\n' "UWU_PROJECT=$PROJECT" UWU_DATA_NETWORK=uwu_data "UWU_DOOR_NETWORK=$PROJECT-door" "UWU_OUT_NETWORK=$OUT_NETWORK" \
    "UWU_SEALED_DIR=$W/sealed" "UWU_OPENED_DIR=$W/opened" "UWU_STACK_SECRETS=$UWU_STACK_SECRETS" UWU_CGROUP_PARENT= > "$W/api/names.env"
  { cat "$HERE/../settings.env.example"; echo "$tracker"; } > "$W/api/settings.env"
  # Docker's own name server, as in production; a part may tell the app to ask the scene's (rehearsal/names.mjs)
  echo 'nameserver 127.0.0.11' > "$W/resolv.conf"
  chmod 0644 "$W/resolv.conf"
  mkdir "$W/handed"
  openssl rand -base64 32 | tr -d '\n' > "$W/handed/TOKEN_ENCRYPTION_KEY"
  cp "$W/handed/TOKEN_ENCRYPTION_KEY" "$W/vault-key"
  database=$(printf '{"url":"http://gateway:8000","anonKey":"%s","serviceKey":"%s"}' "$(of_stack ANON_KEY)" "$(of_stack SERVICE_ROLE_KEY)")
  { printf "%s='%s'\n" TOKEN_ENCRYPTION_KEY "$(cat "$W/vault-key")" DATABASE_PHASE own OWN_DATABASE "$database"; echo "$tracker"; } > "$W/worker.env"
}

# The Worker of this build under the site's own names, with a certificate made for the day; where our server is, it reads
# from its own settings. Wrangler bundles it first, which takes most of the memory given here, so the two are started one
# after the other. It watches what it bundled and starts again when a file of it changes, which cuts every answer that is
# open, so both read a copy: somebody may go on writing while the scene stands.
WATCHED=(src worker wrangler.production.jsonc)
start_worker() {
  local home=$1 copies=() name; shift
  for name in "${WATCHED[@]}"; do copies+=(-v "$W/watched/$name:$APP/$name:ro"); done
  start "worker-$home" --ip "$(address "$home")" --init --memory 3g "$@" --workdir "$APP" \
    --mount "type=bind,src=$APP,dst=$APP,readonly" "${copies[@]}" --mount "type=tmpfs,dst=$APP/.wrangler" \
    -v "$W/certs:/certs:ro" -v "$W/worker.env:/run/worker.env:ro" \
    -e WRANGLER_SEND_METRICS=false -e NODE_EXTRA_CA_CERTS=/certs/ca.pem \
    "$NODE" node node_modules/.bin/wrangler dev --local --config wrangler.production.jsonc --ip 0.0.0.0 --port 443 \
    --local-protocol https --https-key-path /certs/site.key --https-cert-path /certs/site.pem --upstream-protocol https \
    --infer-origin-from-routes=false --test-scheduled --log-level warn --persist-to /tmp/state --env-file /run/worker.env \
    --var "API_HOME:$home"
  until_it worker_answers "$home"
}

# asked for the site's own page: it is the Worker's in both homes, and no database is asked for it
worker_answers() {
  curl -fsS --max-time 5 --noproxy '*' --cacert "$W/certs/ca.pem" --resolve "${SITE_NAMES[0]}:443:$(address "$1")" "https://${SITE_NAMES[0]}/"
}

up() {
  local archive=("$APP"/.release/uwu-app-*.tar.gz) as_itself=() name
  { [ -s "${archive[0]}" ] && [ "${#archive[@]}" -eq 1 ]; } || stop "one release is needed in $APP/.release: npm run cf:build, npm run release:pack"
  [ -r "${UWU_STACK_SECRETS:-}" ] || stop "UWU_STACK_SECRETS names no file: the database stack's secrets.env"
  mkdir "$W" 2> /dev/null || stop "$W is there already: ./rehearse.sh down"
  chmod 0700 "$W"
  umask 077
  mkdir -p "$APP/.wrangler"
  # what asks for no address of its own gets one from the network's upper half
  docker network create --internal --subnet 203.0.113.0/28 --ip-range 203.0.113.8/29 "$OUT_NETWORK" > /dev/null
  # The app asks 1.1.1.1 where a typed name leads. Here that is the scene's own, and only for the scene: the machine is
  # given no address on this network, so whatever else runs on it goes on reaching the real one.
  docker network create --internal --subnet 1.1.1.0/29 --gateway 1.1.1.6 \
    --opt com.docker.network.bridge.inhibit_ipv4=true "$RESOLVER_NETWORK" > /dev/null
  make_certificates
  make_settings
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON -e 'import(process.argv[1]).then(({ bundle }) => bundle(...process.argv.slice(2)))' \
    "$APP/origin/bundle.ts" "$APP/origin/stand-in-names.ts" "$W/names.cjs"
  start outside --ip "$(address outside)" -v "$HERE/rehearsal:/rehearsal:ro" -v "$W/certs:/certs:ro" -v "$W/names.cjs:/names.cjs:ro" \
    "$NODE" node /rehearsal/outside.mjs
  docker network connect --ip "$(address resolver)" "$RESOLVER_NETWORK" uwu-api-outside
  mkdir "$W/watched"
  (cd "$APP" && cp -r "${WATCHED[@]}" "$W/watched")
  # To the app the site is the Worker of the move, which is given no way to the database: whatever its pages show, our
  # server read. To the Worker that answers by itself the site is itself.
  start_worker ovh "${SITE_NAMES[@]/#/--network-alias=}"
  for name in "${SITE_NAMES[@]}"; do as_itself+=(--add-host "$name:$(address worker)"); done
  start_worker worker "${as_itself[@]}"
  docker network connect uwu_data uwu-api-worker-worker
  "$W/api/keep-settings.sh" "$W/handed"
  "$W/api/install.sh" "${archive[0]}"
  start tunnel --ip "$(address tunnel)" --network-alias "$ORIGIN_NAME" --memory 64m \
    -v "$HERE/rehearsal/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$W/certs:/certs:ro" "$CADDY"
  docker network connect "$PROJECT-door" uwu-api-tunnel
  echo "the scene is set in $W"
}

run() {
  local parts=() part
  for part in "$@"; do parts+=("$HERE/rehearsal/$part.part.mjs"); done
  [ "$#" -gt 0 ] || parts=("$HERE"/rehearsal/*.part.mjs)
  UWU_GATEWAY=$(docker inspect uwu-database-gateway-1 --format '{{.NetworkSettings.Networks.uwu_data.IPAddress}}') \
    NODE_EXTRA_CA_CERTS=$W/certs/ca.pem \
    node --test --test-reporter=spec --test-concurrency=1 "${parts[@]}"
}

down() {
  local label network
  for label in "$MINE" "com.docker.compose.project=$PROJECT"; do
    docker ps --all --quiet --filter "label=$label" | xargs -r docker rm --force > /dev/null
  done
  for network in "$PROJECT-door" "$OUT_NETWORK" "$RESOLVER_NETWORK"; do docker network rm "$network" > /dev/null 2>&1 || true; done
  rm -rf "$W"
}

case ${1:-all} in
  up) up ;;
  run) shift; run "$@" ;;
  down) down ;;
  all) trap down EXIT; up; run ;;
  *) sed -n '2,18s/^# \{0,1\}//p' "$0"; exit 2 ;;
esac
