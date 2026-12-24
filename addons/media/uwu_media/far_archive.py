"""One video out of an archive that lies far away, such as a person's export at Google.

The control plane reads the archive's list and says where one video lies (`FarVideo`); `fetch_video` asks for those
bytes and no others, and inflates them as they come into the file it is told to make. Standard library only, with the
service's own certificate check.

Not yet: nothing in the service calls it.
"""

from __future__ import annotations

import http.client
import os
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Callable
from urllib.parse import urlsplit

from .intake import READ_BYTES
from .reporting import checked_context

STORED, DEFLATED = 0, 8
"""Zip's own numbers for how an entry is packed."""
QUIET_SECONDS = 60.0
"""How long the line may give nothing before it is taken for broken."""


@dataclass(frozen=True)
class FarVideo:
    """Where one video lies in an archive: the archive's signed address, where the video's packed bytes begin and how
    many they are, the video's own size and CRC, and how it is packed."""

    address: str
    offset: int
    packed: int
    size: int
    method: int
    crc: int


Connect = Callable[[str], http.client.HTTPConnection]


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


def _pieces(connect: Connect, host: str, path: str, first: int, last: int):
    """The object's bytes `first` to `last`, as one answer brings them."""
    connection = connect(host)
    try:
        connection.request('GET', path, headers={'range': f'bytes={first}-{last}'})
        answer = connection.getresponse()
        while data := answer.read1(READ_BYTES):
            yield data
    finally:
        connection.close()


def fetch_video(video: FarVideo, target: Path, *, connect: Connect = _connect) -> None:
    """Make `target` the video that lies where `video` says."""
    parts = urlsplit(video.address)
    partial = target.with_name(f'{target.name}.far')
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(partial, 'wb') as out:
        unpacker = _Unpacker(video, out)
        path = f'{parts.path}?{parts.query}'
        for data in _pieces(connect, parts.hostname, path, video.offset, video.offset + video.packed - 1):
            unpacker.take(data)
    os.replace(partial, target)
