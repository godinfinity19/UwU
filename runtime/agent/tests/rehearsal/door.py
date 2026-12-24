#!/usr/bin/env python3
"""The product's side of a rehearsal, on the host itself: the program under its digest, and the agent's door.

It lets in whoever asks and writes down each ask without its token. It looks at no signature, which
`tests/contract/enrollment` holds both sides to; what it is for is that the real program is brought, asks and is heard.
"""

import http.server
import json
import pathlib
import ssl
import sys

HERE = pathlib.Path(__file__).parent
GENERATION = 1


def answer(ask: dict) -> dict:
    return {"v": 1, "answer": "held", "generation": GENERATION}


class Door(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        program = HERE / pathlib.PurePosixPath(self.path).name
        served = self.path.startswith("/agent/uwu-agent-") and program.is_file()
        self.send(200 if served else 404, program.read_bytes() if served else b"")
        say(brought=program.name, served=served)

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["content-length"]))
        ask = json.loads(body)
        self.send(200, json.dumps(answer(ask), separators=(",", ":")).encode())
        say(**{name: value for name, value in ask.items() if name not in ("v", "token", "key")})

    def send(self, status: int, body: bytes) -> None:
        self.send_response(status)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_: object) -> None:
        pass


def say(**heard: object) -> None:
    print(json.dumps(heard), flush=True)


def main() -> None:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 443), Door)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(sys.argv[1], sys.argv[2])
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
