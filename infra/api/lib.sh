# Read by the scripts beside it: where the releases and the settings live, and how the container is spoken to. What a
# rehearsal has to name otherwise can be set from outside (tests/); on the server nothing is.
H=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RELEASES=$H/releases
SEALED=${UWU_SEALED_DIR:-/etc/uwu-secrets}               # sealed to this machine, beside the other programs' values
export UWU_OPENED_DIR=${UWU_OPENED_DIR:-/run/uwu-app/settings}  # the same, open, in memory (compose.yaml mounts it)
STACK_SECRETS=${UWU_STACK_SECRETS:-/opt/uwu/data/secrets.env}   # what the database stack made for whoever may ask it
APP_USER=10002                                           # the Dockerfile's

# without this a failure inside $( ) goes by unseen
shopt -s inherit_errexit

stop() { echo "$*" >&2; exit 1; }
names() { grep -E '^[A-Z]' "$H/settings.names"; }
# a setting from the environment, else sealed to this machine, else none; one that is there and cannot be opened stops us
held() {
  local name=$1
  if [ -n "${!name:-}" ]; then printf %s "${!name}"; return; fi
  [ ! -s "$SEALED/$name" ] || systemd-creds decrypt --quiet --name="$name" "$SEALED/$name" -
}
# a value the stack made for itself, by its name
of_stack() { sed -n "s/^$1=//p" "$STACK_SECRETS"; }
# says nothing unless it fails, and then its last words
quietly() { local said; said=$("$@" 2>&1) || { printf '%s\n' "$said" | tail -5 >&2; return 1; }; }
compose() { docker compose --project-directory "$H" --project-name "${UWU_PROJECT:-uwu-app}" "$@"; }
