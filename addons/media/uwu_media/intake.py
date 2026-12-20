"""What a run's owner sends of their video's own file (ADR-173, YT-4): in stretches, each written once.

A YouTube video comes from its owner's file, never from its link, and a file of gigabytes comes in stretches. Each
stretch says where it starts and how long the whole file is; it is written only right after every byte before it,
so the file is never written out of order and a stretch sent again is written once (an upload that was cut asks
where to go on, and the browser may send the last stretch twice). A stretch is read in full before any of it is
kept: one cut short keeps nothing, and the same stretch is sent again.

The file is kept apart from the runs, in `intake/<run id>/`, because a run holds the one turn runs are worked in
(`runs.py`) and an upload of an hour must never hold it. The run's workflow waits for the whole file (`wait`), and
is woken at the wait named `receive` once the last byte is in; its stages then read the file (`file`) and let it
go when the run ends (`let_go`). What is never finished is removed after `UNFINISHED_SECONDS`. Standard library only.

    intake/<run id>/about.json    the declared size, the bytes received, the wait to wake, whether it was woken
    intake/<run id>/file.part     the bytes received so far, in order
    intake/<run id>/file          the whole file, once its last byte is in
"""

from __future__ import annotations

import json
import os
import shutil
import threading
import time
import traceback
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .engine import is_waiting_address
from .runs import RUN_ID, Refused

INTAKE = 'intake'
STRETCH_MAX_BYTES = 8 * 1024 * 1024
"""The most one stretch carries. It passes the engine's webhook whole, and n8n's own limit on a request it reads is
16 MiB unless its server says otherwise (`N8N_PAYLOAD_SIZE_MAX`, docs.n8n.io, read 2026-12-20): so a stretch fits any
engine as it is installed. A file of 2 GB is 256 stretches."""
FILE_MAX_BYTES = 1 << 40
"""A size no video file reaches: past it a declared size is a mistake, not a file. The disk is the real limit."""
ROOM_MARGIN_BYTES = 1 << 30
"""Room the disk keeps beyond the whole file, for the run's own work on it: a file is taken only when both fit."""
UNFINISHED_SECONDS = 2 * 24 * 3600.0
"""How long an upload may stay unfinished before its bytes are removed: a weekend, then the room goes back."""
READ_BYTES = 1024 * 1024
STEP = 'receive'
"""The name of the wait the run's workflow waits at for the whole file (the engine's waiting suffix)."""
ABOUT, PART, WHOLE = 'about.json', 'file.part', 'file'

Wake = Callable[[str, dict[str, object]], None]


@dataclass(frozen=True)
class Received:
    received: int
    total: int

    @property
    def complete(self) -> bool:
        return self.received == self.total

    def answer(self) -> dict[str, object]:
        return {'received': self.received, 'total': self.total, 'complete': self.complete}


