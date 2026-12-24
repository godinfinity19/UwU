"""Is the file a run was handed the video its owner put up on YouTube (ADR-173, plan section 5.3)?

Before the run started, the control plane asked YouTube, with the channel's own sign-in, about the video's file: its
size in bytes and its length, either of which may be missing, but never both (`lib/youtube/ownership.ts`). For the
length it prefers the file's own (`fileDetails.durationMs`), and where YouTube gives none it falls back to the one
listed for the video (`contentDetails.duration`, whole seconds). The run's `owner` carries the same two
measurements either way, not where the length was read, and the file that came in is held to them. The very size is
the original file (`original`). A file of another size whose length is no more than 1000 ms from the record's is a
copy of the same video, as YouTube Studio's download or a new export gives one (`duration`). Anything else is
another video, and the run stops at `file-does-not-match`. The run's log then says what the file measures and never what
YouTube said: that log goes with its run's folder, which has no age limit, and what YouTube's API says may be kept 30
days (its developer policies, III.E.4).

The size is compared first, so the owner's very file is known without a tool reading it.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Mapping

from . import media
from ..runs import Failed

MOST_DURATION_GAP_MS = 1000
LARGEST_NUMBER = 2 ** 53 - 1
"""The largest whole number JSON carries exactly: a size or a length beyond it was not said by YouTube."""

Match = Literal['original', 'duration']


@dataclass(frozen=True)
class Owned:
    """The run's two measurements of the owner's file, each None where there was none: its size, and its length,
    which the control plane takes from `fileDetails.durationMs` first and from `contentDetails.duration` otherwise."""

    size_bytes: int | None
    duration_ms: int | None


def _whole(value: object, *, least: int) -> int | None:
    is_number = isinstance(value, int) and not isinstance(value, bool)
    return value if is_number and least <= value <= LARGEST_NUMBER else None


def _said(owner: Mapping[str, object], name: str, *, least: int) -> int | None:
    """One number of the record: a whole number, or null where YouTube had none; Failed('bad-owner-record') for
    anything else, a missing one included, since the control plane always says both."""
    value = owner.get(name, False)
    if value is None:
        return None
    number = _whole(value, least=least)
    if number is None:
        raise Failed('bad-owner-record')
    return number


def owned_of(given: Mapping[str, object]) -> Owned:
    """The run's `owner`, as the control plane asked with it; Failed('bad-owner-record') when it is not one."""
    owner = given.get('owner')
    if not isinstance(owner, Mapping):
        raise Failed('bad-owner-record')
    owned = Owned(size_bytes=_said(owner, 'fileSizeBytes', least=0), duration_ms=_said(owner, 'durationMs', least=1))
    if owned.size_bytes is None and owned.duration_ms is None:
        raise Failed('bad-owner-record')
    return owned


def match(owned: Owned, size_bytes: int, duration_ms: int | None) -> Match:
    """How the file matches what YouTube said, or Failed('file-does-not-match'). `duration_ms` is None for a file
    whose length could not be read."""
    if owned.size_bytes is not None and size_bytes == owned.size_bytes:
        return 'original'
    if duration_ms is None or owned.duration_ms is None:
        raise Failed('file-does-not-match')
    if abs(duration_ms - owned.duration_ms) <= MOST_DURATION_GAP_MS:
        return 'duration'
    raise Failed('file-does-not-match')


def check(file: Path, owned: Owned, *, log: Path) -> Match:
    """`match` on the file itself: its size, and only when that is not the owner's, the length ffprobe reads."""
    size = file.stat().st_size
    if owned.size_bytes == size:
        return 'original'
    try:
        _, seconds = media.span(file, log=log)
        probed: int | None = round(seconds * 1000)
    except Failed:
        probed = None
    try:
        return match(owned, size, probed)
    except Failed:
        with open(log, 'a', encoding='utf-8') as out:
            out.write(f'--- verify: the file is {size} bytes and {probed} ms, and is not the video the run was started for\n')
        raise
