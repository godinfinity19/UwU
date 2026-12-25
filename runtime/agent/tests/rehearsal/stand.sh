#!/bin/sh
# Stands the product's side up on this host (`door.py`) before the document's own command asks for it: under the names
# the document gives it, with a certificate the host trusts. It stands again after a reboot, and then the host is looked
# at once more (`look.sh`), which says on the console what it found: nobody may be able to sign in here.
#
# USAGE  sh stand.sh <a name>...
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
TRUSTED=/usr/local/share/ca-certificates/uwu-rehearsal.crt

names=
for name in "$@"; do names="$names,DNS:$name"; done
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj "/CN=$1" -addext "subjectAltName=${names#,}" \
  -keyout "$HERE/door.key" -out "$TRUSTED" 2>/dev/null
update-ca-certificates >/dev/null
echo "127.0.0.1 $*" >> /etc/hosts

cat > /etc/systemd/system/uwu-rehearsal-door.service <<UNIT
[Unit]
Description=The product's side of a rehearsal
Before=uwu-agent.service

[Service]
ExecStart=/usr/bin/python3 $HERE/door.py $TRUSTED $HERE/door.key

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/uwu-rehearsal-look.service <<UNIT
[Unit]
Description=What a reboot left of a rehearsal
After=uwu-agent.service uwu-rehearsal-door.service docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/bash $HERE/look.sh first_boot still_runs
StandardOutput=journal+console

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --quiet uwu-rehearsal-look.service
systemctl enable --quiet --now uwu-rehearsal-door.service
