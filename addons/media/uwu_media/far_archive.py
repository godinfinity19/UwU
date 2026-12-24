"""One video out of an archive that lies far away, such as a person's export at Google.

The control plane reads the archive's list and says where one video lies (`FarVideo`); `fetch_video` asks for those
bytes and no others, inflates them as they come into the file it is told to make, and goes on from the next byte when
the line breaks. The address is signed, so whoever reads it can read the archive: it goes to Google's storage over
https and is never put in a log. Standard library only, with the service's own certificate check.

Not yet: nothing in the service calls it.
"""

from __future__ import annotations

import http.client
import os
import re
import time
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO, Callable, Iterator
from urllib.parse import urlsplit

from .intake import READ_BYTES
from .reporting import checked_context
from .runs import Failed

HOSTS = ('storage.googleapis.com',)
"""Where an address may point: Google Cloud Storage, whose signed addresses an export's are, and its subdomains, the
other spelling of a bucket's own address. Not all of `googleapis.com`, where every API of Google's answers."""
ADDRESS = re.compile(r'[!-~]{1,8192}')
"""Printable ASCII with no space. Nothing else reaches `http.client`, whose refusal of an address repeats it whole."""
HOST_NAME = re.compile(r'[a-z0-9.-]+')
STORED, DEFLATED = 0, 8
"""Zip's own numbers for how an entry is packed."""
QUIET_SECONDS = 60.0
"""How long the line may give nothing before it is taken for broken."""
WAITS_SECONDS = (1, 2, 4, 8, 16)
"""How long to wait before going on, longer each time no byte has come; past the last, the fetch is given up."""
MOST_BREAKS = 100
"""A line that moves and breaks is followed this many times. A large video over a poor line breaks now and then; one
that breaks more than this brings too little at a time to ever end."""
ASK_LATER = (408, 429)
"""With any 5xx, the answers that say the same request may be taken later."""
CONTENT_RANGE = re.compile(r'bytes (\d{1,19})-(\d{1,19})/(\d{1,19}|\*)')


@dataclass(frozen=True)
class FarVideo:
    """Where one video lies in an archive: the archive's signed address, where the video's packed bytes begin and how
    many they are, the video's own size and CRC, and how it is packed."""

    address: str = field(repr=False)
    offset: int
    packed: int
    size: int
    method: int
    crc: int


Connect = Callable[[str], http.client.HTTPConnection]


class _Broke(Exception):
    """The line gave out, or the other end could not answer just now: worth another try."""


def _connect(host: str) -> http.client.HTTPSConnection:
    return http.client.HTTPSConnection(host, timeout=QUIET_SECONDS, context=checked_context())


class _Unpacker:
    """A video's packed bytes taken as they come, and its own bytes written."""

    def __init__(self, video: FarVideo, out: BinaryIO) -> None:
        self._out = out
        self._inflater = zlib.decompressobj(-zlib.MAX_WBITS) if video.method == DEFLATED else None

    def take(self, data: bytes) -> None:
        if self._inflater is None:
            self._out.write(data)
            return
        while True:  # a little packed can be a lot unpacked: one read's worth is written at a time
            piece = self._inflater.decompress(data, READ_BYTES)
            self._out.write(piece)
            data = self._inflater.unconsumed_tail
            if not data and len(piece) < READ_BYTES:
                return


def _place_of(address: object) -> tuple[str, str]:
    """The host an address is on and what is asked of that host; Failed('bad-address') for one that may not be asked."""
    if not isinstance(address, str) or not ADDRESS.fullmatch(address):
        raise Failed('bad-address')
    try:
        parts = urlsplit(address)
        port = parts.port
    except ValueError:
        raise Failed('bad-address') from None
    host = parts.hostname or ''
    if (parts.scheme != 'https' or port not in (None, 443) or '@' in parts.netloc or not HOST_NAME.fullmatch(host)
            or not any(host == known or host.endswith(f'.{known}') for known in HOSTS)):
        raise Failed('bad-address')
    return host, f'{parts.path}?{parts.query}' if parts.query else parts.path or '/'


def _refuse_another_answer(answer: http.client.HTTPResponse, first: int, last: int) -> None:
    """Go on only with an answer that carries the bytes `first` to `last` as they lie. No redirect is followed: the
    address was signed for one host, and what another would send is not what was asked for."""
    status = answer.status
    if status in ASK_LATER or status >= 500:
        raise _Broke
    if 300 <= status < 400:
        raise Failed('redirected')
    if status >= 400 and status != 416:  # a signed address past its hours, or one Google no longer serves
        raise Failed('address-refused')
    told = CONTENT_RANGE.fullmatch(answer.headers.get('content-range', ''))
    if (status != 206 or told is None or (int(told[1]), int(told[2])) != (first, last)
            or answer.headers.get('content-encoding', 'identity') != 'identity'
            or answer.headers.get('content-length', str(last - first + 1)) != str(last - first + 1)):
        raise Failed('not-a-range')


def _pieces(connect: Connect, host: str, path: str, first: int, last: int) -> Iterator[bytes]:
    """The object's bytes `first` to `last`, as one answer brings them; `_Broke` when it ends short of them."""
    connection = None
    try:
        connection = connect(host)
        connection.request('GET', path, headers={'range': f'bytes={first}-{last}'})
        answer = connection.getresponse()
        _refuse_another_answer(answer, first, last)
        left = last - first + 1
        while left:
            data = answer.read1(min(READ_BYTES, left))  # what has come is kept, even from a line about to break
            if not data:
                raise _Broke
            left -= len(data)
            yield data
    except (OSError, http.client.HTTPException):
        raise _Broke from None
    finally:
        if connection is not None:
            connection.close()


def _bring(video: FarVideo, unpacker: _Unpacker, connect: Connect, sleep: Callable[[float], None]) -> None:
    """Hand the unpacker every packed byte once, in order, however often the line breaks."""
    host, path = _place_of(video.address)
    first, end, breaks, without_one = video.offset, video.offset + video.packed, 0, 0
    while first < end:
        asked_from = first
        try:
            for data in _pieces(connect, host, path, first, end - 1):
                first += len(data)
                unpacker.take(data)
        except _Broke:
            breaks += 1
            without_one = 1 if first > asked_from else without_one + 1
            if breaks > MOST_BREAKS or without_one > len(WAITS_SECONDS):
                raise Failed('line-broke') from None
            sleep(WAITS_SECONDS[without_one - 1])


def fetch_video(video: FarVideo, target: Path, *, connect: Connect = _connect,
                sleep: Callable[[float], None] = time.sleep) -> None:
    """Make `target` the video that lies where `video` says, or raise `Failed` and leave nothing behind."""
    partial = target.with_name(f'{target.name}.far')
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with open(partial, 'wb') as out:
            _bring(video, _Unpacker(video, out), connect, sleep)
        os.replace(partial, target)
    finally:
        partial.unlink(missing_ok=True)
