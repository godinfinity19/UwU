#!/usr/bin/env bash
# Rehearse a server's first boot (ADR-208): the files of `contract/first-boot/prepared.json`, as the product writes
# them, and the script among them run by `sh` the way its unit runs it, from its beginning until it has come to its end
# once, against the program `npm run agent:build` left in `app/public/agent/`. By hand, after a change to the script or
# the program. It needs that program, curl, openssl, python3 and unshare, says which of them it lacks, and asks nothing
# of a network.
#
# Everything it writes lands in private mounts of its own (a user and mount namespace), and the script finds only the
# programs named here, so nothing of this machine changes. apt, dpkg and systemd only write down what they were asked:
# `rehearsal/run.sh` is the same boot on a real systemd, with the real packages.
#
# USAGE  npm run runtime:test:first-boot
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
SERVED=$HERE/../../../app/public/agent

if [ "${1:-}" != inside ]; then
  for needed in curl openssl python3 unshare; do
    command -v "$needed" > /dev/null || { echo "first-boot.sh needs $needed" >&2; exit 1; }
  done
  [ -s "$SERVED/programs.json" ] || { echo 'first-boot.sh needs the program: npm --prefix app run agent:build' >&2; exit 1; }
  # nobody else's files or network are in reach from here on; this machine has to let its user make such a namespace
  exec unshare --user --map-root-user --mount --net bash "$0" inside
fi

SERVED=$(cd "$SERVED" && pwd)
WORK=$(mktemp -d)
READY=/etc/uwu-agent/ready
SPOILED=/var/lib/apt/lists/spoiled
# the namespace's own loopback, brought up without iproute2
python3 -c 'import fcntl, socket, struct; fcntl.ioctl(socket.socket(), 0x8914, struct.pack("16sh", b"lo", 1))'
# what a boot writes to, empty and private for each
PLACES=(/run /usr/local/bin /usr/local/sbin /etc/containerd /etc/systemd/system /etc/polkit-1 /etc/sysusers.d
  /etc/uwu-agent /var/lib)
trap 'kill "${SERVER:-}" 2>/dev/null || true; umount "${PLACES[@]}" 2>/dev/null || true; rm -rf "$WORK"' EXIT

DIGEST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[0])' "$SERVED/programs.json")
# the document taken apart as cloud-init does: its files under a folder of their own, and its two commands for sh
python3 - "$HERE/contract/first-boot/prepared.json" "$DIGEST" "$WORK" "${PLACES[@]}" <<'PY'
import json, pathlib, sys
fixture = json.load(open(sys.argv[1]))
told = fixture["document"].removeprefix("#cloud-config\n").replace(fixture["given"]["program"], sys.argv[2])
document = json.loads(told)
work, places = pathlib.Path(sys.argv[3]), sys.argv[4:]
for file in document["write_files"]:
    if not any(file["path"].startswith(f"{place}/") for place in places):
        sys.exit(f"{file['path']} would land on this machine: name its folder in PLACES")
    path = work / "written" / file["path"].lstrip("/")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(file["content"])
    path.chmod(int(file["permissions"], 8))
for name in ("bootcmd", "runcmd"):
    [command] = document[name]
    (work / name).write_text(command + "\n")
PY
HOST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["given"]["door"].removeprefix("https://"))' "$HERE/contract/first-boot/prepared.json")

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$HOST" -addext "subjectAltName=DNS:$HOST" \
  -keyout "$WORK/key" -out "$WORK/cert" 2>/dev/null
# an /etc of its own, since this machine may lack a folder a mount below needs; what it may not read stays behind
cp -r /etc "$WORK/etc" 2>/dev/null || true
mount --bind "$WORK/etc" /etc
mkdir -p /etc/containerd /etc/polkit-1 /etc/sysusers.d /etc/uwu-agent
printf '127.0.0.1 localhost %s\n' "$HOST" > /etc/hosts
# what a provider may have given out by then: two passwords and an account that has none, beside two that are locked
printf '%s:20000:0:99999:7:::\n' 'root:$y$j9T$x$y' 'daemon:*' 'ubuntu:!' 'admin:$6$x$y' 'guest:' > /etc/shadow

# What the script finds: six programs as they are, and stand-ins that write down what they were asked, and whether the
# host was said to be ready by then. Each fails as often as a case says, or is where the power goes. dpkg and apt take
# what a cut left half done as Ubuntu's own do, which `rehearsal/packages.sh` asks: a package unpacked `ahead` of what it
# needs waits until apt mends that, and one to come `again` until apt is told so by its name. dpkg says 1 for such a
# package and 2 for a lock that another holds. apt keeps no list in an update that is told of no source.
STAND_INS=(mount dpkg apt-get systemctl systemd-sysusers passwd sync)
mkdir "$WORK/bin"
for name in curl install sed sha256sum touch; do ln -s "$(PATH=/usr/bin:/bin command -v "$name")" "$WORK/bin/$name"; done
for name in "${STAND_INS[@]}"; do
  cat > "$WORK/bin/$name" <<SH_IN
