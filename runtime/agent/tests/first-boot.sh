#!/usr/bin/env bash
# Rehearse a server's first boot (ADR-208): the command in `contract/first-boot/prepared.json`, as the product writes
# it, run by `sh` the way cloud-init runs it, against the program `npm run agent:build` left in `app/public/agent/`.
# By hand, after a change to the command or the program; it needs curl, openssl, python3 and unshare, and no network.
#
# Everything it writes lands in private mounts of its own (a user and mount namespace), so nothing of this machine
# changes. What it cannot show is systemd starting the unit or making its user: both programs here only write down what
# they were asked.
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
trap 'kill "${SERVER:-}" 2>/dev/null || true; rm -rf "$WORK"' EXIT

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
mkdir "$WORK/bin"
for name in systemctl systemd-sysusers; do
  printf '#!/bin/sh\necho "${0##*/} $@" >> "%s/asked"\n' "$WORK" > "$WORK/bin/$name"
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

# boot <what it shows> <folder served> <failures first> <started|not>
boot() {
  rm -f "$WORK/asked" "$WORK/ready"
  # before the mounts, which may hide this machine's own python3
  serve "$2" "$3"
  for place in /run /usr/local/bin /etc/systemd/system /etc/polkit-1 /etc/sysusers.d; do mount -t tmpfs tmpfs "$place"; done
  env -i PATH="$WORK/bin:/usr/sbin:/usr/bin:/sbin:/bin" CURL_CA_BUNDLE="$WORK/cert" sh "$WORK/runcmd" > "$WORK/said" 2>&1 || true
  kill "$SERVER"; wait "$SERVER" 2>/dev/null || true
  if [ "$4" = started ]; then
    printf '%s\n' 'systemd-sysusers /etc/sysusers.d/uwu-agent.conf' 'systemctl daemon-reload' \
      'systemctl enable --now uwu-agent.service' | diff - "$WORK/asked"
    echo "$DIGEST  /usr/local/bin/uwu-agent" | sha256sum --check --quiet
    for unit in uwu-agent.service uwu-install@.service uwu-component@.service; do
      diff "$HERE/../deploy/$unit" "/etc/systemd/system/$unit"
    done
    diff "$HERE/../deploy/50-uwu-agent.rules" /etc/polkit-1/rules.d/50-uwu-agent.rules
    diff "$HERE/../deploy/uwu-agent.sysusers" /etc/sysusers.d/uwu-agent.conf
    [ "$(stat -c '%a %U' /usr/local/bin/uwu-agent)" = '755 root' ]
  else
    for trace in "$WORK/asked" /usr/local/bin/uwu-agent /etc/systemd/system/uwu-agent.service; do
      if [ -e "$trace" ]; then echo "$1: $trace is there" >&2; exit 1; fi
    done
  fi
  for place in /run /usr/local/bin /etc/systemd/system /etc/polkit-1 /etc/sysusers.d; do umount "$place"; done
  echo "ok  $1"
}

boot 'the program is brought, known by its digest, and started' "$SERVED" 0 started
boot 'a product that is down, then not serving it yet, is asked again' "$SERVED" 2 started
mkdir "$WORK/other"
cp "$SERVED/uwu-agent-$DIGEST" "$WORK/other/"
printf 'x' >> "$WORK/other/uwu-agent-$DIGEST"
boot 'a program that is not the one the order named is not run' "$WORK/other" 0 not
