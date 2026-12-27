"""One POST to the model's gateway, as a whole or not at all: what carries a lent file and the run's pass.

The address it is sent to carries the pass in the run's input, so it is never in what comes back or in a log: an ask
that got nothing says why in one word of `CAUSES`, with the class of the fault for the log.
"""

from __future__ import annotations

import functools
import http.client
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
from typing import NamedTuple
from urllib.parse import urlsplit

from . import VERSION
from .reporting import build_opener, checked_context
from .runs import HANDED_MAX_BYTES

ASK_SECONDS = 290
"""The whole of one ask, ten seconds under the workflow's own wait for the node that asks, so it is told and not cut."""
LONGEST_URL = 2000
CONNECT_SECONDS = 10
"""The most one address of a name is given to take the connection, so that a dead one leaves time for the next."""
CAUSES = ('refused', 'unknown-host', 'tls', 'timeout', 'cut', 'too-long', 'other')


class Answer(NamedTuple):
    """What came back: a status and a body, or status 0 with `cause` (one of `CAUSES`) and the fault's class.
    `reached` is False when no connection was made, so nothing of the request arrived; `retry_after` is the seconds
    the answer asks to be left alone, 0 where it names none."""

    status: int
    body: bytes
    cause: str = ''
    fault: str = ''
    reached: bool = True
    retry_after: float = 0


def is_https_address(url: object) -> bool:
    """Whether a pass may be sent there: https alone, so it goes to no address in the clear."""
    if not (isinstance(url, str) and len(url) <= LONGEST_URL and url.isascii() and url.isprintable() and ' ' not in url):
        return False
    try:
        parts = urlsplit(url)
        return parts.scheme == 'https' and bool(parts.hostname) and '@' not in parts.netloc and parts.port != 0
    except ValueError:
        return False


class _Bound:
    """A time for a whole request: when it is over, the request's sockets are shut, which ends any wait on them. A
    socket's own timeout is for one wait alone, and an answer that drips would never reach it."""

    def __init__(self, seconds: float) -> None:
        self.over = False
        self.reached = False
        self._until = time.monotonic() + seconds
        self._sockets: list[socket.socket] = []
        self._lock = threading.Lock()
        self._timer = threading.Timer(seconds, self._end)
        self._timer.daemon = True

    def __enter__(self) -> '_Bound':
        self._timer.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._timer.cancel()

    def left(self) -> float:
        return self._until - time.monotonic()

    def dial(self, address: tuple[str, int], timeout: float, source: object = None) -> socket.socket:
        """`socket.create_connection` within this bound: there, every address of a name gets the whole timeout."""
        found = socket.getaddrinfo(*address, type=socket.SOCK_STREAM)
        failure: OSError = OSError('the name has no address')
        for tried, (family, kind, protocol, _, to) in enumerate(found):
            seconds = min(CONNECT_SECONDS, self.left() / (len(found) - tried))
            if seconds <= 0:
                raise TimeoutError('no time left to connect')
            dialled = socket.socket(family, kind, protocol)
            try:
                self.hold(dialled).settimeout(seconds)
                dialled.connect(to)
                dialled.settimeout(timeout)
                return dialled
            except OSError as error:
                dialled.close()
                failure = error
        raise failure

    def hold(self, held: socket.socket) -> socket.socket:
        with self._lock:
            self._sockets.append(held)
            if self.over:
                self._shut(held)
        return held

    def _end(self) -> None:
        with self._lock:
            self.over = True
            for held in self._sockets:
                self._shut(held)

    @staticmethod
    def _shut(held: socket.socket) -> None:
        try:
            held.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass  # closed already


class _Held:
    """A connection that shows its socket to the bound, the plain one while TLS is agreed and the one it then uses."""

    def __init__(self, *args: object, bound: _Bound, **kwargs: object) -> None:
        super().__init__(*args, **kwargs)
        self._bound = bound
        self._create_connection = bound.dial

    def connect(self) -> None:
        super().connect()
        self._bound.hold(self.sock)
        self._bound.reached = True  # past TLS too: from here on the request may arrive


class _Plain(_Held, http.client.HTTPConnection):
    pass


class _Sealed(_Held, http.client.HTTPSConnection):
    pass


class _Bounded(urllib.request.HTTPHandler, urllib.request.HTTPSHandler):
    def __init__(self, bound: _Bound) -> None:
        super().__init__()
        self._bound = bound

    def http_open(self, request: urllib.request.Request) -> http.client.HTTPResponse:
        return self.do_open(functools.partial(_Plain, bound=self._bound), request)

    def https_open(self, request: urllib.request.Request) -> http.client.HTTPResponse:
        return self.do_open(functools.partial(_Sealed, bound=self._bound), request, context=checked_context())


def _cause(error: BaseException) -> str:
    for kinds, word in ((ConnectionRefusedError, 'refused'), (socket.gaierror, 'unknown-host'),
                        (ssl.SSLError, 'tls'), (TimeoutError, 'timeout'),
                        ((ConnectionError, http.client.IncompleteRead), 'cut')):
        if isinstance(error, kinds):
            return word
    return 'other'


def _nothing(cause: str, error: BaseException | None = None, reached: bool = True) -> Answer:
    return Answer(0, b'', cause, type(error).__name__ if error else '', reached)


def _asked_wait(said: str | None) -> float:
    """`Retry-After` in seconds, as ours says it; a date, or nothing, is no wait."""
    return float(said) if said and said.isascii() and said.isdigit() else 0


def send_form(url: str, body: bytes, content_type: str, seconds: float | None = None) -> Answer:
    """Send `body` and read the answer, within `seconds` (`ASK_SECONDS`) from the first byte to the last. No proxy of
    the environment and no redirect (`reporting.build_opener`). An answer that is not whole is no answer: one past
    `HANDED_MAX_BYTES`, one that ends before its stated length, and one that states none and is not sent in chunks."""
    request = urllib.request.Request(url, data=body, method='POST',
                                     headers={'content-type': content_type, 'user-agent': f'uwu-media/{VERSION}'})
    seconds = ASK_SECONDS if seconds is None else seconds
    with _Bound(seconds) as bound:
        try:
            with build_opener(_Bounded(bound)).open(request, timeout=seconds) as answer:
                data = answer.read(HANDED_MAX_BYTES + 1)
                if len(data) > HANDED_MAX_BYTES:
                    return _nothing('too-long')
                if not (answer.chunked or answer.length == 0):
                    return _nothing('timeout' if bound.over else 'cut')
                return Answer(int(answer.status), data)
        except urllib.error.HTTPError as error:
            try:
                data = error.read(HANDED_MAX_BYTES)  # a refusal cut here is no JSON
            except (http.client.HTTPException, OSError):
                data = b''
            return Answer(int(error.code), data, retry_after=_asked_wait(error.headers.get('retry-after')))
        except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as error:
            fault = error.reason if isinstance(error, urllib.error.URLError) and isinstance(error.reason, BaseException) else error
            return _nothing('timeout' if bound.over else _cause(fault), fault, bound.reached)
