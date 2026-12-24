"""The file Google hands over for a run (ADR-215): asked for at the control plane, and fetched into the run's intake.

A run's input may say its owner's file comes from Google (`export`): the control plane's gateway and the pass its run was
handed. The engine keeps a run's input, so the archive's signed address is never in it. This service asks the gateway for
it, with the numbers of the one video wanted (`FarVideo`), and fetches those bytes and no others (`far_archive.py`).

The fetch is on a thread of its own from the moment the run is taken, as an upload would be: the run may still be in
line. How much has come in is told as an upload's is (`Intake.state`), and the workflow waiting for the file is woken
the same way. It is given up after `FETCH_SECONDS`, and at once when its run is over. A fetch that failed is told by its
own word: to the workflow's wait, and as the run's own failure (`Intake.lose`).
"""

from __future__ import annotations

import http.client
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Mapping
from urllib.parse import urlsplit

from .far_archive import DEFLATED, STORED, FarVideo, fetch_video
from .intake import FILE_TOTAL_SECONDS, Intake, run_later
from .reporting import build_opener
from .runs import Failed, Refused

SHAPE = 'file'
"""What the gateway is asked for (`lib/engine-model/`): the pass's own video, and where it lies."""
METHODS = {'stored': STORED, 'deflated': DEFLATED}
FETCH_SECONDS = FILE_TOTAL_SECONDS - 600.0
"""How long a file may take to come in, from the run's start: ten minutes less than its workflow waits for it, so the
run ends with the reason and not with a wait that ran out."""
SAY_EVERY_SECONDS = 2.0
"""How often what has come in is written down: a fetch moves a thousand times a second."""
ASK_SECONDS = 20
ASK_WAITS_SECONDS = (2, 4, 8, 16)
"""How long to wait before each further ask of a control plane that did not answer, or could not just then."""
LONGEST_URL, LONGEST_PASS = 2000, 2000
ANSWER_MAX_BYTES = 64 * 1024

Post = Callable[[str, bytes], tuple[int, bytes]]
"""Send a form to an address: the status and the body's first ANSWER_MAX_BYTES. 0 means nothing usable answered."""


@dataclass(frozen=True)
class Export:
    """Where a run asks for its file, and the pass it asks with."""

    url: str
    sealed: str = field(repr=False)


def export_of(given: object) -> Export | None:
    """Where the run's input says its file is asked for; None when the file comes another way. Refused('bad-request')
    for anything that is not an https address and a pass: the pass goes to no address in the clear."""
    said = given.get('export') if isinstance(given, Mapping) else None
    if said is None:
        return None
    url, sealed = (said.get('url'), said.get('pass')) if isinstance(said, Mapping) else (None, None)
    if not (isinstance(url, str) and len(url) <= LONGEST_URL and url.isascii() and url.isprintable() and ' ' not in url
            and isinstance(sealed, str) and 0 < len(sealed) <= LONGEST_PASS):
        raise Refused('bad-request')
    try:
        parts = urlsplit(url)
        whole = parts.scheme == 'https' and bool(parts.hostname) and '@' not in parts.netloc and (parts.port or 443) > 0
    except ValueError:
        whole = False
    if not whole:
        raise Refused('bad-request')
    return Export(url, sealed)


_OPENER = build_opener()


def post_form(url: str, body: bytes) -> tuple[int, bytes]:
    request = urllib.request.Request(url, data=body, method='POST',
                                     headers={'content-type': 'application/x-www-form-urlencoded'})
    try:
        with _OPENER.open(request, timeout=ASK_SECONDS) as answer:
            return int(answer.status), answer.read(ANSWER_MAX_BYTES)
    except urllib.error.HTTPError as error:
        return int(error.code), b''
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError):
        return 0, b''


def _video_of(answer: bytes) -> FarVideo:
    """The gateway's answer as the one video to fetch; Failed('no-address') for anything else. Whether its numbers can
    be an entry's is `fetch_video`'s to say."""
    try:
        said = json.loads(answer)
        return FarVideo(address=said['address'], offset=said['offset'], packed=said['packed'], size=said['size'],
                        method=METHODS[said['method']], crc=said['crc'])
    except (ValueError, LookupError, TypeError):
        raise Failed('no-address') from None


def ask_for(export: Export, *, post: Post = post_form, sleep: Callable[[float], None] = time.sleep) -> FarVideo:
    """Ask the control plane where the run's video lies. A refusal is final; no answer, a 429 and a 5xx are asked again."""
    body = urllib.parse.urlencode({'pass': export.sealed, 'shape': SHAPE}).encode('ascii')
    for wait in (0, *ASK_WAITS_SECONDS):
        if wait:
            sleep(wait)
        status, answer = post(export.url, body)
        if status == 200:
            return _video_of(answer)
        if status not in (0, 408, 429) and status < 500:
            break
    raise Failed('no-address')


class Handovers:
    """The files on their way from Google, one thread each."""

    def __init__(self, intake: Intake, *, ask: Callable[[Export], FarVideo] = ask_for,
                 fetch: Callable[..., None] = fetch_video, later: Callable[[Callable[[], None]], None] = run_later,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._intake, self._ask, self._fetch, self._later, self._clock = intake, ask, fetch, later, clock

    def begin(self, run_id: str, export: Export, ended: Callable[[], bool]) -> None:
        """Fetch the run's file, away from the request that started the run. `ended` says whether the run still wants it."""
        self._intake.expect(run_id)
        self._later(lambda: self._bring(run_id, export, ended))

    def _bring(self, run_id: str, export: Export, ended: Callable[[], bool]) -> None:
        try:
            video = self._ask(export)
            self._fetch(video, self._intake.place(run_id), moved=self._watch(run_id, video.size, ended))
            self._intake.keep_whole(run_id)
        except Failed as why:
            self._over(run_id, why.code, ended)
        except Exception as fault:  # noqa: BLE001 - the run still ends with a word; the fault's own could hold the address
            print(f'run {run_id}: its file could not be fetched: {type(fault).__name__}', flush=True)
            self._over(run_id, 'unexpected', ended)

    def _over(self, run_id: str, word: str, ended: Callable[[], bool]) -> None:
        if ended():
            self._intake.let_go(run_id)  # the run let it go already; what the fetch made since goes too
        else:
            self._intake.lose(run_id, word)

    def _watch(self, run_id: str, size: int, ended: Callable[[], bool]) -> Callable[[int], None]:
        """What the fetch tells as it moves: it is stopped once its run is over or its time is out, and how much has
        come in is written down now and then."""
        began = said = self._clock()

        def moved(written: int) -> None:
            nonlocal said
            now = self._clock()
            if ended():
                raise Failed('ended')
            if now - began > FETCH_SECONDS:
                raise Failed('fetch-slow')
            if now - said >= SAY_EVERY_SECONDS:
                said = now
                self._intake.note(run_id, written, size)

        return moved
