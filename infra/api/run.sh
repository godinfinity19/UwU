#!/bin/sh
# The container's first process. It starts the app, passes a stop on to it, and when the app dies says why in one line:
# a process the system kills cannot say it for itself, and Docker has started the container again before anybody looks.
#
# Being the first, it also leaves the app a process that can be ended from inside the container, which the first one
# never can: that is how the health check ends an app that hangs (health.sh).
set -u
GROUP=${UWU_CGROUP_DIR:-/sys/fs/cgroup}  # what the kernel counts of this container

was_out_of_memory() {
  grep -qs '^oom_kill [1-9]' "$GROUP/memory.events" "$GROUP/memory/memory.oom_control"  # version 2 of its groups, then 1
}

why() {
  case $1 in
    134) echo 'it ended itself, for a full heap if the lines above say so' ;;
    137) if was_out_of_memory; then echo 'the system ended it, since the container had reached its memory limit'
         else echo 'it was killed, and not for its memory: by the health check if a line above says so'; fi ;;
    *) echo 'of an error the lines above tell' ;;
  esac
}

"$@" &
app=$!
trap 'kill -TERM "$app" 2> /dev/null' TERM INT
# a signal ends the wait and not the app, which is waited for until it has gone
while wait "$app"; code=$?; kill -0 "$app" 2> /dev/null; do :; done
[ "$code" -eq 0 ] || echo "uwu-app: ended with code $code: $(why "$code")" >&2
exit "$code"
