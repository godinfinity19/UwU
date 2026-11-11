"""The service's door: three addresses, for the engine on the same network and for nobody else.

    GET  /healthz          is the service up (no key: it says nothing but that)
    POST /v1/runs          start a run; the same run id again answers the run already known
    GET  /v1/runs/<id>     where a run is

Every answer is JSON. A request without the shared key gets 401 and nothing else; a body is read only up
to its limit; a connection that sends nothing is dropped after ten seconds.
"""

from __future__ import annotations

import hmac
import json
import re
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable

from . import VERSION
from .engine import KEY_HEADER
from .runs import Refused, Runs

MAX_BODY_BYTES = 64 * 1024
MAX_CONNECTIONS = 32
"""Connections served at once. Each takes a thread before any key is checked, so they are counted: a caller
that opens them and says nothing cannot use up the threads a run needs."""
RUN_PATH = re.compile(r'^/v1/runs/([A-Za-z0-9_-]{1,64})$')
REFUSALS = {'bad-request': 400, 'unknown-kind': 400, 'busy': 503, 'unavailable': 503}


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int], key: str, runs: Runs, reports_to: str) -> None:
        super().__init__(address, Handler)
        self.key, self.runs, self.reports_to = key, runs, reports_to
        self._places = threading.BoundedSemaphore(MAX_CONNECTIONS)

    def process_request(self, request: object, client_address: object) -> None:
        if not self._places.acquire(blocking=False):
            self.shutdown_request(request)  # past the limit: closed unanswered
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._places.release()
            raise

    def process_request_thread(self, request: object, client_address: object) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._places.release()


class Handler(BaseHTTPRequestHandler):
    server: Server
    server_version = 'uwu-media'
    sys_version = ''
    timeout = 10

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002 - the base class's name
        # The method, the path and the status: never a header (the key travels in one), and never a raw byte of
        # the request, which could write control characters into the log. A request that could not be read has
        # no method or path yet, and is logged all the same.
        method = getattr(self, 'command', None) or '-'
        path = (getattr(self, 'path', None) or '-').split('?')[0][:80]
        text = f'{method} {path} {str(args[1])[:60] if len(args) > 1 else ""}'
        print(''.join(char if char.isprintable() else '?' for char in text), flush=True)

    def _answer(self, status: int, body: dict[str, object]) -> None:
        data = json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        self.send_response(status)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.send_header('cache-control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def _keyed(self) -> bool:
        given = self.headers.get(KEY_HEADER, '')
        if hmac.compare_digest(given.encode('utf-8'), self.server.key.encode('utf-8')):
            return True
        self._answer(401, {'error': 'unauthorized'})
        return False

    def _body(self) -> object | None:
        """The request's JSON, or None after the refusal has been answered."""
        length = self.headers.get('content-length', '')
        if not length.isdigit():
            self._answer(411, {'error': 'length-required'})
            return None
        if int(length) > MAX_BODY_BYTES:
            self._answer(413, {'error': 'too-large'})
            return None
        try:
            return json.loads(self.rfile.read(int(length)).decode('utf-8'))
        except ValueError:
            self._answer(400, {'error': 'bad-request'})
            return None

    def _guarded(self, handle: Callable[[], None]) -> None:
        """Whatever goes wrong inside is answered, and the answer says nothing of the inside.

        Without this a failure drops the connection: the engine sees no answer and asks again.
        """
        try:
            handle()
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            self._answer(500, {'error': 'unexpected'})

    def do_GET(self) -> None:  # noqa: N802 - the base class's name
        self._guarded(self._get)

    def do_POST(self) -> None:  # noqa: N802 - the base class's name
        self._guarded(self._post)

    def _get(self) -> None:
        if self.path == '/healthz':
            self._answer(200, {'ok': True, 'version': VERSION, 'reports': self.server.reports_to})
            return
        found = RUN_PATH.match(self.path)
        if not found:
            self._answer(404, {'error': 'not-found'})
            return
        if not self._keyed():
            return
        view = self.server.runs.view(found.group(1))
        self._answer(200, view) if view else self._answer(404, {'error': 'not-found'})

    def _post(self) -> None:
        if self.path != '/v1/runs':
            self._answer(404, {'error': 'not-found'})
            return
        if not self._keyed():
            return
        body = self._body()
        if body is None:
            return
        try:
            run, new = self.server.runs.accept(body)
        except Refused as refusal:
            self._answer(REFUSALS.get(refusal.code, 400), {'error': refusal.code})
            return
        self._answer(202 if new else 200, {'runId': run.id, 'status': run.status, 'stages': run.plan.names()})


def serve(port: int, key: str, runs: Runs, reports_to: str, ready: Callable[[Server], None] | None = None) -> None:
    server = Server(('0.0.0.0', port), key, runs, reports_to)  # noqa: S104 - inside a container with no published port
    if ready:
        ready(server)
    try:
        server.serve_forever()
    finally:
        server.server_close()