#!/bin/sh
said="$name \$*"
[ ! -e $READY ] || said="\$said, once ready"
echo "\$said" >> "$WORK/asked"
read -r half < "$WORK/half"
read -r left < "$WORK/$name.fails"
case \$left in
  0) ;;
  cut) echo 0 > "$WORK/$name.fails"; kill -9 "\$PPID" ;;
  *) echo "\$((left - 1))" > "$WORK/$name.fails"; [ $name != dpkg ] || exit 2; exit 100 ;;
esac
case "$name \$half: \$*" in
  dpkg\ a*) exit 1 ;;
  apt-get*--fix-broken*) half=\${half#ahead}; echo \$half > "$WORK/half"; [ -z "\$half" ] || exit 100 ;;
  apt-get\ again:*'--reinstall docker.io '*) echo > "$WORK/half" ;;
  apt-get\ a*install*) exit 100 ;;
  apt-get*SourceList=/dev/null*SourceParts=/dev/null\ update) /bin/rm -f "$SPOILED" ;;
esac
SH_IN
  chmod +x "$WORK/bin/$name"
done
cat > "$WORK/bin/dpkg-query" <<SH_IN
#!/bin/sh
read -r half < "$WORK/half"
case \$half in *again) echo 'reinstreq docker.io' ;; esac
echo 'ok curl'
SH_IN
chmod +x "$WORK/bin/dpkg-query"

