"""Which ended runs' folders the service may no longer keep, and a dry look at them that changes nothing.

The count of kept runs (`MAX_REMEMBERED`) cannot protect a disk: one run's clips may weigh hundreds of
megabytes, and on an engine's server the database shares that disk, so a full one stops both. A publication
waits at the control plane, unknown to this service, and its clip is read from the run's folder at its hour; so
size alone never removes a run that ended less than a least age ago, and never the newest one.

    python3 -m uwu_media.kept <home> [<ceiling in GB> [<least age in days>]]

prints what is kept and what a service with these settings would remove now, in one line without a name in it, and
ends with 0 when nothing would go, 3 when something would, 2 when it could not look. A number not given is read from
the service's own variable. The file needs nothing but the standard library, so it also runs from standard input in
the container of a service older than it (`docker exec -i <container> python3 -I - <home> < kept.py`).
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, Sequence


class Disk(Protocol):
    """What `shutil.disk_usage` answers, as far as it is read here."""

    total: int
    free: int


ENDED = 'ended'
"""The file a run's folder gets once its end has been said. A restart reads only the folders without it, and
only folders with it are ever removed. A restart that comes after a run's end is said but before its
workflow is woken leaves that workflow to the limit of its wait: a restart wakes only the runs it cut short."""
MAX_REMEMBERED = 200
"""How many finished runs the service keeps, in mind and on disk. Asked about, such a run is answered from memory, or
from its folder once a restart has emptied the memory. The same run id started again is answered from memory, as
that run, while its run is among them, and starts a new run once it is not, as after a restart. The engine's ids
(n8n's execution ids) repeat only when its database starts over or goes back: the engine installed afresh, or
restored from a copy."""
MIN_FREE_BYTES = 5 * 1024**3
"""Below this much free disk the server is out of room for media work: the server check says so, and no new run
is taken."""
CEILING_SHARE = 4
"""With no ceiling set, ended runs keep at most this share of the disk (a quarter of it): a second media stack may
stand on the same disk without knowing of this one, beside the engines' database, so two quarters leave half."""
MIN_AGE_DAYS = 30
"""A person schedules a publication at most 29 days ahead (`SCHEDULE_WINDOW`, the app's publishing limits), and
full automation sets its whole timeline within that window from the run's end. One day of margin. A clip of an
older run scheduled by hand is not covered: the service does not hear of publications."""
DAY_SECONDS = 86400
GIGABYTE = 1024**3
CEILING_RANGE, MIN_DAYS_RANGE = (1, 1_000_000), (0, 3650)


@dataclass(frozen=True)
class Keeping:
    """What ended runs may keep. `max_bytes` None: the disk's share (`CEILING_SHARE`)."""

    max_bytes: int | None = None
    min_seconds: float = MIN_AGE_DAYS * DAY_SECONDS

    def ceiling(self, disk_total: int) -> int:
        return disk_total // CEILING_SHARE if self.max_bytes is None else self.max_bytes


def keeping_of(ceiling: str, days: str) -> Keeping:
    """What the two settings ask, as written; empty is the default. `ValueError` for one that cannot be read."""
    def whole(text: str, least: int, most: int) -> int | None:
        text = text.strip()
        if not text:
            return None
        if not (text.isascii() and text.isdigit() and least <= int(text) <= most):
            raise ValueError(f'must be a whole number from {least} to {most}')
        return int(text)

    gigabytes, age = whole(ceiling, *CEILING_RANGE), whole(days, *MIN_DAYS_RANGE)
    return Keeping(None if gigabytes is None else gigabytes * GIGABYTE, (MIN_AGE_DAYS if age is None else age) * DAY_SECONDS)


def _accepted(folder: Path) -> tuple[float, str]:
    """When the run a folder holds was accepted, to order folders by; one that cannot be read goes first."""
    try:
        return float(json.loads((folder / 'run.json').read_text(encoding='utf-8'))['acceptedAt']), folder.name
    except (OSError, ValueError, LookupError, TypeError):
        return 0.0, folder.name


def ended_runs(home: Path) -> list[Path]:
    """The folders of ended runs, the first accepted first. A run with no `ENDED` mark waits or works."""
    return sorted((marker.parent for marker in (home / 'runs').glob(f'*/{ENDED}')), key=_accepted)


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


def _held(folders: Sequence[Path]) -> int:
    """The bytes these folders keep together, a file they share counted once."""
    files: dict[tuple[int, int], int] = {}
    for folder in folders:
        files.update(_files(folder))
    return sum(files.values())


def _ended_at(folder: Path) -> float | None:
    try:
        return (folder / ENDED).stat().st_mtime
    except OSError:
        return None


def over_ceiling(folders: Sequence[Path], ceiling: int, ended_before: float) -> tuple[list[Path], int]:
    """The folders to remove, of ended runs listed oldest first, and the bytes the others then keep. A run is old
    enough when its end was marked no later than `ended_before`; the last of the list always stays."""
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
        ended = _ended_at(folder)
        if ended is None or ended > ended_before:
            continue  # an age that cannot be read is a young one
        removed.append(folder)
        for file, size in found.items():
            holders[file] -= 1
            total -= 0 if holders[file] else size
    return removed, total


@dataclass(frozen=True)
class Going:
    """What a service would remove now of its ended runs."""

    ended: list[Path]
    past_count: list[Path]
    over: list[Path]
    left_bytes: int
    ceiling: int


def going(home: Path, keeping: Keeping, disk_total: int, now: float, most: int) -> Going:
    """The one rule, read by the service and by the look: the runs past the newest `most` go, then the oldest
    while the others' bytes are over the ceiling."""
    ended = ended_runs(home)
    past = ended[:max(0, len(ended) - most)]
    ceiling = keeping.ceiling(disk_total)
    over, left = over_ceiling(ended[len(past):], ceiling, now - keeping.min_seconds)
    return Going(ended, past, over, left, ceiling)


def _line(found: Going, free: int) -> str:
    total = _held(found.ended)
    biggest = max((_held([folder]) for folder in found.ended), default=0)
    days = [moment for moment in map(_ended_at, found.ended) if moment is not None]
    oldest = time.strftime('%Y-%m-%d', time.gmtime(min(days))) if days else '-'
    gone = len(found.past_count) + len(found.over)
    return (f'ended runs: {len(found.ended)}, kept {total / GIGABYTE:.1f} GB (shared files once), '
            f'biggest {biggest / GIGABYTE:.1f} GB, oldest ended {oldest}, free {free / GIGABYTE:.1f} GB, '
            f'ceiling {found.ceiling / GIGABYTE:.1f} GB, would go now: {gone} runs, {(total - found.left_bytes) / GIGABYTE:.1f} GB')


def main(args: Sequence[str]) -> int:
    given = [*args[1:3], '', '']
    home = Path(args[0]) if args else None
    try:
        if home is None or not home.is_dir():
            raise ValueError('no such home')
        keeping = keeping_of(given[0] or os.environ.get('UWU_KEPT_RUNS_MAX_GB', ''),
                             given[1] or os.environ.get('UWU_KEPT_RUNS_MIN_DAYS', ''))
        disk = shutil.disk_usage(home)
        found = going(home, keeping, disk.total, time.time(), MAX_REMEMBERED)
        print(_line(found, disk.free))
    except (OSError, ValueError) as error:
        print(f'the kept runs could not be looked at: {error if isinstance(error, ValueError) else "the home cannot be read"}')
        return 2
    return 3 if found.past_count or found.over else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
