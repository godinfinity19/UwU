"""The service's door: twelve addresses, for the engine on the same network and for nobody else.

    GET  /healthz                        is the service up (no key: it says nothing but that)
    POST /v1/runs                        start a run; the same run id again answers the run already known, and another
                                         id under a start key that already began a run is refused (ADR-202). One whose
                                         input names a ready sample (`ready`, a video's id) has it as its whole file at
                                         once, and one this server does not keep is answered 410 {"error":"no-sample"}.
                                         One whose input says its file comes from Google (`export`) has it fetched
                                         (`handover.py`)
    GET  /v1/runs/<id>                   where a run is, asked about by its id or by the key it was started under
    POST /v1/runs/<id>/steps/<stage>     a stepped run's next stage, and the wait its end wakes (ADR-163)
    POST /v1/runs/<id>/abandon           let a stepped run go: its workflow failed
    POST /v1/runs/<id>/cancel            stop a run at a person's word, by its id or its start key
    GET  /v1/files/<id>/<name>           a file an ended run made: `clip-<n>.mp4` or its poster `clip-<n>.jpg`
    GET  /v1/runs/<id>/lent/<name>       a file a run lends while it is worked: a clip's sound `clip-<n>-sound.ogg`,
                                         its lines `clip-<n>-words.json`, a frame of it `clip-<n>-frame.jpg` (ADR-166),
                                         a chunk of an owner's file to hear `hear-<n>.mp3` (ADR-173)
    POST /v1/runs/<id>/hand/<name>       what a stepped run's workflow hands it while it is worked, the body the file
                                         itself: a clip's painted thumbnail scene `clip-<n>-scene` (ADR-167), or what
                                         a chunk was heard as, `heard-<n>`, a JSON object (ADR-173)
    POST /v1/runs/<id>/ask               have this service send a lent sound or frame to the model's gateway and answer
                                         with what came back, so neither passes through the engine (`asking.py`)
    POST /v1/intake/<id>?offset=&total=  one stretch of a run's owner file, the body the bytes themselves (ADR-173)
    GET  /v1/intake/<id>                 how much of it has come in: where an upload that was cut goes on
    POST /v1/intake/<id>/wait            the wait its workflow waits at, woken once the file is whole, or with the run's
                                         end when the run ends before that; a run that is over takes neither this nor a
                                         stretch: both are answered 409 {"error":"ended"}, and nothing of them is kept

What this service answers is JSON, but for the files of the two GET addresses before the last, and a body is read
only up to its limit: a file handed up to HANDED_MAX_BYTES, any other body up to MAX_BODY_BYTES. Without the shared key, every GET
and POST but GET /healthz is answered 401 {"error":"unauthorized"}, whatever its address: which addresses exist
is not said either.

What http.server cannot take as a request it answers itself, before any key is read, with its own HTML page: 400
for a request line it cannot read, 505 for HTTP/2 and later, 501 for any method but GET and POST, 414 for a
request line over 64 KiB, and 431 for a header line over 64 KiB or for 100 header lines or more (a line's length
counts its line end, and the blank line that ends the headers counts as one). A request line that names no
version, HTTP/0.9, or one http.server does not take is answered the HTTP/0.9 way, the body alone with no status
line; one over 64 KiB is never read, and its 414 has a status line. A connection that sends a blank line, or
nothing for ten seconds, or comes past MAX_CONNECTIONS, is closed unanswered.
"""

from __future__ import annotations

import hmac
import json
import re
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable
from urllib.parse import parse_qs, urlsplit

from .asking import Send, ask
from .engine import KEY_HEADER, is_waiting_address
from .handover import Handovers, export_of
from .intake import STEP, STRETCH_MAX_BYTES, Intake, out_of_time
from .runs import FINISHED, HANDED_MAX_BYTES, Refused, Runs
from .sending import send_form