# The product's side: what is under a path, after as many failures as a case asks for.
serve() {
  python3 - "$WORK" "$1" "$2" <<'PY' &
import http.server, pathlib, ssl, sys
work, folder, failures = sys.argv[1], pathlib.Path(sys.argv[2]), int(sys.argv[3])
class Answer(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        global failures
        file = folder / pathlib.PurePosixPath(self.path).name
        served = self.path.startswith("/agent/") and file.is_file()
        # the last failure hangs up half way, the one before is a file not there yet, the others a product that is down
        status = 503 if failures > 2 else 404 if failures == 2 or not served else 200
        body = file.read_bytes() if status == 200 else b"no"
        self.send_response(status)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body[: len(body) // 2] if failures == 1 else body)
        failures -= 1
    def log_message(self, *_): pass
server = http.server.HTTPServer(("127.0.0.1", 443), Answer)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(f"{work}/cert", f"{work}/key")
server.socket = context.wrap_socket(server.socket, server_side=True)
open(f"{work}/ready", "w").close()
server.serve_forever()
PY
  SERVER=$!
  until [ -e "$WORK/ready" ]; do kill -0 "$SERVER"; sleep 0.05; done
}

fail() { cat "$WORK/said" >&2; echo "FAILED: $1" >&2; exit 1; }

# as the host runs a command of the document; that one was killed is said by what it asked, not by this shell
on_host() { env -i PATH="$WORK/bin" CURL_CA_BUNDLE="$WORK/cert" /bin/sh "$1" >> "$WORK/said" 2>&1; } 2>/dev/null

# The host as a first boot that came to its end leaves it: Docker started, then the program and its files, and all of it
# on the disk before anything says so, which is said before the agent starts. By then no password works.
is_ready() {
  tail -n 9 "$WORK/asked" | diff - <(printf '%s\n' 'systemctl enable --now docker.service' \
    'systemd-sysusers /etc/sysusers.d/uwu-agent.conf' 'systemctl daemon-reload' 'systemctl enable uwu-agent.service' \
    'passwd --lock root' 'passwd --lock admin' 'passwd --lock guest' 'sync ' 'systemctl start uwu-agent.service, once ready') || fail "$1"
  echo "$DIGEST  /usr/local/bin/uwu-agent" | sha256sum --check --quiet || fail "$1"
  for unit in uwu-agent.service uwu-install@.service uwu-component@.service; do
    diff "$HERE/../deploy/$unit" "/etc/systemd/system/$unit" || fail "$1"
  done
  diff "$HERE/../deploy/50-uwu-agent.rules" /etc/polkit-1/rules.d/50-uwu-agent.rules || fail "$1"
  diff "$HERE/../deploy/uwu-agent.sysusers" /etc/sysusers.d/uwu-agent.conf || fail "$1"
  [ "$(stat -c '%a %U' /usr/local/bin/uwu-agent)" = '755 root' ] || fail "$1"
}

# A host that must not look prepared: no program, no unit, nothing that says it is ready, and nobody asked to start one.
is_bare() {
  for trace in /usr/local/bin/uwu-agent /etc/systemd/system/uwu-agent.service "$READY"; do
    if [ -e "$trace" ]; then fail "$1: $trace is there"; fi
  done
  if grep uwu-agent "$WORK/asked"; then fail "$1: it was asked for"; fi
}

# A power cut may spoil the archive's lists, which apt would find bad at every try: they go with the first that fails.
is_ready_without_what_was_spoiled() {
  is_ready "$1"
  [ ! -e "$SPOILED" ] || fail "$1: $SPOILED is there"
  grep -qx 'apt-get clean' "$WORK/asked" || fail "$1: the packages it brought were kept"
}

# What another has apt fetch is as that one left it.
is_ready_with_all_it_had() {
  is_ready "$1"
  [ -e "$SPOILED" ] || fail "$1: its lists were taken away"
  if grep -qx 'apt-get clean' "$WORK/asked"; then fail "$1: so were its packages"; fi
}

# Every boot waits for the disk and shuts SSH until the host is ready, and is asked nothing after it.
waits_and_shuts_until_ready() {
  : > "$WORK/asked"
  # cloud-init goes on whatever it answers, and one case has every systemctl fail
  on_host "$WORK/bootcmd" || true
  if [ -e "$READY" ]; then echo -n; else
    printf '%s\n' 'mount -o remount,sync /' 'systemctl mask --now ssh.socket ssh.service'
  fi | diff - "$WORK/asked" || fail "$1"
}

# boot <what it shows> <is_ready|is_bare|is_ready_without_what_was_spoiled|is_ready_with_all_it_had> <tries>
#      [served=<folder>] [product=N] [half=<ahead|again>] [<stand-in>=N]
# where N is how often each fails before it works, or `cut` for the power that goes while it works
boot() {
  local served=$SERVED product=0 half='' tries=0 name told
  rm -f "$WORK/asked" "$WORK/ready" "$WORK/said"
  for name in "${STAND_INS[@]}"; do echo 0 > "$WORK/$name.fails"; done
  for told in "${@:4}"; do
    case $told in served=* | product=* | half=*) local "${told?}" ;; esac
  done
  echo "$half" > "$WORK/half"
  # before the mounts, which may hide this machine's own python3
  serve "$served" "$product"
  for place in "${PLACES[@]}"; do mount -t tmpfs tmpfs "$place"; done
  waits_and_shuts_until_ready "$1"
  cp -r "$WORK/written/." /
  mkdir -p "$(dirname "$SPOILED")" && touch "$SPOILED"
  for told in "${@:4}"; do
    case $told in served=* | product=* | half=*) ;; *) echo "${told#*=}" > "$WORK/${told%%=*}.fails" ;; esac
  done
  : > "$WORK/asked"
  until on_host /usr/local/sbin/uwu-first-boot; do
    tries=$((tries + 1))
    [ "$tries" -lt "$3" ] || break
  done
  kill "$SERVER"; wait "$SERVER" 2>/dev/null || true
  "$2" "$1"
  # each try begins by letting go of the disk, and there were as many as were needed
  [ "$(grep -c '^mount -o remount,async /' "$WORK/asked")" = "$3" ] || fail "$1: not $3 tries"
  waits_and_shuts_until_ready "$1"
  umount "${PLACES[@]}"
  echo "ok  $1"
}

boot 'the packages come, then the program, known by its digest, and it is started' is_ready 1
boot 'a product that is down, then does not serve it yet, then hangs up half way, is asked again' is_ready 4 product=3
boot 'an archive that is down is asked again, with nothing kept that a cut may have spoiled' \
  is_ready_without_what_was_spoiled 2 apt-get=1
boot 'a lock of apt that another holds is waited for, with nothing of its own taken away' is_ready_with_all_it_had 2 apt-get=2
boot 'a lock of dpkg that another holds is waited for' is_ready 3 dpkg=2
boot 'it is, whatever the other is in the middle of' is_ready 3 dpkg=2 half=ahead
boot 'a package the power was cut in is brought again, by its name' is_ready 1 half=again
boot 'a package unpacked before what it needs is given that first' is_ready 1 half=ahead
boot 'a package that is both is ended all the same' is_ready 1 half='ahead again'
boot 'a Docker that does not start at first is started again' is_ready 2 systemctl=1
for name in "${STAND_INS[@]}"; do
  boot "a power cut while $name works is gone on from" is_ready 2 "$name=cut"
done
boot 'a host whose packages never come is left with no agent' is_bare 3 apt-get=99
boot 'a host whose Docker never starts is left with no agent' is_bare 3 systemctl=99
mkdir "$WORK/other"
cp "$SERVED/uwu-agent-$DIGEST" "$WORK/other/"
printf 'x' >> "$WORK/other/uwu-agent-$DIGEST"
boot 'a program that is not the one the order named is not run' is_bare 3 served="$WORK/other"
