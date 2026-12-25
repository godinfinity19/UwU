#!/usr/bin/env bash
# Asks Vault Runtime the way a flow does: from inside the engine's own container, over the engine's network, with the key
# made at install. The captions are made up. The key goes in through standard input: it is no argument and is not shown.
#
#   sudo ./ask.sh <the engine's container> here       what the program does on this server by itself
#   sudo ./ask.sh <the engine's container> company    one call through the company's door, and the same one once more
set -euo pipefail
engine=${1:?the engine\'s container}
part=${2:?here or company}
case $part in here | company) ;; *) echo "here or company, not $part" >&2; exit 2 ;; esac

questions=$(cat "$(dirname "$0")/ask.js")
docker exec -i "$engine" node -e "$questions" "$part" < "${UWU_VAULT_HOME:-/opt/uwu/vault}/secrets/inner.key"
