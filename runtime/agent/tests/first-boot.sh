#!/usr/bin/env bash
# Rehearse a server's first boot (ADR-208): the command in `contract/first-boot/prepared.json`, as the product writes
# it, run by `sh` the way cloud-init runs it, against the program `npm run agent:build` left in `app/public/agent/`.
# By hand, after a change to the command or the program; it needs curl, openssl, python3 and unshare, and no network.
#
# Everything it writes lands in private mounts of its own (a user and mount namespace), and the command finds only the
# programs named here, so nothing of this machine changes. apt, systemd and the pauses between tries only write down
# what they were asked: `rehearsal/run.sh` is the same boot on a real systemd, with the real packages.
#
# USAGE  bash runtime/agent/tests/first-boot.sh
set -euo pipefail

if [ "${1:-}" != inside ]; then
  exec unshare --user --map-root-user --mount --net bash "$0" inside
fi

HERE=$(cd "$(dirname "$0")" && pwd)
SERVED=$(cd "$HERE/../../../app/public/agent" && pwd)
WORK=$(mktemp -d)
# the namespace's own loopback, brought up without iproute2
python3 -c 'import fcntl, socket, struct; fcntl.ioctl(socket.socket(), 0x8914, struct.pack("16sh", b"lo", 1))'
# what a boot writes to, empty and private for each
PLACES=(/run /usr/local/bin /etc/systemd/system /etc/polkit-1 /etc/sysusers.d)
trap 'kill "${SERVER:-}" 2>/dev/null || true; umount "${PLACES[@]}" 2>/dev/null || true; rm -rf "$WORK"' EXIT

DIGEST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[0])' "$SERVED/programs.json")
python3 - "$HERE/contract/first-boot/prepared.json" "$DIGEST" "$WORK/runcmd" <<'PY'
import json, sys
fixture = json.load(open(sys.argv[1]))
document = json.loads(fixture["document"].removeprefix("#cloud-config\n"))
[command] = document["runcmd"]
# cloud-init's own form: a script for sh, each entry a line of it
open(sys.argv[3], "w").write("#!/bin/sh\n" + command.replace(fixture["given"]["program"], sys.argv[2]) + "\n")
PY
HOST=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["given"]["door"].removeprefix("https://"))' "$HERE/contract/first-boot/prepared.json")

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$HOST" -addext "subjectAltName=DNS:$HOST" \
  -keyout "$WORK/key" -out "$WORK/cert" 2>/dev/null
# an /etc of its own, since this machine may lack a folder a mount below needs; what it may not read stays behind
cp -r /etc "$WORK/etc" 2>/dev/null || true
mount --bind "$WORK/etc" /etc
mkdir -p /etc/polkit-1 /etc/sysusers.d
printf '127.0.0.1 localhost %s\n' "$HOST" > /etc/hosts

# What the command finds: three programs as they are, and stand-ins that write down what they were asked and fail as
# often as a case says.
mkdir "$WORK/bin"
for name in curl install sha256sum; do ln -s "$(PATH=/usr/bin:/bin command -v "$name")" "$WORK/bin/$name"; done
for name in apt-get sync systemctl systemd-sysusers sleep; do
  cat > "$WORK/bin/$name" <<SH
#!/bin/sh
echo "$name \$*" >> "$WORK/asked"
read -r left < "$WORK/$name.fails"
[ "\$left" -eq 0 ] || { echo "\$((left - 1))" > "$WORK/$name.fails"; exit 100; }
SH
  chmod +x "$WORK/bin/$name"
done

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
        # the last failure is a file that is not there yet, the ones before it a product that is down
        status = 503 if failures > 1 else 200 if served and failures <= 0 else 404
        failures -= 1
        body = file.read_bytes() if status == 200 else b"no"
        self.send_response(status)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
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

# The host as a boot that worked leaves it: Docker started, then the program and its files, and all of it on the disk
# before the agent starts.
is_ready() {
  tail -n 6 "$WORK/asked" | diff - <(printf '%s\n' 'systemctl enable --now docker.service' \
    'systemd-sysusers /etc/sysusers.d/uwu-agent.conf' 'systemctl daemon-reload' 'systemctl enable uwu-agent.service' \
    'sync ' 'systemctl start uwu-agent.service') || fail "$1"
  echo "$DIGEST  /usr/local/bin/uwu-agent" | sha256sum --check --quiet || fail "$1"
  for unit in uwu-agent.service uwu-install@.service uwu-component@.service; do
    diff "$HERE/../deploy/$unit" "/etc/systemd/system/$unit" || fail "$1"
  done
  diff "$HERE/../deploy/50-uwu-agent.rules" /etc/polkit-1/rules.d/50-uwu-agent.rules || fail "$1"
  diff "$HERE/../deploy/uwu-agent.sysusers" /etc/sysusers.d/uwu-agent.conf || fail "$1"
  [ "$(stat -c '%a %U' /usr/local/bin/uwu-agent)" = '755 root' ] || fail "$1"
}

# A host that must not look prepared: no program, no unit, and nobody asked to start one.
is_bare() {
  for trace in /usr/local/bin/uwu-agent /etc/systemd/system/uwu-agent.service; do
    if [ -e "$trace" ]; then fail "$1: $trace is there"; fi
  done
  if grep uwu-agent "$WORK/asked"; then fail "$1: it was asked for"; fi
}

# boot <what it shows> <is_ready|is_bare> <tries of the packages> [served=<folder>] [product=N] [apt=N] [systemctl=N]
# where N is how often each fails before it works
boot() {
  local served=$SERVED product=0 apt=0 systemctl=0
  if [ $# -gt 3 ]; then local "${@:4}"; fi
  rm -f "$WORK/asked" "$WORK/ready"
  echo "$apt" > "$WORK/apt-get.fails"
  echo "$systemctl" > "$WORK/systemctl.fails"
  echo 0 | tee "$WORK/sleep.fails" "$WORK/sync.fails" > "$WORK/systemd-sysusers.fails"
  # before the mounts, which may hide this machine's own python3
  serve "$served" "$product"
  for place in "${PLACES[@]}"; do mount -t tmpfs tmpfs "$place"; done
  env -i PATH="$WORK/bin" CURL_CA_BUNDLE="$WORK/cert" /bin/sh "$WORK/runcmd" > "$WORK/said" 2>&1 || true
  kill "$SERVER"; wait "$SERVER" 2>/dev/null || true
  "$2" "$1"
  # each try waits as long as curl would before the same one
  printf 'sleep %s\n' 0 1 2 4 8 16 32 64 128 256 512 600 600 | head -n "$3" | diff - <(grep '^sleep ' "$WORK/asked") || fail "$1"
  umount "${PLACES[@]}"
  echo "ok  $1"
}

boot 'the packages come, then the program, known by its digest, and it is started' is_ready 1
boot 'a product that is down, then not serving it yet, is asked again' is_ready 1 product=2
boot 'an archive that is down, then a lock that is held, are tried again' is_ready 3 apt=2
boot 'a Docker that does not start at first is started again' is_ready 2 systemctl=1
boot 'a host whose packages never come is left with no agent' is_bare 13 apt=99
boot 'a host whose Docker never starts is left with no agent' is_bare 13 systemctl=99
mkdir "$WORK/other"
cp "$SERVED/uwu-agent-$DIGEST" "$WORK/other/"
printf 'x' >> "$WORK/other/uwu-agent-$DIGEST"
boot 'a program that is not the one the order named is not run' is_bare 1 served="$WORK/other"
