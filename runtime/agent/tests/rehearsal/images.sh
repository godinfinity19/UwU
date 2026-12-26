#!/bin/sh
# Keeps the images a rehearsal's releases run as a registry holds them, for the door to give (`door.py`): two versions of
# n8n, and what is made of the first (`variants.py`). They are too large for a document, so they are brought from where
# everybody finds them, and Docker is left without them again, since the release is what must bring them. A folder that
# already holds them is left as it is.
#
# USAGE  sh images.sh <folder>
set -eu
IMAGE=ghcr.io/n8n-io/n8n
FIRST=2.47.3
# it moves n8n's database on when it first starts, and the one before starts on that no more
LATER=2.49.3

# keeps <version> <folder>, one at a time in Docker, which holds an image twice: as it came, and unpacked
keeps() {
  had=$(docker image ls --quiet "$IMAGE:$1")
  docker pull --quiet "$IMAGE:$1" >/dev/null
  docker save "$IMAGE:$1" | tar --extract --directory "$2"
  mv "$2/index.json" "$2/$1.json"
  [ -n "$had" ] || docker image rm "$IMAGE:$1" >/dev/null
}

if [ ! -e "$1/digests.json" ]; then
  mkdir -p "$1"
  for version in "$FIRST" "$LATER"; do
    [ -e "$1/$version.json" ] || keeps "$version" "$1"
  done
  python3 -B "$(dirname "$0")/variants.py" "$1" "$FIRST" "$LATER"
fi
