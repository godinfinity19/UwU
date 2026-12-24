#!/usr/bin/env bash
# A server's first boot on a real systemd, with cloud-init, polkit, Docker and the packages of Ubuntu's archive, in a
# container made for it: `first-boot.sh` shows what the command asks for, this shows what comes of it. By hand, after a
# change to the command, the program or a unit; it needs Docker, python3 and the archive, and about two minutes.
#
# Everything it makes is named uwu-agent-trial-* and is taken away at the end, unless KEEP=1 leaves it to be looked at.
# What a container cannot show: AppArmor, which the kernel may lack, and a machine that is really its own;
# `document.py` writes the same document for one.
#
# USAGE  bash runtime/agent/tests/rehearsal/run.sh
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
SERVED=$(cd "$HERE/../../../../app/public/agent" && pwd)
HOST=uwu-agent-trial-host
WORK=$(mktemp -d)

remove() {
  docker rm --force --volumes "$HOST" >/dev/null 2>&1 || true
  docker volume rm --force uwu-agent-trial-docker uwu-agent-trial-containerd >/dev/null
}
trap 'rm -rf "$WORK"; [ "${KEEP:-}" = 1 ] || { remove; docker image rm "$HOST" >/dev/null 2>&1 || true; }' EXIT
remove

# Only what a server's image has before its first boot, so that whatever else is there at the end was brought by it.
# This machine's devices are not the container's to manage, and Docker's own image forbids packages to start a service.
docker build --quiet --tag "$HOST" - >/dev/null <<'DOCKERFILE'
FROM ubuntu:24.04
RUN apt-get --quiet update && DEBIAN_FRONTEND=noninteractive apt-get --quiet --yes --no-install-recommends install \
      cloud-init dbus lsb-release systemd systemd-sysv \
 && systemctl mask getty.target systemd-udevd.service systemd-udev-trigger.service \
 && printf '#!/bin/sh\nexit 0\n' > /usr/sbin/policy-rc.d \
 && printf 'network: {config: disabled}\n' > /etc/cloud/cloud.cfg.d/99-rehearsal.cfg
DOCKERFILE

DIGEST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[0])' "$SERVED/programs.json")
python3 "$HERE/document.py" "$SERVED/uwu-agent-$DIGEST" > "$WORK/user-data"
echo 'instance-id: uwu-rehearsal' > "$WORK/meta-data"
DOOR=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["given"]["door"].removeprefix("https://"))' "$HERE/../contract/first-boot/prepared.json")

# systemd hands credentials over through mounts that must reach its services, as they do on a machine of its own, and
# the door keeps its name after a reboot only by Docker's word, which writes /etc/hosts at every start
docker run --detach --name "$HOST" --hostname "$HOST" --add-host "$DOOR:127.0.0.1" --stop-signal SIGRTMIN+3 \
  --privileged --cgroupns private --tmpfs /run --tmpfs /run/lock \
  --volume uwu-agent-trial-docker:/var/lib/docker --volume uwu-agent-trial-containerd:/var/lib/containerd \
  --volume "$WORK:/var/lib/cloud/seed/nocloud:ro" "$HOST" sh -c 'mount --make-rshared / && exec /sbin/init' >/dev/null

on_host() { docker exec "$HOST" "$@"; }
# waits for <command…> to be so on the host, as long as a slow archive may take
until_so() { timeout 1200 sh -c 'until docker exec "$@" >/dev/null 2>&1; do sleep 1; done' - "$HOST" "$@"; }

until_so test -e /var/lib/cloud/instance/boot-finished
on_host bash /opt/uwu-rehearsal/look.sh || { on_host tail -n 40 /var/log/cloud-init-output.log; exit 1; }

echo 'after a reboot, which runs no first boot again'
docker restart "$HOST" >/dev/null
until_so systemctl is-active multi-user.target
on_host bash /opt/uwu-rehearsal/look.sh
