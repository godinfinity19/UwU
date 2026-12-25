#!/usr/bin/env bash
# Does the app answer, and is its door open? Asked every few seconds from inside the container, so with bash alone: a
# Node of its own each time would cost more than the app does at rest.
#
# The app is asked where only this container can. The door is knocked on and nothing said: it refuses whoever has no
# passage, and tells each kind of refusal once in ten minutes, which this would use up.
#
# Docker starts a container again when its process ends, never when it only stops answering, so an app that hangs is
# ended here: one that takes a connection and says nothing, for two minutes without a break. The app cannot see that for
# itself, since what stops it stops its timers too. One that takes no connection is starting, or finishing what runs
# after it was asked to stop. A database that is away is part of the answer and ends nothing.
#
# `uwu-health --say` prints the app's own answer, for install.sh.
set -euo pipefail
PID_FILE=${UWU_PID_FILE:-/tmp/uwu-app.pid}  # the app writes its number there (app/origin/main.ts)
SILENT_SINCE=$PID_FILE.silent               # in seconds since the machine started
HANGS_AFTER=120

end_if_it_hangs() {
  local now since pid
  read -r now _ < /proc/uptime
  now=${now%.*}
  since=$(cat "$SILENT_SINCE" 2> /dev/null || echo "$now")
  echo "$since" > "$SILENT_SINCE"
  [ $((now - since)) -ge "$HANGS_AFTER" ] || return 0
  pid=$(cat "$PID_FILE")
  echo "uwu-app: no answer for $((now - since)) seconds: ended, to be started again" > "/proc/$pid/fd/2" || true
  kill -KILL "$pid"
}

exec 3<>"/dev/tcp/127.0.0.1/${UWU_APP_PORT:-3000}"
# HTTP/1.0, so the answer comes in one piece and ends with the connection
printf 'GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
ended=0
answer=$(timeout "${UWU_ANSWER_WITHIN:-8}" cat <&3) || ended=$?
if [ -z "$answer" ]; then end_if_it_hangs; exit 1; fi
rm -f "$SILENT_SINCE"
[ "$ended" -eq 0 ]
exec 4<>"/dev/tcp/127.0.0.1/${UWU_FRONT_PORT:-8080}"
[[ $answer == 'HTTP/1.1 200 '* ]]
[ "${1:-}" != --say ] || printf '%s\n' "${answer#*$'\r\n\r\n'}"