MAX_BODY_BYTES = 64 * 1024
MAX_CONNECTIONS = 128
"""Connections served at once. Each takes a thread before any key is checked, so they are counted: a caller
that opens them and says nothing cannot use up the threads a run needs. A video of six hours has thirty-six chunks
asked of the model together, each held for the minutes its answer takes (`asking.py`), so two such runs fit with the
engine's other calls."""
RUN_PATH = re.compile(r'^/v1/runs/([A-Za-z0-9_-]{1,64})$')
STEP_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/steps/([a-z][a-z0-9-]{0,31})')
CANCEL_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/cancel')
ABANDON_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/abandon')
ASK_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/ask')
FILE_PATH = re.compile(r'^/v1/files/([A-Za-z0-9_-]{1,64})/([a-z0-9.-]{1,32})$')
LENT_PATH = re.compile(r'^/v1/runs/([A-Za-z0-9_-]{1,64})/lent/([a-z0-9.-]{1,32})$')
HAND_PATH = re.compile(r'^/v1/runs/([A-Za-z0-9_-]{1,64})/hand/([a-z0-9.-]{1,32})$')
INTAKE_PATH = re.compile(r'/v1/intake/([A-Za-z0-9_-]{1,64})')
INTAKE_WAIT_PATH = re.compile(r'/v1/intake/([A-Za-z0-9_-]{1,64})/wait')
WHOLE_NUMBER = re.compile(r'[0-9]{1,15}')
FILE_TYPES = {'.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.json': 'application/json'}
CHUNK_BYTES = 1024 * 1024
REFUSALS = {
    'bad-request': 400, 'unknown-kind': 400, 'unknown-step': 400, 'not-found': 404,
    'not-stepped': 409, 'out-of-order': 409, 'ended': 409, 'busy': 503, 'unavailable': 503,
    'conflict': 409, 'cut-short': 400, 'no-room': 507, 'already-started': 409, 'no-sample': 410,
}


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = MAX_CONNECTIONS
    """Connections that may arrive at the same moment and wait to be taken: the standard five turns a burst away."""

    def __init__(self, address: tuple[str, int], key: str, runs: Runs, *, intake: Intake | None = None,
                 handovers: Handovers | None = None, send: Send = send_form) -> None:
        super().__init__(address, Handler)
        self.key, self.runs, self.intake, self.send = key, runs, intake, send
        self.handovers = handovers or (Handovers(intake) if intake is not None else None)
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

    def _send_file(self, path: Path | None) -> None:
        """A finished file, sent in pieces: a clip is tens of megabytes and is never held in memory whole."""
        if path is None:
            self._answer(404, {'error': 'not-found'})
            return
        with open(path, 'rb') as file:
            self.send_response(200)
            self.send_header('content-type', FILE_TYPES[path.suffix])
            self.send_header('content-length', str(path.stat().st_size))
            self.send_header('cache-control', 'no-store')
            self.end_headers()
            while chunk := file.read(CHUNK_BYTES):
                self.wfile.write(chunk)

    def _keyed(self) -> bool:
        given = self.headers.get(KEY_HEADER, '')
        if hmac.compare_digest(given.encode('utf-8'), self.server.key.encode('utf-8')):
            return True
        self._answer(401, {'error': 'unauthorized'})
        return False

    def _raw(self, limit: int) -> bytes | None:
        """The request's body as it came, read only once its length is said and within `limit`; None after the
        refusal has been answered."""
        length = self.headers.get('content-length', '')
        if not length.isdigit():
            self._answer(411, {'error': 'length-required'})
            return None
        if int(length) > limit:
            self._answer(413, {'error': 'too-large'})
            return None
        return self.rfile.read(int(length))

    def _body(self) -> object | None:
        """The request's JSON, or None after the refusal has been answered."""
        raw = self._raw(MAX_BODY_BYTES)
        if raw is None:
            return None
        try:
            return json.loads(raw.decode('utf-8'))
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
            self._answer(200, {'ok': True})
            return
        if not self._keyed():
            return
        wanted = FILE_PATH.match(self.path)
        if wanted:
            self._send_file(self.server.runs.finished_file(wanted.group(1), wanted.group(2)))
            return
        lent = LENT_PATH.match(self.path)
        if lent:
            self._send_file(self.server.runs.lent_file(lent.group(1), lent.group(2)))
            return
        taking = INTAKE_PATH.fullmatch(self.path)
        if taking and self.server.intake is not None:
            received = self.server.intake.state(taking.group(1))
            self._answer(200, received.answer()) if received else self._answer(404, {'error': 'not-found'})
            return
        found = RUN_PATH.match(self.path)
        view = self.server.runs.view(found.group(1)) if found else None
        self._answer(200, view) if view else self._answer(404, {'error': 'not-found'})

    def _post(self) -> None:
        if not self._keyed():
            return
        handing = HAND_PATH.fullmatch(self.path)
        if handing:
            self._hand(handing.group(1), handing.group(2))
            return
        address = urlsplit(self.path)
        stretch = INTAKE_PATH.fullmatch(address.path) if self.server.intake is not None else None
        if stretch:
            self._stretch(stretch.group(1), address.query)
            return
        asking = ASK_PATH.fullmatch(address.path)
        if asking:
            self._ask(asking.group(1))
            return
        handle = self._post_route()
        if handle is None:
            self._answer(404, {'error': 'not-found'})
            return
        body = self._body()
        if body is None:
            return
        try:
            status, answer = handle(body)
        except Refused as refusal:
            self._answer(REFUSALS.get(refusal.code, 400), {'error': refusal.code})
            return
        self._answer(status, answer)

    def _post_route(self) -> Callable[[object], tuple[int, dict[str, object]]] | None:
        """What a POST to this address does, or None for an address that is not there."""
        runs = self.server.runs
        if self.path == '/v1/runs':
            return self._start
        step = STEP_PATH.fullmatch(self.path)
        if step:
            return lambda body: self._step(step.group(1), step.group(2), body)
        letting_go = ABANDON_PATH.fullmatch(self.path)
        if letting_go:
            return lambda body: (200, {'runId': runs.abandon(letting_go.group(1)).id, 'abandoned': True})
        stopping = CANCEL_PATH.fullmatch(self.path)
        if stopping:
            return lambda body: self._cancel(stopping.group(1))
        waiting = INTAKE_WAIT_PATH.fullmatch(self.path)
        if waiting and self.server.intake is not None:
            return lambda body: self._wait_for_file(waiting.group(1), body)
        return None

    def _cancel(self, run_id: str) -> tuple[int, dict[str, object]]:
        """Stop a run (`Runs.cancel`): 200 once it has ended, 202 while the work it is at comes to a stop."""
        run = self.server.runs.cancel(run_id)
        if run.status not in FINISHED:
            return 202, {'runId': run.id, 'status': 'stopping'}
        # A run stopped in the line never began the work that lets its owner's file go.
        if self.server.intake is not None:
            self.server.intake.let_go(run.id)
        return 200, {'runId': run.id, 'status': run.status}

    def _hand(self, run_id: str, name: str) -> None:
        """Keep what a stepped run's workflow handed it (`Runs.hand`), the body read whole: its shape is the run's to read."""
        handed = self._raw(HANDED_MAX_BYTES)
        if handed is None:
            return
        try:
            run = self.server.runs.hand(run_id, name, handed)
        except Refused as refusal:
            self._answer(REFUSALS.get(refusal.code, 400), {'error': refusal.code})
            return
        self._answer(200, {'runId': run.id, 'handed': name})

    def _ask(self, run_id: str) -> None:
        """Send what a run lends to the model's gateway for its workflow (`asking.ask`)."""
        body = self._body()
        if body is None:
            return
        try:
            status, answer = ask(self.server.runs, run_id, body, self.server.send)
        except Refused as refusal:
            self._answer(REFUSALS.get(refusal.code, 400), {'error': refusal.code})
            return
        self._answer(status, answer)

    def _stretch(self, run_id: str, query: str) -> None:
        """Take one stretch of a run's owner file (`Intake.receive`): its place and the file's size in the query, said
        once each as whole numbers, and its bytes read from the request as they come, never held whole. The run is
        looked up once, before the first byte; whether it has ended is asked of it again once the last one is in."""
        asked = parse_qs(query, keep_blank_values=True)
        offset, total = asked.get('offset', []), asked.get('total', [])
        length = self.headers.get('content-length', '')
        if not length.isdigit():
            self._answer(411, {'error': 'length-required'})
            return
        if int(length) > STRETCH_MAX_BYTES:
            self._answer(413, {'error': 'too-large'})
            return
        numbers = [*offset, *total]
        if len(offset) != 1 or len(total) != 1 or len(asked) != 2 or not all(WHOLE_NUMBER.fullmatch(n) for n in numbers):
            self._answer(400, {'error': 'bad-request'})
            return
        assert self.server.intake is not None
        ended = self.server.runs.file_end_check(run_id)
        try:
            received = self.server.intake.receive(run_id, int(offset[0]), int(total[0]), self.rfile.read, int(length), ended=ended)
        except Refused as refusal:
            self._answer(REFUSALS.get(refusal.code, 400), {'error': refusal.code})
            return
        self._answer(200, received.answer())

    def _wait_for_file(self, run_id: str, body: object) -> tuple[int, dict[str, object]]:
        """Have the whole file wake the workflow at its wait (`Intake.wait`), and the run's own end too, should the run
        end before the file is whole (`Runs.note_file_wait`).

        A run that is over, or known here with its file out of time, is refused as `ended` with nothing kept: nothing
        would wake that wait, or only a run that has given up on the file. An id nobody knows waits as it always did."""
        assert self.server.intake is not None
        intake, runs = self.server.intake, self.server.runs
        address = body.get('resumeUrl') if isinstance(body, dict) else None
        ended = runs.file_end_check(run_id)
        if is_waiting_address(address) and (ended() or (runs.knows(run_id) and out_of_time(intake.patience(run_id)))):
            raise Refused('ended')
        received = intake.wait(run_id, address)  # it refuses an address that is not the engine's
        if not runs.note_file_wait(run_id, STEP, address) and ended():
            # The run ended while its wait was being kept, as one that fails at its start does while its workflow asks:
            # its end no longer looks there. What was kept for the wait alone goes; a file with bytes goes with its run.
            if received is None:
                intake.let_go(run_id)
            raise Refused('ended')
        return 200, {'runId': run_id, 'waiting': True, **(received.answer() if received else {})}

    def _start(self, body: object) -> tuple[int, dict[str, object]]:
        export = export_of(body.get('input') if isinstance(body, dict) else None)
        if export is not None and self.server.handovers is None:
            raise Refused('bad-request')
        linked = self._link_ready(body)
        try:
            run, new = self.server.runs.accept(body)
        except Exception:
            if linked is not None and self.server.intake is not None and not self.server.runs.knows(linked):
                self.server.intake.let_go(linked)  # unless the same start, sent twice, was taken meanwhile
            raise
        if new and export is not None and self.server.handovers is not None:
            self.server.handovers.begin(run.id, export, self.server.runs.file_end_check(run.id))
        return 202 if new else 200, {'runId': run.id, 'status': run.status, 'stages': run.plan.names()}

    def _link_ready(self, body: object) -> str | None:
        """Give a run about to start the ready sample its input names (`Intake.take_ready`), before the run is taken: a
        sample that is not here then refuses the start, and a run taken finds its file whole. The run's id when it was
        given now; None when none is named, when the run is known already, and when it has a whole file of its own.

        No lock of the registry's is held here: the intake asks it about runs under its own (`Intake.receive`)."""
        asked = body if isinstance(body, dict) else {}
        about, given = asked.get('run'), asked.get('input')
        ready = given.get('ready') if isinstance(about, dict) and isinstance(given, dict) else None
        if ready is None:
            return None
        run_id, intake = about.get('id'), self.server.intake
        if isinstance(run_id, str) and self.server.runs.knows(run_id):
            return None
        if intake is None or not isinstance(run_id, str):
            raise Refused('bad-request')
        return run_id if intake.take_ready(run_id, ready) else None

    def _step(self, run_id: str, step: str, body: object) -> tuple[int, dict[str, object]]:
        asked = body if isinstance(body, dict) else {}
        run, new = self.server.runs.ask_step(run_id, step, asked.get('resumeUrl'), asked.get('try', 1), asked.get('last', True),
                                             asked.get('given'))
        return 202 if new else 200, {'runId': run.id, 'step': step, 'status': run.status}


def serve(port: int, key: str, runs: Runs, ready: Callable[[Server], None] | None = None, *, intake: Intake | None = None,
          send: Send = send_form) -> None:
    server = Server(('0.0.0.0', port), key, runs, intake=intake, send=send)  # noqa: S104 - inside a container with no published port
    if ready:
        ready(server)
    try:
        server.serve_forever()
    finally:
        server.server_close()
