#!/usr/bin/env bash
# A server's first boot, stopped twice in the middle, nine releases, the last with the power cut as it fails, a reboot
# and one more without the agent, with a Docker that fails its first start at both, on a real systemd with cloud-init,
# polkit, Docker and the packages of Ubuntu's archive, in a container made for it: `first-boot.sh` shows what the first
# boot asks for, this shows what comes of it. By hand, after a change to the document, the program, a unit or a
# component's file; it needs Docker, python3, Ubuntu's archive and ghcr.io, five gigabytes of disk and about twenty
# minutes.
#
# Everything it makes is named uwu-agent-trial-* and is taken away at the end, unless KEEP=1 leaves it to be looked at.
# What a container cannot show: AppArmor, which the kernel may lack, what a power cut takes with it that was not on the
# disk yet, and a machine that is really its own; `document.py` writes the same document for one.
#
# USAGE  bash runtime/agent/tests/rehearsal/run.sh
#        with PATIENCE=900 on a machine slower than a server: the seconds a component has to come up (`document.py`)
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
SERVED=$(cd "$HERE/../../../../app/public/agent" && pwd)
HOST=uwu-agent-trial-host
WORK=$(mktemp -d)
IMAGES=${IMAGES:-$WORK/images}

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
      cloud-init dbus lsb-release openssh-server systemd systemd-sysv \
 && systemctl mask getty.target systemd-udevd.service systemd-udev-trigger.service \
 && printf '#!/bin/sh\nexit 0\n' > /usr/sbin/policy-rc.d \
 && printf 'network: {config: disabled}\n' > /etc/cloud/cloud.cfg.d/99-rehearsal.cfg
DOCKERFILE

DIGEST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[0])' "$SERVED/programs.json")
python3 "$HERE/document.py" "$SERVED/uwu-agent-$DIGEST" ${PATIENCE:+"$PATIENCE"} > "$WORK/user-data"
echo 'instance-id: uwu-rehearsal' > "$WORK/meta-data"
# what a provider may tell a server beside our document: an account with a password, and SSH that takes it
cat > "$WORK/vendor-data" <<'VENDOR'
#cloud-config
ssh_pwauth: true
users: [{name: admin, groups: [sudo], lock_passwd: false}]
chpasswd: {expire: false, users: [{name: admin, password: given-out, type: text}]}
VENDOR
sh "$HERE/images.sh" "$IMAGES"

# systemd hands credentials over through mounts that must reach its services, as they do on a machine of its own, and
# the product's names outlive a reboot only by Docker's word, which writes /etc/hosts at every start
docker run --detach --name "$HOST" --hostname "$HOST" --stop-signal SIGRTMIN+3 \
  --add-host dashboard.example.test:127.0.0.1 --add-host registry.example.test:127.0.0.1 \
  --privileged --cgroupns private --tmpfs /run --tmpfs /run/lock \
  --volume uwu-agent-trial-docker:/var/lib/docker --volume uwu-agent-trial-containerd:/var/lib/containerd \
  --volume "$WORK:/var/lib/cloud/seed/nocloud:ro" --volume "$IMAGES:/opt/uwu-rehearsal/images:ro" \
  "$HOST" sh -c 'mount --make-rshared / && exec /sbin/init' >/dev/null

on_host() { docker exec "$HOST" "$@"; }
# waits for <command…> to be so on the host, as long as a slow archive and all its releases may take
until_so() { timeout 5400 sh -c 'until docker exec "$@" >/dev/null 2>&1; do sleep 1; done' - "$HOST" "$@"; }

# Everything on the host stops at once, and it is started again from what is on its disk.
stop_and_start() { docker kill "$HOST" >/dev/null && "$@" && docker start "$HOST" >/dev/null; }

# How many notes dpkg left of what it was doing, which it throws away as it ends and apt goes on over none of.
leaves_dpkg_at_work() { docker cp "$HOST:/var/lib/dpkg/updates" - | tar --list | grep --count '/[0-9]'; }

# What the host found at this boot, once it has looked at everything.
found() {
  local look=uwu-rehearsal-look.service
  until_so sh -c "systemctl is-active $look || systemctl is-failed $look"
  on_host journalctl --output cat --identifier bash \
    "_SYSTEMD_INVOCATION_ID=$(on_host systemctl show --value --property InvocationID "$look")"
  on_host systemctl is-active --quiet "$look"
}

until_so test -e /var/lib/dpkg/info/docker.io.list
echo 'stopped while dpkg is at work, with so many notes of it left:'
stop_and_start leaves_dpkg_at_work
until_so test -s /run/uwu-agent.new
echo 'stopped again while the program is half brought'
stop_and_start true
found

echo 'a release whose engine cannot be started, with the power cut before the agent has tried it to its end'
on_host bash /opt/uwu-rehearsal/look.sh is_cut_short
stop_and_start true
found

echo 'after a reboot where Docker fails its first start, the settings of the engine all zeros as a power cut may leave them'
on_host docker exec uwu-engine-n8n-1 sh -c 'head -c 88 /dev/zero > /home/node/.n8n/config'
# so at the reboot after it too: /run is a new one at each. Docker's own unit starts it again two seconds later
docker exec --interactive "$HOST" sh -c 'mkdir -p "$1" && cat > "$1/uwu-rehearsal.conf"' - \
  /etc/systemd/system/docker.service.d <<'UNIT'
[Service]
ExecStartPre=/bin/sh -c '! mkdir /run/uwu-rehearsal-docker'
UNIT
docker restart "$HOST" >/dev/null
found

echo 'after another, with the agent taken away as the customer whose server it is may do'
on_host systemctl disable --quiet uwu-agent.service
on_host rm /usr/local/bin/uwu-agent /etc/systemd/system/uwu-agent.service
docker restart "$HOST" >/dev/null
found
