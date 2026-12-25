#!/usr/bin/env bash
# Asks this server's door from outside, as the site will, before the site is sent here (README.md, "The first time").
# The container holds the key that signs what is asked.
#
#   sudo ./ask-door.sh https://origin.uwumat9.com
set -euo pipefail
. "$(dirname "$0")/lib.sh"
[ "$#" -eq 1 ] || { echo 'usage: ./ask-door.sh https://<the door>' >&2; exit 2; }
in_app node ask-door.cjs "$1"
