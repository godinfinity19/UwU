"""Where a run's events go: a log on this server, and the control plane when one is configured.

An event is its run's whole state, so for each run only the newest matters. The sender keeps one event in
hand per run: under a slow or broken link a newer event of the same run replaces the one waiting, and
nothing queues up behind it. That event is sent until the control plane takes it or refuses it for good:
a few tries at once, during which no other run's event takes its place, then later tries on a clock of
its own, so a run that ended while the control plane was away still reaches it once it is back. What the
control plane did not take is said in this service's log, once for each run, and never with the event.
"""

from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import os
import ssl
import threading
import time
import traceback
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Protocol

TIMESTAMP_HEADER = 'x-uwu-timestamp'
SIGNATURE_HEADER = 'x-uwu-signature'
REQUEST_TIMEOUT_SECONDS = 5
RETRY_WAITS_SECONDS = (1, 2, 4, 8)
"""How long to wait before each further try at sending one event."""
LATER_WAITS_SECONDS = (15, 30, 60, 120, 300)
"""Once those tries are spent, how long an event the control plane has not taken waits before each later
try. The last wait repeats: the event is kept until it is taken, refused, or replaced by a newer one."""
LOG = 'events.jsonl'
"""A run's log in its folder: one event a line, the newest last."""
MAX_UNTAKEN = 200
"""How many runs the sender remembers the control plane has not heard. Past it the run untaken longest is
let go, and with it an event of its still kept for a later try; the log says so."""

Post = Callable[[str, bytes, dict[str, str]], int]
"""Send a body to an address and answer the status. 0 means nothing usable answered."""

Outlet = Callable[[str, dict[str, object]], None]
"""Something that hears a run's event: given the run's id and the event."""

Note = Callable[[str], None]
"""Write one line in this service's log."""


class Told(Protocol):
    id: str

    def event(self) -> dict[str, object]: ...


def utc(moment: float | None = None) -> str:
    """A moment as the control plane reads it: UTC, to the millisecond."""
    stamp = datetime.fromtimestamp(time.time() if moment is None else moment, tz=timezone.utc)
    return stamp.isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def sign(secret: str, timestamp: int, body: str) -> str:
    """The signature the control plane checks (`run-signature.ts`): HMAC-SHA256 of `<timestamp>.<body>`."""
    mac = hmac.new(secret.encode('utf-8'), f'{timestamp}.{body}'.encode('utf-8'), hashlib.sha256)
    return f'v1={mac.hexdigest()}'


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args: object, **_kwargs: object) -> None:
        return None


def checked_context() -> ssl.SSLContext:
    """How an HTTPS answer's certificate is checked: against certifi's bundle where the image carries it.

    Python inside the image has no certificate store of its own, so with the default check every report failed
    and none reached the control plane (ISSUES BUG-25); yt-dlp and ffmpeg were already given the bundle. Where
    certifi is not installed, as where the service's core is tested, the system's own store is used.
    """
    try:
        import certifi  # here and not above: the service's core runs where certifi is not installed
    except ImportError:
        return ssl.create_default_context()
    return ssl.create_default_context(cafile=certifi.where())


def build_opener(connections: urllib.request.BaseHandler | None = None) -> urllib.request.OpenerDirector:
    """What sends a report. No proxy from the environment and no redirect followed: a token or a signature goes
    to the address it was written for, and never through the egress gateway. Its HTTPS answers are checked as
    `checked_context` says. `connections` opens them in place of the plain handler, and checks them itself."""
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect(),
                                       connections or urllib.request.HTTPSHandler(context=checked_context()))


_OPENER = build_opener()


def post(url: str, body: bytes, headers: dict[str, str]) -> int:
    request = urllib.request.Request(url, data=body, headers={'content-type': 'application/json', **headers}, method='POST')
    try:
        with _OPENER.open(request, timeout=REQUEST_TIMEOUT_SECONDS) as answer:
            return int(answer.status)
    except urllib.error.HTTPError as error:
        return int(error.code)
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError):
        # An answer nobody can read (a broken status line, an endless header) is no answer. urllib hands those
        # up unwrapped, and one of them would otherwise end the thread that sends every run's events.
        return 0


