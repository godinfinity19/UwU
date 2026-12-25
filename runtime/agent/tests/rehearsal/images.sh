#!/bin/sh
# Keeps the image a rehearsal's releases run as a registry holds it, for the door to give (`door.py`), with two more made
# of it (`variants.py`): it is too large for a document, so it is brought from where everybody finds it, and Docker is
# left without it again, since the release is what must bring it. A folder that already holds them is left as it is.
#
# USAGE  sh images.sh <folder>
set -eu
IMAGE=ghcr.io/n8n-io/n8n:2.47.3

if [ ! -e "$1/index.json" ]; then
  had=$(docker image ls --quiet "$IMAGE")
  docker pull --quiet "$IMAGE" >/dev/null
  mkdir -p "$1"
  docker save "$IMAGE" | tar --extract --directory "$1"
  [ -n "$had" ] || docker image rm "$IMAGE" >/dev/null
fi
[ -e "$1/variants.json" ] || python3 -B "$(dirname "$0")/variants.py" "$1"
