# Read by the scripts beside it: where the stack lives, its settings, and how it is spoken to.
H=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STACK=${UWU_STACK:-uwu-data}
NETS=${UWU_NETWORKS:-uwu}  # the networks' first word: another one, with a compose.override.yaml that names them so, stands a second stack beside this
load() { set -a; . "$H/settings.env"; . "$H/secrets.env"; set +a; DB_FILES=$(digest pg_hba.conf pg_ident.conf); GATEWAY_FILES=$(digest Caddyfile); export DB_FILES GATEWAY_FILES; }
# a service reads these once, at its start, and compose looks inside no mounted file: their digest, as a label, makes it anew
digest() { local name; for name; do cat "$H/start/$name"; done | sha256sum | cut -d' ' -f1; }
# a secret from outside the stack: from the environment, else sealed to this machine, else none
held() { local name=$1; if [ -n "${!name:-}" ]; then printf %s "${!name}"; elif [ -s "/etc/uwu-secrets/$name" ]; then systemd-creds decrypt --quiet --name="$name" "/etc/uwu-secrets/$name" - 2>/dev/null; fi; }
compose() { docker compose --project-directory "$H" --project-name "$STACK" --env-file "$H/settings.env" --env-file "$H/secrets.env" "$@"; }
gateway() { docker inspect "$STACK-gateway-1" --format '{{(index .NetworkSettings.Networks "'"$NETS"'_data").IPAddress}}'; }
