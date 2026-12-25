#!/usr/bin/env bash
# Takes the folder open-settings.sh made, once: seals each value to this machine and removes the folder. Nothing is taken
# unless every file in it is a setting of the app's. Names are printed, never a value.
#
#   sudo ./keep-settings.sh <folder>
set -euo pipefail
umask 077
. "$(dirname "$0")/lib.sh"
[ "$#" -eq 1 ] || { echo 'usage: ./keep-settings.sh <folder>' >&2; exit 2; }
from=$1
[ -d "$from" ] && [ ! -L "$from" ] || stop "$from is not a folder"
mapfile -t given < <(ls -A "$from")
[ "${#given[@]}" -gt 0 ] || stop "$from is empty"
for name in "${given[@]}"; do
  grep -qxF -- "$name" "$H/settings.names" || stop "$name is no setting of the app's (settings.names): nothing was taken"
  [ -f "$from/$name" ] && [ ! -L "$from/$name" ] && [ -s "$from/$name" ] || stop "$name holds no value: nothing was taken"
done

install -d -m 0700 "$SEALED"
for name in "${given[@]}"; do
  systemd-creds encrypt --quiet --name="$name" "$from/$name" "$SEALED/$name.new"
  # read back while the open one is still there
  systemd-creds decrypt --quiet --name="$name" "$SEALED/$name.new" - | cmp -s - "$from/$name" \
    || stop "$name did not come back as it was sealed: $from is still whole"
  mv "$SEALED/$name.new" "$SEALED/$name"
done
rm -r "$from"
echo "sealed: ${given[*]}"
for name in $(names); do
  case " ${given[*]} " in *" $name "*) ;; *) [ ! -e "$SEALED/$name" ] || echo "kept from before: $name" ;; esac
done
