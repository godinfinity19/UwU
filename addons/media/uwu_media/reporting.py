"""Where a run's events go: a log on this server, and the control plane when one is configured.

An event is its run's whole state, so for each run only the newest matters. The sender keeps one event in
hand per run: under a slow or broken link a newer event of the same run replaces the one waiting, and
nothing queues up behind it. A run's last event is the one that must arrive, so it is retried, and no
other run's event can take its place.
"""

from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import threading
import time
import traceback
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Protocol

TIMESTAMP_HEADER = 'x-uwu-timestamp'
SIGNATURE_HEADER = 'x-uwu-signature'
REQUEST_TIMEOUT_SECONDS = 5
RETRY_WAITS_SECONDS = (1, 2, 4, 8)
"""How long to wait before each further try at sending one event."""

Post = Callable[[str, bytes, dict[str, str]], int]
"""Send a body to an address and answer the status. 0 means nothing usable answered."""

Outlet = Callable[[str, dict[str, object]], None]
"""Something that hears a run's event: given the run's id and the event."""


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


# No proxy from the environment and no redirect followed: a token or a signature goes to the address it was
# written for, and never through the egress gateway.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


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
            with open(folder / 'events.jsonl', 'a', encoding='utf-8') as handle:
                handle.write(line + '\n')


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


def _answered(status: int) -> bool:
    """Whether trying again is pointless: the control plane took the event, or refused it for good."""
    return 200 <= status < 300 or (400 <= status < 500 and status not in (408, 429))


class ControlPlane:
    """Signed run events to the control plane: for each run, the newest one first and only."""

    def __init__(self, url: str, secret: str, send: Post = post, sleep: Callable[[float], None] = time.sleep) -> None:
        self._url, self._secret, self._send, self._sleep = url, secret, send, sleep
        self._waiting: dict[str, dict[str, object]] = {}
        """Each run's newest event not yet sent. Runs take turns in the order they last spoke."""
        self._sending = False
        self._closed = False
        self._turn = threading.Condition()
        self._thread = threading.Thread(target=self._work, name='control-plane', daemon=True)
        self._thread.start()

    def tell(self, event: dict[str, object]) -> None:
        """Hand over an event. One of the same run that was still waiting is dropped: this one says all it said."""
        run_id = str(event.get('runId', ''))
        with self._turn:
            self._waiting.pop(run_id, None)
            self._waiting[run_id] = event
            self._turn.notify_all()

    def hear(self, _run_id: str, event: dict[str, object]) -> None:
        """This sender as an outlet."""
        self.tell(event)

    def settle(self, timeout: float) -> bool:
        """Wait until nothing is waiting or being sent. For a run's last event."""
        deadline = time.monotonic() + timeout
        with self._turn:
            while self._waiting or self._sending:
                left = deadline - time.monotonic()
                if left <= 0:
                    return False
                self._turn.wait(left)
            return True

    def close(self) -> None:
        with self._turn:
            self._closed = True
            self._turn.notify_all()

    def _out_of_date(self, run_id: str) -> bool:
        with self._turn:
            return run_id in self._waiting or self._closed

    def _deliver(self, run_id: str, event: dict[str, object]) -> None:
        body = json.dumps(event, ensure_ascii=False, separators=(',', ':'))
        for wait in (0, *RETRY_WAITS_SECONDS):
            if wait:
                self._sleep(wait)
            if self._out_of_date(run_id):
                return  # a newer event of this same run is waiting: this one no longer says the truth
            timestamp = int(time.time())
            headers = {TIMESTAMP_HEADER: str(timestamp), SIGNATURE_HEADER: sign(self._secret, timestamp, body)}
            if _answered(self._send(self._url, body.encode('utf-8'), headers)):
                return

    def _work(self) -> None:
        while True:
            with self._turn:
                while not self._waiting and not self._closed:
                    self._turn.wait()
                if self._closed:
                    return
                run_id = next(iter(self._waiting))
                event = self._waiting.pop(run_id)
                self._sending = True
            try:
                self._deliver(run_id, event)
            except Exception:  # noqa: BLE001 - nothing a link does may end the one thread that sends
                traceback.print_exc()
            finally:
                with self._turn:
                    self._sending = False
                    self._turn.notify_all()
