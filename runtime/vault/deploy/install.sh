#!/usr/bin/env bash
# Install Vault Runtime beside an n8n engine on a server of your own. Run as root:
#
#   install.sh <the workspace folder, runtime/> [the company's address, https://host] < token
#
# The token is read from standard input, never an argument: paste it when asked, or pipe it in. An empty one keeps the
# token already there, or none, and then only the local function works. It can be run again: the inner key is made once
# and kept, the image is rebuilt from the folder given, and a new token replaces the old without a restart.
#
# Overrides, each with its default: UWU_VAULT_HOME (/opt/uwu/vault), UWU_VAULT_PROJECT (uwu-vault),
# UWU_ENGINE_NETWORK (n8n_default), UWU_VAULT_PORT (8090), UWU_VAULT_IMAGE (compose.yaml's, which names the version).
# One not given on a later run is the one the last run kept in .env; only UWU_VAULT_HOME, which says where that is,
# has to be given every time when it is not the default. An image's name is kept only once somebody gave it.
set -euo pipefail

SOURCE=$(cd "${1:?the workspace folder, runtime/}" && pwd)
COMPANY=${2:-}
HOME_DIR=${UWU_VAULT_HOME:-/opt/uwu/vault}
USER_ID=10002

kept() { # <name>: the value the last .env gave it, or nothing
  if [ -f "$HOME_DIR/.env" ]; then sed -n "s/^$1=//p" "$HOME_DIR/.env" | tail -n 1; fi
}
setting() { # <name> <given> <default>: what was given, else what was kept, else the default
  local value=${2:-$(kept "$1")}
  printf '%s' "${value:-$3}"
}
PROJECT=$(setting UWU_VAULT_PROJECT "${UWU_VAULT_PROJECT:-}" uwu-vault)
NETWORK=$(setting UWU_ENGINE_NETWORK "${UWU_ENGINE_NETWORK:-}" n8n_default)
PORT=$(setting UWU_VAULT_PORT "${UWU_VAULT_PORT:-}" 8090)
IMAGE=$(setting UWU_VAULT_IMAGE "${UWU_VAULT_IMAGE:-}" '')

[ -z "$COMPANY" ] || [[ $COMPANY =~ ^(https://[A-Za-z0-9.-]+(:[0-9]{1,5})?|http://127\.0\.0\.1:[0-9]{1,5})$ ]] \
  || { echo "the company's address is https://host[:port]" >&2; exit 2; }

token=''
if [ -t 0 ]; then
  read -rsp "the consumer's token (empty to keep what is there): " token
  echo
else
  read -r token || true
fi
[ -z "$token" ] || [[ $token =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$ ]] \
  || { echo "that is not a consumer's token: <consumer id>.<secret>" >&2; exit 2; }

umask 077
install -d -m 700 "$HOME_DIR"
install -d -m 500 -o "$USER_ID" -g "$USER_ID" "$HOME_DIR/secrets"

place() { # <file>: standard input becomes that file, readable by the program's user alone, in one step
  cat > "$1.new"
  chown "$USER_ID:$USER_ID" "$1.new"
  chmod 400 "$1.new"
  mv -f "$1.new" "$1"
}
[ -s "$HOME_DIR/secrets/inner.key" ] || openssl rand -hex 32 | place "$HOME_DIR/secrets/inner.key"
[ -z "$token" ] || printf '%s\n' "$token" | place "$HOME_DIR/secrets/token"

COMPANY=${COMPANY:-$(kept UWU_VAULT_COMPANY)}
cp "$SOURCE/vault/deploy/compose.yaml" "$HOME_DIR/compose.yaml"
cat > "$HOME_DIR/.env.new" <<SETTINGS
UWU_VAULT_SOURCE=$SOURCE
UWU_SECRETS_DIR=$HOME_DIR/secrets
UWU_ENGINE_NETWORK=$NETWORK
UWU_VAULT_COMPANY=$COMPANY
UWU_VAULT_PORT=$PORT
UWU_VAULT_PROJECT=$PROJECT
SETTINGS
# a default written here would be read back as a name somebody gave, and new code would be built under the old one
[ -z "$IMAGE" ] || echo "UWU_VAULT_IMAGE=$IMAGE" >> "$HOME_DIR/.env.new"
mv -f "$HOME_DIR/.env.new" "$HOME_DIR/.env"

# from its own folder, so that a compose.override.yaml left beside it is read too
cd "$HOME_DIR"
docker compose --project-name "$PROJECT" up -d --build

for _ in $(seq 1 30); do
  curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" >/dev/null \
  || { echo "it did not come up" >&2; docker compose --project-name "$PROJECT" logs --tail 20 >&2; exit 1; }

cat <<NEXT
Vault Runtime is up. In n8n, import examples/moments.n8n.json, then make a Header Auth credential:
  name   x-uwu-vault-key
  value  the content of $HOME_DIR/secrets/inner.key (read it as root)
The flow calls it at http://uwu-vault:8090/v1/calls.
NEXT
