"""One video out of an archive that lies far away, such as a person's export at Google.

The control plane reads the archive's list and says where one video lies (`FarVideo`); `fetch_video` asks for those
bytes and no others, inflates them as they come into the file it is told to make, and goes on from the next byte when
the line breaks. The file is there only once its size and CRC are the ones told.

The address is signed, so whoever reads it can read the archive: it goes to Google's storage over https and is never put
in a log. Standard library only, with the service's own certificate check.

A fetch goes on only within its own call: one that ended, or that a restart cut, starts over from the first byte. How
long it may take, and when nobody wants it any more, is its caller's to say (`handover.py`), through `moved`.
"""

from __future__ import annotations

import errno
import http.client
import os
import re
import shutil
import time
import uuid
import zlib
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO, Callable, Iterator
from urllib.parse import urlsplit

from .intake import FILE_MAX_BYTES, READ_BYTES, ROOM_MARGIN_BYTES, _whole_number
from .reporting import checked_context
from .runs import Failed

HOSTS = ('storage.googleapis.com',)
"""Where an address may point: Google Cloud Storage, where an export's signed addresses are, and its subdomains, a
bucket's own host there. Not all of `googleapis.com`, where every API of Google's answers."""
ADDRESS = re.compile(r'[!-~]{1,8192}')
"""Printable ASCII with no space. Nothing else reaches `http.client`, whose refusal of an address repeats it whole."""
HOST_NAME = re.compile(r'[a-z0-9_-]{1,63}(\.[a-z0-9_-]{1,63})*')
"""Names a lookup can be asked for. An empty or longer part would end the fetch in Python's own error, not in a word."""
STORED, DEFLATED = 0, 8
"""Zip's own numbers for how an entry is packed."""
CRC_MAX = 0xFFFF_FFFF
NO_ROOM = (errno.ENOSPC, errno.EDQUOT)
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


def _free_bytes(folder: Path) -> int:
    return shutil.disk_usage(folder).free


class _Unpacker:
    """A video's packed bytes taken as they come, its own bytes written, counted and summed."""

    def __init__(self, video: FarVideo, out: BinaryIO) -> None:
        self._video, self._out = video, out
        self._inflater = zlib.decompressobj(-zlib.MAX_WBITS) if video.method == DEFLATED else None
        self.written = self._crc = 0

    def take(self, data: bytes) -> None:
        if self._inflater is None:
            self._write(data)
            return
        while True:  # a little packed can be a lot unpacked: one read's worth is written at a time
            try:
                piece = self._inflater.decompress(data, READ_BYTES)
            except zlib.error:
                raise Failed('bad-data') from None
            self._write(piece)
            data = self._inflater.unconsumed_tail
            if not data and len(piece) < READ_BYTES:
                break
        if self._inflater.unused_data:  # the stream ended before the packed bytes did: the rest would pile up in memory
            raise Failed('wrong-size')

    def finish(self) -> None:
        """Refuse what came out unless its size and its CRC are the ones told."""
        if self.written != self._video.size:
            raise Failed('wrong-size')
        if self._crc != self._video.crc:
            raise Failed('wrong-crc')

    def _write(self, piece: bytes) -> None:
        self.written += len(piece)
        if self.written > self._video.size:  # before the disk has it: a small entry can inflate without end
            raise Failed('wrong-size')
        self._crc = zlib.crc32(piece, self._crc)
        self._out.write(piece)


def _refuse_impossible(video: FarVideo) -> None:
    """Failed('bad-entry') for numbers no entry of an archive has."""
    method_known = _whole_number(video.method, STORED, DEFLATED) and video.method in (STORED, DEFLATED)
    if not (method_known and _whole_number(video.offset, 0, FILE_MAX_BYTES)
            and _whole_number(video.packed, 1, FILE_MAX_BYTES) and _whole_number(video.size, 1, FILE_MAX_BYTES)
            and _whole_number(video.crc, 0, CRC_MAX) and (video.method == DEFLATED or video.packed == video.size)):
        raise Failed('bad-entry')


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
        with connection.getresponse() as answer:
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


def _bring(video: FarVideo, place: tuple[str, str], unpacker: _Unpacker, connect: Connect,
           sleep: Callable[[float], None], moved: Callable[[int], None]) -> None:
    """Hand the unpacker every packed byte once, in order, however often the line breaks."""
    host, path = place
    first, end, breaks, without_one = video.offset, video.offset + video.packed, 0, 0
    while first < end:
        asked_from = first
        moved(unpacker.written)  # before each ask too: a line that brings nothing must not outlast its caller's patience
        try:
            for data in _pieces(connect, host, path, first, end - 1):
                first += len(data)
                unpacker.take(data)
                moved(unpacker.written)
        except _Broke:
            breaks += 1
            without_one = 1 if first > asked_from else without_one + 1
            if breaks > MOST_BREAKS or without_one > len(WAITS_SECONDS):
                raise Failed('line-broke') from None
            sleep(WAITS_SECONDS[without_one - 1])


def fetch_video(video: FarVideo, target: Path, *, connect: Connect = _connect,
                room: Callable[[Path], int] = _free_bytes, sleep: Callable[[float], None] = time.sleep,
                moved: Callable[[int], None] = lambda _written: None) -> None:
    """Make `target` the video that lies where `video` says, or raise `Failed` and leave no part of it.

    `moved` is told how many of the video's own bytes are written, before each request and after each read. It stops the
    fetch by raising `Failed` with a word of its own.

    The words: `bad-address`, `bad-entry`, `no-room`, `line-broke`, `address-refused`, `redirected`, `not-a-range`,
    `bad-data`, `wrong-size`, `wrong-crc`, `disk-failed`."""
    place = _place_of(video.address)
    _refuse_impossible(video)
    partial = target.with_name(f'{target.name}.{uuid.uuid4().hex}.far')  # its own: two that shared one would mix their bytes
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        if room(target.parent) < video.size + ROOM_MARGIN_BYTES:
            raise Failed('no-room')
        with open(partial, 'wb') as out:
            unpacker = _Unpacker(video, out)
            _bring(video, place, unpacker, connect, sleep, moved)
            unpacker.finish()
            out.flush()
            os.fsync(out.fileno())
        os.replace(partial, target)
    except OSError as fault:  # the disk's alone: what the line does is caught where it is asked
        raise Failed('no-room' if fault.errno in NO_ROOM else 'disk-failed') from None
    finally:
        with suppress(OSError):  # gone once it is the target; and a disk that failed may fail here too, after its word
            partial.unlink()