class EventLog:
    """Every event of every run, one JSON line each, in the run's own folder."""

    def __init__(self, home: Path) -> None:
        self._home = home
        self._lock = threading.Lock()

    def write(self, run_id: str, event: dict[str, object]) -> None:
        line = json.dumps({'at': utc(), 'event': event}, ensure_ascii=False, separators=(',', ':'))
        folder = self._home / 'runs' / run_id
        with self._lock:
            folder.mkdir(parents=True, exist_ok=True)
            with open(folder / LOG, 'a+b') as handle:
                # A crash can leave the log's last line cut, with no line end. This event then starts a line of its
                # own: joined to the cut one, neither could be read, and a run's end would be lost with it.
                if handle.seek(0, os.SEEK_END) > 0:
                    handle.seek(-1, os.SEEK_END)
                    if handle.read(1) != b'\n':
                        handle.write(b'\n')
                handle.write((line + '\n').encode('utf-8'))


class Outlets:
    """Everything that hears about a run, each on its own.

    One that fails never silences the next: a full disk must not stop the control plane hearing. And an
    event is numbered and handed over as one step, so events leave in the order of their numbers and the
    log's last line is the newest report.
    """

    def __init__(self, *outlets: Outlet) -> None:
        self._outlets = outlets
        self._lock = threading.Lock()

    def tell(self, run: Told) -> None:
        with self._lock:
            event = run.event()
            for outlet in self._outlets:
                try:
                    outlet(run.id, event)
                except Exception:  # noqa: BLE001 - whatever one outlet raises, the others still hear
                    traceback.print_exc()


def _refused(status: int) -> bool:
    """The control plane refused the event for good (a wrong signature or address, a report it does not
    take): the same event would be refused again."""
    return 400 <= status < 500 and status not in (408, 429)


def _answered(status: int) -> bool:
    """Whether trying again is pointless: the control plane took the event, or refused it for good."""
    return 200 <= status < 300 or _refused(status)


def _verdict(status: int) -> str:
    """An answer as the log tells it: each refusal by its status, every other answer short of taken as one."""
    return f'refused {status}' if _refused(status) else 'unanswered'


def _line(run_id: str, status: int) -> str:
    """The log's line for an event the control plane did not take: the run and the answer, never the event."""
    if _refused(status):
        return f'run {run_id}: the control plane refused its event ({status}); it is not sent again'
    return f'run {run_id}: its event did not reach the control plane ({status or "no answer"}); it is tried again until it does'


def _later_wait(tries: int) -> float:
    return LATER_WAITS_SECONDS[min(tries, len(LATER_WAITS_SECONDS) - 1)]


def _print(line: str) -> None:
    print(line, flush=True)


@dataclass
class _Untaken:
    """A run whose newest event the control plane has not taken."""

    status: int
    """What it answered last: 0 for nothing usable."""
    event: dict[str, object] | None = None
    """The event kept for a later try. None once it was refused for good, or a newer one replaced it."""
    due: float = 0.0
    tries: int = 0
    """How many later tries the kept event has had."""


