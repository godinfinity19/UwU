"""Which ended runs' folders the disk can no longer keep: the oldest first, until their bytes are under a ceiling.

The count of kept runs (`runs.MAX_REMEMBERED`) cannot protect a disk: one run's clips may weigh hundreds of
megabytes, and on an engine's server the database shares that disk, so a full one stops both. A publication
waits at the control plane, unknown to this service, and its clip is read from the run's folder at its hour; so
size alone never removes a run that ended less than a least age ago, and never the newest one.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, Sequence


class Disk(Protocol):
    """What `shutil.disk_usage` answers, as far as it is read here."""

    total: int
    free: int

MIN_FREE_BYTES = 5 * 1024**3
"""Below this much free disk the server is out of room for media work: the server check says so, and no new run
is taken."""
CEILING_SHARE = 2
"""With no ceiling set, ended runs keep at most this share of the disk (half of it). The other half is the
system's, the engine's database, the uploads and the run at work, on a small customer server as on a large one;
a share follows the disk, where a fixed number would be too much for one and too little for the other."""
MIN_AGE_DAYS = 30
"""A person schedules a publication at most 29 days ahead (`SCHEDULE_WINDOW`, the app's publishing limits), and
full automation sets its whole timeline within that window from the run's end. One day of margin. A clip of an
older run scheduled by hand is not covered: the service does not hear of publications."""
DAY_SECONDS = 86400


@dataclass(frozen=True)
class Keeping:
    """What ended runs may keep. `max_bytes` None: the disk's share (`CEILING_SHARE`)."""

    max_bytes: int | None = None
    min_seconds: float = MIN_AGE_DAYS * DAY_SECONDS

    def ceiling(self, disk_total: int) -> int:
        return disk_total // CEILING_SHARE if self.max_bytes is None else self.max_bytes


def _files(folder: Path) -> dict[tuple[int, int], int]:
    """The size of each file under a folder, by the file itself: a clip a burn kept is one file under two names."""
    sizes = {}
    for parent, _, names in os.walk(folder):
        for name in names:
            try:
                found = os.lstat(os.path.join(parent, name))
            except OSError:
                continue  # gone since it was listed: it takes no room
            sizes[found.st_dev, found.st_ino] = found.st_size
    return sizes


def _ended_before(folder: Path, moment: float, marker: str) -> bool:
    try:
        return (folder / marker).stat().st_mtime <= moment
    except OSError:
        return False  # an age that cannot be read is a young one


def over_ceiling(folders: Sequence[Path], ceiling: int, ended_before: float, marker: str) -> tuple[list[Path], int]:
    """The folders to remove, of ended runs listed oldest first, and the bytes the others then keep. A run is old
    enough when its `marker` was written no later than `ended_before`; the last of the list always stays."""
    files = [_files(folder) for folder in folders]
    holders: dict[tuple[int, int], int] = {}
    total = 0
    for found in files:
        for file, size in found.items():
            total += 0 if file in holders else size
            holders[file] = holders.get(file, 0) + 1
    removed = []
    for folder, found in zip(folders[:-1], files):
        if total <= ceiling:
            break
        if not _ended_before(folder, ended_before, marker):
            continue
        removed.append(folder)
        for file, size in found.items():
            holders[file] -= 1
            total -= 0 if holders[file] else size
    return removed, total
