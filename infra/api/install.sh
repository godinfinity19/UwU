#!/usr/bin/env bash
# Puts a release of the app on this server and swaps to it. The new container starts beside the one that runs, where
# nobody can reach it, and is put at the door only once it answers as its release with the database behind it; then the
# old one is asked to stop. When it does not answer so, or this script is ended before that (Ctrl-C, a line that drops),
# it is taken away again and nothing else has changed.
#
# It takes away only what it made: a release older than the one before this, the container that stopped at the swap
# before this one with its log, and a new container that was refused, whose log is kept in refused.log.
#
#   sudo ./install.sh <uwu-app-<commit>.tar.gz>   as the Deploy workflow leaves it, with its .sha256 beside it
#   sudo ./install.sh --back                      to the release before this one
#   sudo ./install.sh --again                     this one once more, for settings that changed
set -euo pipefail
umask 022
. "$(dirname "$0")/lib.sh"
[ "$#" -eq 1 ] || { echo 'usage: ./install.sh <archive> | --back | --again' >&2; exit 2; }
[ -s "$H/settings.env" ] || stop "settings.env is missing: copy settings.env.example and read it through"
mkdir -p "$RELEASES"
exec 9> "$H/.lock"
flock -n 9 || stop "another install is running"

current() { sed -n 's/^UWU_RELEASE=//p' "$H/release.env" 2>/dev/null || true; }
previous() { cat "$H/previous" 2>/dev/null || true; }
# every file as it was packed; a file more is a page's of the release before (keep_older_files)
is_whole() { (cd "$1" && sha256sum --check --strict --quiet SHA256SUMS); }

# Lays the archive out in a folder of its own, which it prints: named by its commit and by the archive, since two builds
# of one commit are not the same.
unpack() {
  local archive=$1 laid=$RELEASES/.unpacking release commit
  (cd "$(dirname "$archive")" && sha256sum --check --strict --quiet "$(basename "$archive").sha256") >&2 || stop "$archive is not what was packed"
  rm -rf "$laid"; mkdir "$laid"
  tar -xzf "$archive" -C "$laid" --no-same-owner --no-same-permissions
  commit=$(cat "$laid/COMMIT")
  [[ $commit =~ ^[0-9a-f]{40}$ ]] || stop "the release names no commit"
  is_whole "$laid" >&2 || stop "the release is not whole"
  release=$RELEASES/$commit-$(head -c 8 "$archive.sha256")
  # here already: what runs may stand on that folder, so it is left alone
  if [ -d "$release" ]; then rm -rf "$laid"; else mv "$laid" "$release"; fi
  echo "$release"
}

# A page opened before the swap still asks for the files of its own release.
keep_older_files() {
  local from=$1 to=$2 file
  [ -d "$from" ] && [ "$from" != "$to" ] || return 0
  sed -n 's/^[0-9a-f]\{64\}  \(\.next\/static\/.*\)$/\1/p' "$from/SHA256SUMS" | while IFS= read -r file; do
    [ -e "$to/$file" ] || install -D -m 0644 "$from/$file" "$to/$file"
  done
}

# Waits until the container answers as the release it was started with. Says why in `unsound` when it does not: here and
# not in a shell of its own, which would keep the traps below waiting until it is done.
is_sound() {
  local container=$1 release=$2 state answer wanted
  for _ in $(seq 90); do
    state=$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}}' "$container")
    case $state in 'running starting 0') sleep 1 ;; *) break ;; esac
  done
  unsound="it is $state"
  [ "$state" = 'running healthy 0' ] || return 1
  answer=$(docker exec "$container" uwu-health --say)
  for wanted in "\"commit\":\"$(cat "$release/COMMIT")\"" '"servedBy":"ovh"' '"databaseAnswers":true'; do
    unsound="it does not say $wanted: $answer"
    [[ $answer == *"$wanted"* ]] || return 1
  done
}

# Docker's commands in a session of their own: Ctrl-C and a line that drops reach this script, which ends by its own
# traps, and never one of them in the middle.
docker() { setsid --wait docker "$@"; }

# whoever typed may be gone by now, and what is said to nobody must not end the script
say() { echo "$*" 2> /dev/null || true; }

# The network of the app's door: the tunnel's connector stands on it and finds the app there. It has no way out.
make_door() {
  case $(docker network inspect --format '{{.Internal}}' "$UWU_DOOR_NETWORK" 2> /dev/null || true) in
    true) ;;
    '') docker network create --internal "$UWU_DOOR_NETWORK" > /dev/null ;;
    *) stop "the network $UWU_DOOR_NETWORK has a way out, and the app's door must have none" ;;
  esac
}