def _whole_number(value: object, low: int, high: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def _fits(offset: int, total: int, length: int) -> bool:
    """A stretch that can be one: a size a file can have, a length a stretch can carry, and inside the file."""
    return (_whole_number(total, 1, FILE_MAX_BYTES) and _whole_number(length, 1, STRETCH_MAX_BYTES)
            and _whole_number(offset, 0, total - length))


def _run_later(work: Callable[[], None]) -> None:
    threading.Thread(target=work, name='intake-wake', daemon=True).start()


class Intake:
    def __init__(
        self,
        home: Path,
        wake: Wake,
        *,
        room: Callable[[Path], int] = lambda path: shutil.disk_usage(path).free,
        wake_later: Callable[[Callable[[], None]], None] = _run_later,
        clock: Callable[[], float] = time.time,
    ) -> None:
        """`wake` calls the engine's wait at its address with a body; `wake_later` runs it away from the request,
        since the engine may take a while to reach its wait."""
        self._root = home / INTAKE
        self._wake, self._room, self._later, self._clock = wake, room, wake_later, clock
        self._lock = threading.Lock()

    # ── what is known ───────────────────────────────────────────────────────────

    def _folder(self, run_id: str) -> Path | None:
        return self._root / run_id if isinstance(run_id, str) and RUN_ID.fullmatch(run_id) else None

    def _about(self, folder: Path) -> dict[str, object] | None:
        try:
            about = json.loads((folder / ABOUT).read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return None
        return about if isinstance(about, dict) else None

    def _keep(self, folder: Path, about: dict[str, object]) -> None:
        part = folder / f'{ABOUT}.part'
        part.write_text(json.dumps(about), encoding='utf-8')
        os.replace(part, folder / ABOUT)

    def state(self, run_id: str) -> Received | None:
        """How much of a run's file has come in, or None for a run that sent none."""
        folder = self._folder(run_id)
        about = self._about(folder) if folder else None
        if not about or not isinstance(about.get('total'), int):
            return None
        return Received(int(about.get('received', 0)), int(about['total']))

    def file(self, run_id: str) -> Path | None:
        """A run's whole file, or None until its last byte is in."""
        folder = self._folder(run_id)
        whole = folder / WHOLE if folder else None
        return whole if whole is not None and whole.is_file() else None

    # ── a stretch ───────────────────────────────────────────────────────────────

    def receive(self, run_id: str, offset: int, total: int, read: Callable[[int], bytes], length: int) -> Received:
        """Take one stretch of a run's file: `length` bytes from `read`, to sit at `offset` of a file of `total`.
        What is known is checked before the bytes are read, so a stretch that cannot be taken is not read at all,
        and again once they are, since another try of the same stretch may have been written meanwhile."""
        folder = self._folder(run_id)
        if folder is None or not _fits(offset, total, length):
            raise Refused('bad-request')
        with self._lock:
            self._check(folder, offset, total)
        stretch = self._read_stretch(folder, read, length)
        try:
            with self._lock:
                received = self._place(folder, self._check(folder, offset, total), stretch, offset, total)
        finally:
            stretch.unlink(missing_ok=True)
        if received.complete:
            self._wake_when_whole(run_id)
        return received

    def _check(self, folder: Path, offset: int, total: int) -> dict[str, object]:
        """What is known of the file, once the stretch may be read: the same size, nothing missing before it, and
        room on the disk for a file not begun yet."""
        about = self._about(folder) or {}
        known = about.get('total')
        if known is None:
            if self._room(self._root if self._root.exists() else self._root.parent) < total + ROOM_MARGIN_BYTES:
                raise Refused('no-room')
        elif known != total:
            raise Refused('conflict')
        if offset > int(about.get('received', 0)):
            raise Refused('out-of-order')
        return about

    def _read_stretch(self, folder: Path, read: Callable[[int], bytes], length: int) -> Path:
        """The stretch's bytes, on disk in a file of their own, all of them or none."""
        folder.mkdir(parents=True, exist_ok=True)
        stretch = folder / f'{uuid.uuid4().hex}.stretch'
        left = length
        try:
            with open(stretch, 'wb') as out:
                while left > 0:
                    data = read(min(READ_BYTES, left))
                    if not data:
                        raise Refused('cut-short')
                    out.write(data)
                    left -= len(data)
        except BaseException:  # a sender gone quiet (the socket's timeout) as much as one cut short: none of it is kept
            stretch.unlink(missing_ok=True)
            raise
        return stretch

    def _place(self, folder: Path, about: dict[str, object], stretch: Path, offset: int, total: int) -> Received:
        """Write a stretch read in full where it goes: after the last byte, or nowhere when it was written before."""
        received = int(about.get('received', 0))
        length = stretch.stat().st_size
        if offset + length <= received:
            if not self._same_bytes(folder, stretch, offset):
                raise Refused('conflict')
            return Received(received, total)
        if offset != received:
            raise Refused('out-of-order')  # a stretch that overlaps the end is not one this side sends
        with open(folder / PART, 'ab') as part, open(stretch, 'rb') as source:
            shutil.copyfileobj(source, part, READ_BYTES)
            part.flush()
            os.fsync(part.fileno())
        received += length
        about.update(total=total, received=received)
        about.setdefault('startedAt', self._clock())
        if received == total:
            os.replace(folder / PART, folder / WHOLE)
        self._keep(folder, about)
        return Received(received, total)

    def _same_bytes(self, folder: Path, stretch: Path, offset: int) -> bool:
        kept = folder / WHOLE if (folder / WHOLE).is_file() else folder / PART
        with open(kept, 'rb') as written, open(stretch, 'rb') as sent:
            written.seek(offset)
            while chunk := sent.read(READ_BYTES):
                if written.read(len(chunk)) != chunk:
                    return False
        return True

    # ── the workflow's wait ─────────────────────────────────────────────────────

    def wait(self, run_id: str, address: object) -> Received | None:
        """Have the whole file wake the run's workflow at `address` (its `$execution.resumeUrl`); at once when it
        is whole already. Asked again, the newest address is the one woken."""
        folder = self._folder(run_id)
        if folder is None or not is_waiting_address(address):
            raise Refused('bad-request')
        with self._lock:
            folder.mkdir(parents=True, exist_ok=True)
            about = self._about(folder) or {}
            about.update(resumeUrl=str(address), woken=False)
            about.setdefault('startedAt', self._clock())
            self._keep(folder, about)
        received = self.state(run_id)
        if received is not None and received.complete:
            self._wake_when_whole(run_id)
        return received

    def _wake_when_whole(self, run_id: str) -> None:
        """Wake the wait kept for a whole file, once: the mark is set before the call, so a second stretch or a
        second ask never wakes it twice, and set back when the call failed, so a restart tries again."""
        folder = self._folder(run_id)
        with self._lock:
            about = self._about(folder) if folder else None
            if not about or not about.get('resumeUrl') or about.get('woken') or not (folder / WHOLE).is_file():
                return
            about['woken'] = True
            self._keep(folder, about)
        body: dict[str, object] = {'runId': run_id, 'step': STEP, 'outcome': 'done', 'ended': False,
                                   'findings': {'bytes': int(about['total'])}}
        address = str(about['resumeUrl'])

        def call() -> None:
            try:
                self._wake(address, body)
            except Exception:  # noqa: BLE001 - the engine down is not the file's failure: a restart wakes it again
                traceback.print_exc()
                with self._lock:
                    kept = self._about(folder)
                    if kept is not None:
                        kept['woken'] = False
                        self._keep(folder, kept)

        self._later(call)

    def recover(self) -> int:
        """Wake every whole file whose wait was not woken: a restart, or an engine that was down when it came in."""
        if not self._root.is_dir():
            return 0
        waiting = [folder.name for folder in self._root.iterdir() if (folder / WHOLE).is_file()
                   and (about := self._about(folder)) and about.get('resumeUrl') and not about.get('woken')]
        for run_id in waiting:
            self._wake_when_whole(run_id)
        return len(waiting)

    # ── letting go ──────────────────────────────────────────────────────────────

    def let_go(self, run_id: str) -> None:
        """Remove a run's file and all that came with it: the run has ended, and the file was the owner's."""
        folder = self._folder(run_id)
        if folder is not None and folder.exists():
            with self._lock:
                shutil.rmtree(folder, ignore_errors=True)

    def forget_old(self) -> int:
        """Remove the uploads left unfinished for longer than UNFINISHED_SECONDS; how many went."""
        if not self._root.is_dir():
            return 0
        now, gone = self._clock(), 0
        for folder in list(self._root.iterdir()):
            about = self._about(folder)
            # a folder with nothing said of it yet is as old as its last change: a stretch cut short before the first
            started = about.get('startedAt') if about else folder.stat().st_mtime
            unfinished = not (folder / WHOLE).is_file()
            if unfinished and isinstance(started, (int, float)) and now - started > UNFINISHED_SECONDS:
                self.let_go(folder.name)
                gone += 1
        return gone
