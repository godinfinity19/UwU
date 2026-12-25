#!/usr/bin/env bash
# Puts a release of the app on this server and swaps to it. The new container starts beside the one that runs, and that
# one is asked to stop only once the new one answers as its release with the database behind it. When it does not, it is
# taken away again and nothing else has changed.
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

# Waits until the container answers as the release it was started with. Prints why when it does not.
is_sound() {
  local container=$1 release=$2 state answer wanted
  for _ in $(seq 90); do
    state=$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}} {{.RestartCount}}' "$container")
    case $state in 'running healthy 0') break ;; 'running starting 0') sleep 1 ;; *) break ;; esac
  done
  [ "$state" = 'running healthy 0' ] || { echo "it is $state"; return 1; }
  answer=$(docker exec "$container" uwu-health --say)
  for wanted in "\"commit\":\"$(cat "$release/COMMIT")\"" '"servedBy":"ovh"' '"databaseAnswers":true'; do
    [[ $answer == *"$wanted"* ]] || { echo "it does not say $wanted: $answer"; return 1; }
  done
}

swap() {
  local release=$1 before now why
  is_whole "$release" || stop "$release is not whole: it is not started"
  "$H/hand-settings.sh"
  export UWU_RELEASE=$release
  quietly compose rm --force uwu-app  # the ones that have stopped, which would be started again beside the new one
  before=$(compose ps --quiet uwu-app)
  # the image is made here the first time, and when its number in compose.yaml changes
  quietly compose up --detach --no-recreate --scale "uwu-app=$(($(wc -w <<< "$before") + 1))" uwu-app || true
  now=$(compose ps --all --quiet uwu-app | grep -vxF "${before:-none}" || true)
  [ -n "$now" ] || stop "the release was not taken: no container was made"
  if ! why=$(is_sound "$now" "$release"); then
    docker logs "$now" > "$H/refused.log" 2>&1 || true
    tail -n 15 "$H/refused.log" >&2
    docker rm --force "$now" > /dev/null
    stop "the release was not taken: $why. ${before:+The one before it runs on, untouched.}"
  fi
  if [ "$release" != "$(current)" ]; then current > "$H/previous"; fi
  echo "UWU_RELEASE=$release" > "$H/release.env"
  [ -z "$before" ] || {
    echo "the new one answers; the old one finishes what it has, five minutes at the most"
    # shellcheck disable=SC2086 # an id a word
    docker stop $before > /dev/null  # and stays as it stopped, for its log, until the next swap
  }
}

# a release's folder by its name, as unpack gives it; whatever else lies there is somebody's
forget_older() {
  local folder
  for folder in "$RELEASES"/*; do
    [[ ${folder##*/} =~ ^[0-9a-f]{40}-[0-9a-f]{8}$ ]] || continue
    case $folder in "$(current)" | "$(previous)") ;; *) rm -rf "$folder" ;; esac
  done
}

# /run is empty after a restart of the machine, and Docker starts the app again by itself: without its unit it would
# find no settings.
warn_of_restart() {
  local unit
  unit=uwu-app-settings@$(systemd-escape --path "$H").service
  ! systemctl is-enabled --quiet "$unit" 2> /dev/null || return 0
  echo "NOT READY FOR A RESTART of this machine: cp '$H/units/uwu-app-settings@.service' /etc/systemd/system/ && systemctl enable '$unit'" >&2
}

case $1 in
  --back) release=$(previous); [ -d "$release" ] || stop "there is no release before this one" ;;
  --again) release=$(current); [ -d "$release" ] || stop "there is no release here yet" ;;
  *) release=$(unpack "$1"); keep_older_files "$(current)" "$release" ;;
esac
swap "$release"
forget_older
echo "the app is $(cat "$release/COMMIT")"
warn_of_restart