before=''  # the containers that ran when the swap began, an id a line
# the one that was not there, running or not
newcomer() { compose ps --all --quiet uwu-app | grep -vxF "${before:-none}" || true; }

# What ends the script before the new one is accepted takes it away. Docker is asked which one it is: the end can come
# while it is being made.
take_away() {
  local new
  trap '' HUP INT TERM
  new=$(newcomer)
  [ -z "$new" ] || docker rm --force "$new" > /dev/null || echo "the new container is still there: docker rm --force $new" >&2
}

refuse() {
  local new=$1
  install -m 0600 /dev/null "$H/refused.log"
  docker logs "$new" > "$H/refused.log" 2>&1 || true
  tail -n 15 "$H/refused.log" >&2
  stop "the release was not taken: $unsound. ${before:+The one before it runs on, untouched.}"
}

# From here on nothing interrupts: with both at the door and nobody left to ask the old one to stop, both would serve
# until somebody looks. Docker keeps a container on the networks it was put on, over its restarts too.
accept() {
  local new=$1 release=$2
  trap '' HUP INT TERM PIPE
  docker network connect --alias uwu-app --alias "$UWU_PROJECT-front" "$UWU_DOOR_NETWORK" "$new" \
    || stop "the release was not taken: it could not be put at the door"
  if [ "$release" != "$(current)" ]; then current > "$H/previous"; fi
  echo "UWU_RELEASE=$release" > "$H/release.env"
  trap - EXIT
  [ -n "$before" ] || return 0
  say "the new one answers; the old one finishes what it has, five minutes at the most"
  # it stays as it stopped, for its log, until the next swap
  # shellcheck disable=SC2086 # an id a word
  docker stop $before > /dev/null || stop "the new one serves, and so does the old one still: docker stop" $before
}

swap() {
  local release=$1 new
  is_whole "$release" || stop "$release is not whole: it is not started"
  "$H/hand-settings.sh"
  export UWU_RELEASE=$release
  make_door
  quietly compose rm --force uwu-app  # the ones that have stopped, which would be started again beside the new one
  before=$(compose ps --quiet uwu-app)
  trap take_away EXIT
  trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM
  # the image is made here the first time, and when its number in compose.yaml changes
  quietly compose up --detach --no-recreate --scale "uwu-app=$(($(wc -w <<< "$before") + 1))" uwu-app || true
  new=$(newcomer)
  [ -n "$new" ] || stop "the release was not taken: no container was made"
  is_sound "$new" "$release" || refuse "$new"
  accept "$new" "$release"
}

# a release's folder by its name, as unpack gives it; whatever else lies there is somebody's
forget_older() {
  local folder
  for folder in "$RELEASES"/*; do
    [[ ${folder##*/} =~ ^[0-9a-f]{40}-[0-9a-f]{8}$ ]] || continue
    case $folder in "$(current)" | "$(previous)") ;; *) rm -rf "$folder" ;; esac
  done
}

# The door lets in only what was signed within the last minute, so a clock that is off shuts everybody out. It does not bar
# the way back.
check_clock() {
  local why="the app's door lets in only what was signed within the last minute, and this machine's clock"
  case $(timedatectl show --property=NTPSynchronized --value 2> /dev/null || true) in
    yes) return 0 ;;
    no) [ "$1" = --back ] || stop "$why is not in step: timedatectl set-ntp true, and once more when it is" ;;
  esac
  say "$why may not be in step: see timedatectl" >&2
}

# what needs one of them says so only when somebody asks for it
name_unsealed() {
  local name unsealed=()
  for name in $(names); do [ -s "$UWU_SEALED_DIR/$name" ] || unsealed+=("$name"); done
  [ "${#unsealed[@]}" -eq 0 ] || say "without a value here, which is right only for what the Worker has none of either: ${unsealed[*]}" >&2
}

# /run is empty after a restart of the machine, and Docker starts the app again by itself: without its unit it would
# find no settings.
warn_of_restart() {
  local unit
  unit=uwu-app-settings@$(systemd-escape --path "$H").service
  ! systemctl is-enabled --quiet "$unit" 2> /dev/null || return 0
  say "NOT READY FOR A RESTART of this machine: cp '$H/units/uwu-app-settings@.service' /etc/systemd/system/ && systemctl enable '$unit'" >&2
}

check_clock "$1"
case $1 in
  --back) release=$(previous); [ -d "$release" ] || stop "there is no release before this one" ;;
  --again) release=$(current); [ -d "$release" ] || stop "there is no release here yet" ;;
  *) release=$(unpack "$1"); keep_older_files "$(current)" "$release" ;;
esac
swap "$release"
forget_older
say "the app is $(cat "$release/COMMIT")"
name_unsealed
warn_of_restart
