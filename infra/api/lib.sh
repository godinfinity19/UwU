# Read by the scripts beside it: where the releases and the settings live, and how the container is spoken to.
H=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RELEASES=$H/releases

stop() { echo "$*" >&2; exit 1; }

# What this install goes by, here and in compose.yaml. These are the first install's; another one on the same server
# stands in a folder of its own with a names.env (names.env.example). The shell of whoever types is never asked: the
# next run, `--back` and the unit after a restart of the machine have to find what the first run made.
UWU_PROJECT=uwu-app
UWU_DATA_NETWORK=uwu_data
UWU_DOOR_NETWORK=uwu_app_door                # install.sh makes it; the tunnel's connector joins it
UWU_OUT_NETWORK=uwu_app_out
UWU_SEALED_DIR=/etc/uwu-secrets              # sealed to this machine, beside the other programs' values
UWU_OPENED_DIR=/run/uwu-app/settings         # the same, open, in memory (compose.yaml mounts it)
UWU_STACK_SECRETS=/opt/uwu/data/secrets.env  # what the database stack made for whoever may ask it
UWU_CGROUP_PARENT=                           # a ceiling shared with other containers; the first has only its own

# All of them, or no names.env: one that was left out or misspelled would be the first install's.
read_names() {
  local named=(UWU_PROJECT UWU_DATA_NETWORK UWU_DOOR_NETWORK UWU_OUT_NETWORK UWU_SEALED_DIR UWU_OPENED_DIR UWU_STACK_SECRETS)
  local line name
  unset "${named[@]}" UWU_CGROUP_PARENT
  while IFS= read -r line || [ -n "$line" ]; do
    case $line in '' | '#'*) continue ;; esac
    [[ $line =~ ^(UWU_[A-Z_]+)=([A-Za-z0-9/._-]*)$ && " ${named[*]} UWU_CGROUP_PARENT " == *" ${BASH_REMATCH[1]} "* ]] \
      || stop "names.env: this names nothing of an install's: $line"
    printf -v "${BASH_REMATCH[1]}" %s "${BASH_REMATCH[2]}"
  done < "$H/names.env"
  for name in "${named[@]}"; do [ -n "${!name:-}" ] || stop "names.env leaves out $name"; done
  [ -n "${UWU_CGROUP_PARENT+said}" ] || stop "names.env leaves out UWU_CGROUP_PARENT: nothing after the = when it has no ceiling"
}
[ ! -e "$H/names.env" ] || read_names
# for compose.yaml
export UWU_PROJECT UWU_DATA_NETWORK UWU_OUT_NETWORK UWU_OPENED_DIR UWU_CGROUP_PARENT

APP_USER=10002  # the Dockerfile's

# without this a failure inside $( ) goes by unseen
shopt -s inherit_errexit

names() { grep -E '^[A-Z]' "$H/settings.names"; }
is_setting() { names | grep -qxF -- "$1"; }
# a setting as it was sealed to this machine, or none; one that is there and cannot be opened stops us
held() { [ ! -s "$UWU_SEALED_DIR/$1" ] || systemd-creds decrypt --quiet --name="$1" "$UWU_SEALED_DIR/$1" -; }
# a value the stack made for itself, by its name
of_stack() { sed -n "s/^$1=//p" "$UWU_STACK_SECRETS"; }
# says nothing unless it fails, and then its last words
quietly() { local said; said=$("$@" 2>&1) || { printf '%s\n' "$said" | tail -5 >&2; return 1; }; }
# the release that runs, or nothing
current() { sed -n 's/^UWU_RELEASE=//p' "$H/release.env" 2>/dev/null || true; }
compose() { docker compose --project-directory "$H" --project-name "$UWU_PROJECT" "$@"; }
# runs this where the app runs, in the release that runs now: its own programs lie there
in_app() {
  local release; release=$(current)
  [ -n "$release" ] || stop "there is no release here yet"
  UWU_RELEASE=$release compose exec -T uwu-app "$@"  # compose.yaml asks for the name
}
