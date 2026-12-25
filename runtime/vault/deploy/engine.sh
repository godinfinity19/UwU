#!/usr/bin/env bash
# Which container is the n8n at an address, and the Docker networks it stands on. Nothing else of its settings is shown.
#
#   sudo ./engine.sh <its public host, for example n8n-zero.uwumat9.com>
set -euo pipefail
host=${1:?its public host}

serves() { # <container>: whether its own settings name that host as n8n's address
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" \
    | grep -Eq "^(N8N_HOST|N8N_WEBHOOK_URL|WEBHOOK_URL|N8N_EDITOR_BASE_URL)=(https://)?${host//./\\.}/?$"
}

found=()
while read -r name; do
  if serves "$name"; then found+=("$name"); fi
done < <(docker ps --format '{{.Names}}')
[ "${#found[@]}" -eq 1 ] || { echo "${#found[@]} running containers say they serve $host, and one is expected: ${found[*]:-none}" >&2; exit 1; }

echo "container: ${found[0]}"
docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println "network:  " $name}}{{end}}' "${found[0]}" | grep .
