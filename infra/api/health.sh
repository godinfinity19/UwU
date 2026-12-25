#!/usr/bin/env bash
# Does the app answer, and is its door open? Asked every few seconds from inside the container, so with bash alone: a
# Node of its own each time would cost more than the app does at rest.
#
# The app is asked where only this container can. The door is knocked on and nothing said: it refuses whoever has no
# passage, and tells each kind of refusal once in ten minutes, which this would use up.
#
# `uwu-health --say` prints the app's own answer, for install.sh.
set -euo pipefail
exec 3<>"/dev/tcp/127.0.0.1/${UWU_APP_PORT:-3000}"
# HTTP/1.0, so the answer comes in one piece and ends with the connection
printf 'GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
answer=$(timeout 8 cat <&3)
exec 4<>"/dev/tcp/127.0.0.1/${UWU_FRONT_PORT:-8080}"
[[ $answer == 'HTTP/1.1 200 '* ]]
[ "${1:-}" != --say ] || printf '%s\n' "${answer#*$'\r\n\r\n'}"
