#!/usr/bin/env python3
"""The product's side of a rehearsal, on the host itself: the program under its digest, the agent's door, and a registry
of private images.

The first two who ask for the program get half of it and then nothing, as when the product goes down in the middle. The
door lets in whoever asks, offers the first release that is there (`release.py`) and has not ended, and writes down
each ask without its token. It looks at no signature, which `tests/contract/enrollment` holds both sides to; what it is
for is that the real program is brought, asks and is heard. While a file named `busy` is here it offers a release once
and then says not yet, as the product does when a customer's work begins in between. The registry gives an image to
nobody who does not sign in, and to nobody at all while a file named `registry-down` is here.
"""

import base64
import http.server
import json
import pathlib
import shutil
import ssl
import sys
import time

HERE = pathlib.Path(__file__).parent
GIVEN = json.loads((HERE / "given.json").read_text())
RELEASES = HERE / "releases"
BLOBS = HERE / "images/blobs/sha256"
REGISTRY_DOWN = HERE / "registry-down"
BUSY = HERE / "busy"
ASKED = HERE / "program-asked"
HALVES = 2
HALF_WAITS_S = 15
GENERATION = 1


def answer(ask: dict) -> dict:
    held = {"v": 1, "answer": "held", "generation": GENERATION}
    if ask["ask"] == "report":
        (RELEASES / f"{ask['release']}.ended").write_text(ask["ended"])
    if ask["ask"] == "newest":
        for issued in sorted(RELEASES.glob("*.json")):
            if issued.with_suffix(".ended").exists():
                continue
            offered = issued.with_suffix(".offered")
            if BUSY.exists() and offered.exists():
                return {"v": 1, "answer": "later"}
            offered.touch()
            return held | {"answer": "release", "release": int(issued.stem)} | json.loads(issued.read_text())
    return held


def signs_in(authorization: str) -> bool:
    reader = GIVEN["reader"]
    basic = base64.b64encode(f"{reader['user']}:{reader['token']}".encode()).decode()
    return authorization == f"Basic {basic}"


def count_ask() -> int:
    """How often the program was asked for, now included: on the disk, since the power may go in between."""
    with ASKED.open("a") as asked:
        print("asked", file=asked)
    return len(ASKED.read_text().splitlines())


class Door(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path.startswith("/v2/"):
            self.image()
            return
        program = HERE / pathlib.PurePosixPath(self.path).name
        served = self.path.startswith("/agent/uwu-agent-") and program.is_file()
        if served and count_ask() <= HALVES:
            self.half(program.read_bytes())
            return
        self.send(200 if served else 404, program if served else b"")
        say(brought=program.name, served=served)

    do_HEAD = do_GET

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["content-length"]))
        ask = json.loads(body)
        self.send(200, json.dumps(answer(ask), separators=(",", ":")).encode())
        say(**{name: value for name, value in ask.items() if name not in ("v", "token", "key")})

    def half(self, program: bytes) -> None:
        self.send_response(200)
        self.send_header("content-length", str(len(program)))
        self.end_headers()
        self.wfile.write(program[: len(program) // 2])
        self.wfile.flush()
        say(brought="half")
        time.sleep(HALF_WAITS_S)
        self.close_connection = True

    def image(self) -> None:
        """What a registry answers, `/v2/<name>/manifests/<digest>` and `/v2/<name>/blobs/<digest>`."""
        if REGISTRY_DOWN.exists():
            self.send(503, b"")
            return
        if not signs_in(self.headers.get("authorization", "")):
            self.send(401, b"", {"www-authenticate": 'Basic realm="uwu-rehearsal"'})
            return
        _, _, digest = self.path.rpartition("sha256:")
        blob = BLOBS / pathlib.PurePosixPath(digest).name
        if not blob.is_file():
            self.send(200 if self.path == "/v2/" else 404, b"")
            return
        is_manifest = "/manifests/" in self.path
        kind = json.loads(blob.read_text())["mediaType"] if is_manifest else "application/octet-stream"
        self.send(200, blob, {"content-type": kind, "docker-content-digest": f"sha256:{digest}"})

    def send(self, status: int, body: bytes | pathlib.Path, headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("content-length", str(len(body) if isinstance(body, bytes) else body.stat().st_size))
        self.end_headers()
        if self.command == "HEAD":
            return
        if isinstance(body, bytes):
            self.wfile.write(body)
            return
        with body.open("rb") as file:
            shutil.copyfileobj(file, self.wfile)

    def log_message(self, *_: object) -> None:
        pass


def say(**heard: object) -> None:
    print(json.dumps(heard), flush=True)


def main() -> None:
    RELEASES.mkdir(exist_ok=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 443), Door)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(sys.argv[1], sys.argv[2])
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
