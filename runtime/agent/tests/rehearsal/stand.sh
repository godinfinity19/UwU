#!/bin/sh
# Stands the product's side up on this host (`door.py`) before the first boot asks for it: under the names the document
# gives it, with a certificate the host trusts. It stands again after a reboot, and at every boot the host is looked at
# (`look.sh`), which says on the console what it found: nobody may be able to sign in here.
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
Description=What a boot of a rehearsal left
After=uwu-agent.service uwu-rehearsal-door.service docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/bash $HERE/look.sh
StandardOutput=journal+console

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --quiet --now uwu-rehearsal-door.service
# it waits for the first boot to end, which begins once this has ended
systemctl enable --quiet --now --no-block uwu-rehearsal-look.service
