#!/bin/sh
# Stands the product's door up on this host (`door.py`), under the address the document names and a certificate the host
# trusts, before the document's own command asks for it. It stands again after a reboot.
#
# USAGE  sh stand.sh <the door's name>
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
TRUSTED=/usr/local/share/ca-certificates/uwu-rehearsal.crt

openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj "/CN=$1" -addext "subjectAltName=DNS:$1" \
  -keyout "$HERE/door.key" -out "$TRUSTED" 2>/dev/null
update-ca-certificates >/dev/null
echo "127.0.0.1 $1" >> /etc/hosts
cat > /etc/systemd/system/uwu-rehearsal-door.service <<UNIT
[Unit]
Description=The product's side of a rehearsal
Before=uwu-agent.service

[Service]
ExecStart=/usr/bin/python3 $HERE/door.py $TRUSTED $HERE/door.key

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --quiet --now uwu-rehearsal-door.service