class ControlPlane:
    """Signed run events to the control plane: for each run, the newest one first and only."""

    def __init__(
        self,
        url: str,
        secret: str,
        send: Post = post,
        sleep: Callable[[float], None] = time.sleep,
        note: Note = _print,
    ) -> None:
        self._url, self._secret, self._send, self._sleep, self._note = url, secret, send, sleep, note
        self._waiting: dict[str, dict[str, object]] = {}
        """Each run's newest event not yet sent. Runs take turns in the order they last spoke."""
        self._untaken: dict[str, _Untaken] = {}
        """The runs whose newest event the control plane has not taken, the one untaken longest first."""
        self._sending: str | None = None
        self._closed = False
        self._turn = threading.Condition()
        self._thread = threading.Thread(target=self._work, name='control-plane', daemon=True)
        self._thread.start()

    def tell(self, event: dict[str, object]) -> None:
        """Hand over an event. One of the same run still waiting, or kept for a later try, is dropped: this one says all it said."""
        run_id = str(event.get('runId', ''))
        with self._turn:
            self._waiting.pop(run_id, None)
            self._waiting[run_id] = event
            untaken = self._untaken.get(run_id)
            if untaken is not None:
                untaken.event = None
            self._turn.notify_all()

    def hear(self, _run_id: str, event: dict[str, object]) -> None:
        """This sender as an outlet."""
        self.tell(event)

    def settle(self, run_id: str, timeout: float) -> bool:
        """Wait until the control plane has taken a run's newest event. False once it refused that event, or when it
        had not taken it by the time given: the event is still tried after that, on its own clock."""
        deadline = time.monotonic() + timeout
        with self._turn:
            while self._unsettled(run_id):
                left = deadline - time.monotonic()
                if left <= 0:
                    return False
                self._turn.wait(left)
            return run_id not in self._untaken

    def close(self) -> None:
        with self._turn:
            self._closed = True
            self._turn.notify_all()

    def _unsettled(self, run_id: str) -> bool:
        untaken = self._untaken.get(run_id)
        return run_id in self._waiting or self._sending == run_id or (untaken is not None and untaken.event is not None)

    def _out_of_date(self, run_id: str) -> bool:
        with self._turn:
            return run_id in self._waiting or self._closed

    def _deliver(self, run_id: str, event: dict[str, object], waits: tuple[float, ...]) -> int | None:
        """Send one event, again after each wait while it is neither taken nor refused. The last answer, or None
        once a newer event of the same run made this one out of date: it no longer says the truth."""
        body = json.dumps(event, ensure_ascii=False, separators=(',', ':'))
        status = 0
        for wait in (0, *waits):
            if wait:
                self._sleep(wait)
            if self._out_of_date(run_id):
                return None
            timestamp = int(time.time())
            headers = {TIMESTAMP_HEADER: str(timestamp), SIGNATURE_HEADER: sign(self._secret, timestamp, body)}
            status = self._send(self._url, body.encode('utf-8'), headers)
            if _answered(status):
                break
        return status

    def _next(self) -> tuple[str, dict[str, object], bool] | None:
        """The next event to send, once there is one: a newly told one first, then a kept one whose time has
        come; and whether it is a kept one. None once the sender is closed."""
        while not self._closed:
            if self._waiting:
                run_id = next(iter(self._waiting))
                return run_id, self._waiting.pop(run_id), False
            now = time.monotonic()
            kept = [(untaken.due, run_id, untaken.event) for run_id, untaken in self._untaken.items() if untaken.event is not None]
            soonest = min(kept, key=lambda item: item[:2], default=None)
            if soonest is not None and soonest[0] <= now:
                return soonest[1], soonest[2], True
            self._turn.wait(None if soonest is None else soonest[0] - now)
        return None

    def _heard(self, run_id: str, event: dict[str, object], status: int | None) -> list[str]:
        """Keep what the control plane answered about a run's newest event. The lines for the log, if any."""
        if status is None or run_id in self._waiting:
            return []  # a newer event of the run is on its way, and its answer is the one that counts
        if 200 <= status < 300:
            taken_late = self._untaken.pop(run_id, None) is not None
            return [f'run {run_id}: the control plane has taken its newest event'] if taken_late else []
        before = self._untaken.get(run_id)
        lines = [] if before is not None and _verdict(before.status) == _verdict(status) else [_line(run_id, status)]
        untaken = before if before is not None else self._untaken.setdefault(run_id, _Untaken(status))
        untaken.tries = untaken.tries + 1 if untaken.event is event else 0
        untaken.status, untaken.event = status, None if _refused(status) else event
        untaken.due = time.monotonic() + _later_wait(untaken.tries)
        return lines + self._let_go()

    def _let_go(self) -> list[str]:
        """Forget the runs untaken longest, past the bound. An event of theirs kept for a later try is not tried again."""
        lines = []
        while len(self._untaken) > MAX_UNTAKEN:
            run_id = next(iter(self._untaken))
            if self._untaken.pop(run_id).event is not None:
                lines.append(f'run {run_id}: its event is let go untold; {MAX_UNTAKEN} other runs wait for the control plane')
        return lines

    def _send_one(self, run_id: str, event: dict[str, object], kept: bool) -> int | None:
        try:
            return self._deliver(run_id, event, () if kept else RETRY_WAITS_SECONDS)
        except Exception:  # noqa: BLE001 - nothing a link does may end the one thread that sends
            traceback.print_exc()
            return 0  # nothing usable answered: the event is kept for a later try

    def _write(self, lines: list[str]) -> None:
        for line in lines:
            try:
                self._note(line)
            except Exception:  # noqa: BLE001 - a log that cannot be written never stops the sending
                traceback.print_exc()

    def _work(self) -> None:
        while True:
            with self._turn:
                picked = self._next()
                if picked is None:
                    return
                run_id, event, kept = picked
                self._sending = run_id
            try:
                status = self._send_one(run_id, event, kept)
                with self._turn:
                    lines = self._heard(run_id, event, status)
                self._write(lines)  # before the run is settled: whoever waits on it finds the log already written
            finally:
                with self._turn:
                    self._sending = None
                    self._turn.notify_all()
