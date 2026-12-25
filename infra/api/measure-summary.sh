#!/usr/bin/env bash
# What the summary's cache would save here (README.md, "The summary's cache"): asked in the app's container, by the
# release that runs, with the cache's address whether or not settings.env turns it on.
#
#   sudo ./measure-summary.sh [rounds]
set -euo pipefail
. "$(dirname "$0")/lib.sh"
[ "$#" -le 1 ] || { echo 'usage: ./measure-summary.sh [rounds]' >&2; exit 2; }
release=$(current)
[ -n "$release" ] || stop "there is no release here yet"
export UWU_RELEASE=$release  # compose.yaml asks for it
compose exec -T -e STATUS_CACHE_URL=redis://uwu@redis:6379 uwu-app node /release/measure-summary.cjs "$@"
