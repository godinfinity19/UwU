#!/usr/bin/env bash
# What the summary's cache would save here (README.md, "The summary's cache"): asked in the app's container, by the
# release that runs, with the cache's address whether or not settings.env turns it on.
#
#   sudo ./measure-summary.sh [rounds]
set -euo pipefail
. "$(dirname "$0")/lib.sh"
[ "$#" -le 1 ] || { echo 'usage: ./measure-summary.sh [rounds]' >&2; exit 2; }
in_app env STATUS_CACHE_URL=redis://uwu@redis:6379 node measure-summary.cjs "$@"
