#!/usr/bin/env bash
# Opens the app's settings into memory: a file a setting, its bytes the value, for the container's user alone. Run by
# install.sh before a start, and by units/uwu-app-settings@.service when the machine starts, since /run is empty then.
# The database's address and keys, and Redis's password, are read from the stack that made them, so each is written down once.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib.sh"

# replaced whole below, so nothing may lie in it but settings
there=()
[ ! -d "$UWU_OPENED_DIR" ] || mapfile -t there < <(ls -A "$UWU_OPENED_DIR")
for name in "${there[@]}"; do
  case $name in OWN_DATABASE | REDIS_PASSWORD) ;; *) is_setting "$name" || stop "$UWU_OPENED_DIR holds $name, which is no setting: it is left as it is" ;; esac
done

mkdir -p "$(dirname "$UWU_OPENED_DIR")"
new=$(mktemp -d "$UWU_OPENED_DIR.new.XXXXXX")
trap 'rm -rf "$new"' EXIT
# an assignment, so that a value that cannot be opened ends the script here
put() { [ -z "$2" ] || printf %s "$2" > "$new/$1"; }
for name in $(names); do value=$(held "$name"); put "$name" "$value"; done
[ -s "$new/TOKEN_ENCRYPTION_KEY" ] || stop "TOKEN_ENCRYPTION_KEY is not sealed on this machine: run keep-settings.sh first"

[ -r "$UWU_STACK_SECRETS" ] || stop "the database stack has made no keys yet: $UWU_STACK_SECRETS"
anon=$(of_stack ANON_KEY) service=$(of_stack SERVICE_ROLE_KEY)
for key in "$anon" "$service"; do [[ $key =~ ^[A-Za-z0-9._-]+$ ]] || stop "a key in $UWU_STACK_SECRETS is missing or not one"; done
put OWN_DATABASE "{\"url\":\"http://gateway:8000\",\"anonKey\":\"$anon\",\"serviceKey\":\"$service\"}"
put REDIS_PASSWORD "$(of_stack REDIS_PASSWORD)"

chown -R "$APP_USER:$APP_USER" "$new"  # and nobody else's: the umask above
# a container that runs keeps the folder it was started with; the next one finds this
rm -rf "$UWU_OPENED_DIR"
mv "$new" "$UWU_OPENED_DIR"
