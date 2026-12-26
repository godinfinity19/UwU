#!/usr/bin/env bash
# What a power cut leaves of the packages a first boot brings: each state made by hand in a container of Ubuntu's own,
# and then the script's packages step, with the real dpkg and apt, tried as often as its unit would. `first-boot.sh`
# plays both with stand-ins, and `run.sh` meets whichever of these its one cut happens to leave. By hand, after a change
# to that step; it needs Docker, python3 and Ubuntu's archive, and about four minutes.
#
# USAGE  bash runtime/agent/tests/rehearsal/packages.sh [<state>...]
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
HOST=uwu-agent-trial-packages
STATES=(nothing ahead again both dependency begun over-itself library spoiled locked working listing)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"; docker image rm "$HOST" >/dev/null 2>&1 || true' EXIT

# the step as the product writes it, from its own document
python3 - "$HERE/../contract/first-boot/prepared.json" > "$WORK/step" <<'PY'
import json, sys
document = json.loads(json.load(open(sys.argv[1]))["document"].removeprefix("#cloud-config\n"))
[script] = [file["content"] for file in document["write_files"] if file["path"].endswith("/uwu-first-boot")]
begins, ends = script.index("export DEBIAN_FRONTEND"), script.index("systemctl enable --now docker.service")
print("set -ex\n" + script[begins:ends])
PY

# every archive the step brings lies there already, as it does when the power goes; no service of theirs is started
docker build --quiet --tag "$HOST" - >/dev/null <<'DOCKERFILE'
FROM ubuntu:24.04
RUN printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d && chmod +x /usr/sbin/policy-rc.d \
 && apt-get --quiet update && apt-get --yes --no-install-recommends --download-only install \
      apparmor ca-certificates curl docker-compose-v2 docker.io polkitd
DOCKERFILE

cat > "$WORK/state" <<'SH'
#!/bin/bash
export DEBIAN_FRONTEND=noninteractive
cd /var/cache/apt/archives
unpack() { dpkg --unpack "$@" >/dev/null 2>&1 || true; }
# dpkg's own word for a package at the moment of the cut
says() { sed -i "/^Package: $1\$/,/^\$/ s/^Status: .*/Status: install $2/" /var/lib/dpkg/status; }
zeros() { local file; for file in "$@"; do head -c "$(stat -c %s "$file")" /dev/zero > /tmp/zeros; cp /tmp/zeros "$file"; done; }
# hold <a lock>... as another program does for as long as it works, which is until it is killed
hold() {
  perl -e 'use Fcntl; my $all = pack "s s l! l! i", F_WRLCK, 0, 0, 0, 0; for (@ARGV) {
    open my $lock, ">", $_; fcntl $lock, F_SETLK, $all or die; push @held, $lock } open my $told, ">", "/tmp/held"; sleep' "$@" &
  until [ -e /tmp/held ]; do sleep 0.1; done
}
hold_dpkg() { hold /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock; }
case $1 in
  nothing) ;;
  # a package on the disk before what it needs, in the order apt gives them to dpkg
  ahead) unpack docker.io_*.deb ;;
  # all of it is there, and dpkg had not yet taken back that it must come again
  again) unpack runc_*.deb containerd_*.deb iptables_*.deb docker.io_*.deb; says docker.io 'reinstreq unpacked' ;;
  both) unpack docker.io_*.deb; says docker.io 'reinstreq unpacked' ;;
  dependency) unpack runc_*.deb containerd_*.deb; says containerd 'reinstreq unpacked' ;;
  begun) unpack runc_*.deb containerd_*.deb; says containerd 'reinstreq half-installed'
    sed -i '/^Package: containerd$/,/^$/ { /^Version: /d }' /var/lib/dpkg/status; rm /usr/bin/containerd ;;
  # a cut while one of these was being mended
  over-itself) apt-get --yes --no-install-recommends install docker.io >/dev/null 2>&1
    says docker.io 'reinstreq half-installed'; rm /usr/bin/dockerd ;;
  # a newer curl over the release's own, before the library that has to be of the same version
  library) apt-get --yes --no-install-recommends install curl=8.5.0-2ubuntu10 libcurl4t64=8.5.0-2ubuntu10 >/dev/null 2>&1
    apt-get download curl >/dev/null 2>&1; unpack curl_*.deb ;;
  spoiled) unpack docker.io_*.deb; zeros containerd_*.deb /var/lib/apt/lists/*Packages* ;;
  # another's work, about to begin, in the middle of a package or of the lists, as Ubuntu's own is in a server's first
  # minutes: it is waited for with nothing of its own taken away
  locked) hold_dpkg ;;
  working) unpack docker.io_*.deb; hold_dpkg ;;
  listing) echo half > /var/lib/apt/lists/partial/another_Packages; hold /var/lib/apt/lists/lock ;;
  *) echo "packages.sh: $1 is no state of it" >&2; exit 2 ;;
esac
# each by its name and the very file it is, the lock among them
lists() { find /var/lib/apt/lists -printf '%P %i\n' | sort; }
had=$(lists)
for try in 1 2 3; do
  if sh -s < /step > /tmp/said 2>&1; then
    [ -z "$(dpkg --audit)" ] && dockerd --version >/dev/null && containerd --version >/dev/null && docker compose version >/dev/null &&
      echo "ok  $1, at try $try" && exit
    break
  fi
  # the other works through two tries, and has ended before the third
  case $1 in locked | working | listing) [ "$(lists)" = "$had" ] || break; [ "$try" = 1 ] || kill $! ;; esac
done
tail -n 5 /tmp/said; dpkg --audit; echo "FAILED: $1"; exit 1
SH

failed=0
for state in "${@:-${STATES[@]}}"; do
  docker run --rm --volume "$WORK/step:/step:ro" --volume "$WORK/state:/state:ro" "$HOST" bash /state "$state" || failed=1
done
exit "$failed"
