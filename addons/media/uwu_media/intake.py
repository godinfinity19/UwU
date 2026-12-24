"""What a run's owner sends of their video's own file (ADR-173, YT-4): in stretches, each written once.

A YouTube video comes from its owner's file, never from its link, and a file of gigabytes comes in stretches. Each
stretch says where it starts and how long the whole file is; it is written only right after every byte before it,
so the file is never written out of order and a stretch sent again is written once (an upload that was cut asks
where to go on, and the browser may send the last stretch twice). A stretch is read in full before any of it is
kept: one cut short keeps nothing, and the same stretch is sent again. The record says where the next stretch goes, never
the length of what is on the disk: a stretch whose bytes, or whose record, a fault of the disk lost is written over
itself when it comes again.

A file may be here already: a sample kept in `ready/<video id>/file`, which a run names as it starts (`take_ready`). The
run is given a hard link to it, so nothing is copied, and the run's end removes the run's own name for the file alone.

A file may also be handed over by Google, fetched here and sent by nobody (`handover.py`): its folder says so from the
start (`expect`), takes no stretch, and is told of as an upload is, how much of it is in (`note`), that it is whole
(`keep_whole`) or that it will not come (`lose`).

The file is kept apart from the runs, in `intake/<run id>/`: its stretches are taken whether the run is at work, still
in line or not known here. The run's workflow waits for the whole file (`wait`), and is woken at the wait named `file`
once the last byte is in; its stages then read the file (`file`) and let it go when the run ends (`let_go`). The whole file
of a run a restart cut short goes at that restart (`recover`). What is never finished is removed after
`UNFINISHED_SECONDS`. Standard library only.

A run whose turn has come holds the one turn runs are worked in (`runs.py`) while its file comes in, so the runs in
line wait behind the upload. How long that may last is said here (`patience`): `FILE_TOTAL_SECONDS` from the
workflow's first wait, and never `FILE_IDLE_SECONDS` without a new byte. Three moments are kept apart for it: when
anything of the file was first heard (`startedAt`, which only `forget_old` counts from, since bytes may come long
before the wait), when the workflow first waited (`waitedAt`), and when the last new bytes were on disk (`lastByteAt`).

A run that has ended takes no more of its file, and neither does a file out of that time, whose run may still be in line:
a stretch is then refused as `ended`, looked at before it is read and once more after, so the file a run let go is never
made again and its workflow is never told of a whole file by a run that is over.

    intake/<run id>/about.json    the declared size, the bytes received, the three moments, the wait to wake, whether it was woken
                                  and of a file handed over, that it is one, and the word for one that will not come
    intake/<run id>/file.part     the bytes received so far, in order
    intake/<run id>/file          the whole file, once its last byte is in
    ready/<video id>/file         a sample its operator put here; read and linked to, never written or removed
"""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import traceback
import uuid
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Mapping

from .engine import is_waiting_address
from .runs import RUN_ID, Refused, UploadState

INTAKE, READY = 'intake', 'ready'
VIDEO_ID = re.compile(r'[A-Za-z0-9_-]{11}')
"""A YouTube video's id, matched whole: the name of a ready sample's folder, so no name reaches another folder."""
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
FILE_TOTAL_SECONDS = 7200.0
"""How long a run waits for its whole file, from its workflow's first wait. The workflow's own wait lasts two hours too,
on the engine's clock, so either may run out first: a late file's run says so, and the engine may have stopped waiting."""
FILE_IDLE_SECONDS = 1800.0
"""How long it waits with no new byte, from that wait or from the last stretch kept: a sender gone, not a slow line."""
READ_BYTES = 1024 * 1024
STEP = 'file'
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


def _moment(about: Mapping[str, object], name: str) -> float | None:
    """A moment kept in `about.json`, or None when it is not there. Zero is a moment like any other."""
    value = about.get(name)
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _patience(about: Mapping[str, object] | None, now: float) -> UploadState:
    """How a file stands at `now` for the run that waits for it (`Intake.patience`), from what is kept of it alone.

    What a service older than `waitedAt` and `lastByteAt` kept is read by what it did keep: a wait then began when
    the file was first heard of, and a file already whole counts as whole since its wait."""
    if about and about.get('lost'):
        return 'lost', str(about['lost'])
    if not about or not about.get('resumeUrl'):
        return None
    waited = _moment(about, 'waitedAt')
    if waited is None:
        waited = _moment(about, 'startedAt')
    if waited is None:
        return None
    last = _moment(about, 'lastByteAt')
    if last is None:
        last = waited
    if about.get('total') is not None and about.get('received') == about.get('total'):
        return 'whole', max(0.0, now - last)
    return 'pending', min(waited + FILE_TOTAL_SECONDS, max(waited, last) + FILE_IDLE_SECONDS) - now


def out_of_time(upload: UploadState) -> bool:
    """Whether a file still coming in has had all the time it may take, or will not come; never so for a whole one, nor
    for one nobody waits for. The limit itself is out of time, as it is for the run that waits (`runs.Work._outlast`)."""
    return upload is not None and (upload[0] == 'lost' or (upload[0] == 'pending' and upload[1] <= 0))


def _not_ended() -> bool:
    return False


def run_later(work: Callable[[], None]) -> None:
    threading.Thread(target=work, name='intake-wake', daemon=True).start()


class Intake:
    def __init__(
        self,
        home: Path,
        wake: Wake,
        *,
        room: Callable[[Path], int] = lambda path: shutil.disk_usage(path).free,
        wake_later: Callable[[Callable[[], None]], None] = run_later,
        clock: Callable[[], float] = time.time,
    ) -> None:
        """`wake` calls the engine's wait at its address with a body; `wake_later` runs it away from the request,
        since the engine may take a while to reach its wait."""
        self._root, self._ready = home / INTAKE, home / READY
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

    def patience(self, run_id: str, at: float | None = None) -> UploadState:
        """How a run's file stands at `at`, or now: `pending` with the seconds it may still take, none left at zero or
        under; `whole` with the seconds since its last byte; `lost` with the word for why it will not come; None while
        no workflow waits for it."""
        folder = self._folder(run_id)
        if folder is None:
            return None
        with self._lock:
            about = self._about(folder)
        return _patience(about, self._clock() if at is None else at)

    # ── a stretch ───────────────────────────────────────────────────────────────

    def receive(self, run_id: str, offset: int, total: int, read: Callable[[int], bytes], length: int, *,
                ended: Callable[[], bool] = _not_ended) -> Received:
        """Take one stretch of a run's file: `length` bytes from `read`, to sit at `offset` of a file of `total`.
        What is known is checked before the bytes are read, so a stretch that cannot be taken is not read at all,
        and again once they are, since another try of the same stretch may have been written meanwhile, and the run
        may have ended or its file run out of time: a stretch of either is refused as `ended`, none of it kept.

        `ended` says whether the run takes no more of its file (`Runs.file_end_check`). It is asked under this
        intake's lock, so it must take no lock whose holder may ask the intake anything."""
        folder = self._folder(run_id)
        if folder is None or not _fits(offset, total, length):
            raise Refused('bad-request')
        with self._lock:
            self._check(folder, offset, total, ended)
        stretch = folder / f'{uuid.uuid4().hex}.stretch'
        try:
            self._read_stretch(stretch, read, length)
            with self._lock:
                received = self._place(folder, self._check(folder, offset, total, ended), stretch, offset, total)
        except FileNotFoundError:
            # A run that ends lets its file go, and the bytes of a stretch on its way go with the folder. Anything else
            # that is not there is a fault of the disk, and is told as one.
            if stretch.exists() or not ended():
                raise
            raise Refused('ended') from None
        finally:
            self._drop(stretch, ended)
        if received.complete:
            self._wake_when_whole(run_id)
        return received

    def _drop(self, stretch: Path, ended: Callable[[], bool]) -> None:
        """Remove a stretch's own bytes, written where they go by now or not wanted; and, for a run that has ended, the
        folder they alone kept, or had made again, once its file was let go."""
        stretch.unlink(missing_ok=True)
        if ended():
            with self._lock, suppress(OSError):  # one that still holds anything stays: the run's own end removes it
                stretch.parent.rmdir()

    def _check(self, folder: Path, offset: int, total: int, ended: Callable[[], bool]) -> dict[str, object]:
        """What is known of the file, once the stretch may be read: its run not over and its time not out, the same
        size, nothing missing before it, and room on the disk for a file not begun yet."""
        about = self._about(folder) or {}
        if ended() or out_of_time(_patience(about, self._clock())):
            raise Refused('ended')
        if about.get('handover'):
            raise Refused('conflict')  # Google hands this one over: nobody sends it
        known = about.get('total')
        if known is None:
            if self._room(self._root if self._root.exists() else self._root.parent) < total + ROOM_MARGIN_BYTES:
                raise Refused('no-room')
        elif known != total:
            raise Refused('conflict')
        if offset > int(about.get('received', 0)):
            raise Refused('out-of-order')
        return about

    def _read_stretch(self, stretch: Path, read: Callable[[int], bytes], length: int) -> None:
        """Read the stretch's bytes into a file of their own, all of them; whoever asked removes it, come what may."""
        stretch.parent.mkdir(parents=True, exist_ok=True)
        left = length
        with open(stretch, 'wb') as out:
            while left > 0:
                data = read(min(READ_BYTES, left))
                if not data:
                    raise Refused('cut-short')
                out.write(data)
                left -= len(data)

    def _place(self, folder: Path, about: dict[str, object], stretch: Path, offset: int, total: int) -> Received:
        """Write a stretch read in full where it goes: after the last byte the record names, over whatever a try that failed
        left there, or nowhere when it was written before."""
        received = int(about.get('received', 0))
        length = stretch.stat().st_size
        if offset + length <= received:
            if not self._same_bytes(folder, stretch, offset):
                raise Refused('conflict')
            return Received(received, total)
        if offset != received:
            raise Refused('out-of-order')  # a stretch that overlaps the end is not one this side sends
        whole = (folder / WHOLE).exists()
        if not whole:
            self._write(folder / PART, stretch, received)
        elif not self._same_bytes(folder, stretch, offset):  # the last stretch was placed, and its record not kept
            raise Refused('conflict')
        received += length
        now = self._clock()  # once the bytes are on disk; the last stretch's moment is the file's completion
        about.update(total=total, received=received, lastByteAt=now)
        about.setdefault('startedAt', now)
        if received == total and not whole:
            os.replace(folder / PART, folder / WHOLE)
        self._keep(folder, about)
        return Received(received, total)

    def _write(self, part: Path, stretch: Path, received: int) -> None:
        """Write a stretch right after the first `received` bytes of the file, and nothing after it. Bytes the record names
        and the disk no longer holds are a fault of the disk: the gap is never filled in."""
        with open(part, 'r+b' if received else 'w+b') as written, open(stretch, 'rb') as source:
            if written.seek(0, os.SEEK_END) < received:
                raise OSError(f'the file holds fewer bytes than the {received} its record names')
            written.seek(received)
            written.truncate()
            shutil.copyfileobj(source, written, READ_BYTES)
            written.flush()
            os.fsync(written.fileno())

    def _same_bytes(self, folder: Path, stretch: Path, offset: int) -> bool:
        kept = folder / WHOLE if (folder / WHOLE).is_file() else folder / PART
        with open(kept, 'rb') as written, open(stretch, 'rb') as sent:
            written.seek(offset)
            while chunk := sent.read(READ_BYTES):
                if written.read(len(chunk)) != chunk:
                    return False
        return True

    # ── a sample kept here ──────────────────────────────────────────────────────

    def take_ready(self, run_id: str, video_id: object) -> bool:
        """Give a run the ready sample of `video_id` as its whole file, by a hard link: True when it was given now, False for
        a run whose whole file is here already. Refused('no-sample') when there is none, or when the system does not let
        this service link to it (Linux may not, for a file of another user)."""
        folder = self._folder(run_id)
        if folder is None:
            raise Refused('bad-request')
        sample = self._ready / video_id / WHOLE if isinstance(video_id, str) and VIDEO_ID.fullmatch(video_id) else None
        if sample is None or not sample.is_file():
            raise Refused('no-sample')
        with self._lock:
            whole = folder / WHOLE
            given = not whole.exists()
            if given:
                folder.mkdir(parents=True, exist_ok=True)
                try:
                    os.link(sample, whole)
                except OSError:
                    traceback.print_exc()  # why is the operator's to put right, and is said in this service's log alone
                    raise Refused('no-sample') from None
            about, size, now = self._about(folder) or {}, whole.stat().st_size, self._clock()
            if given or about.get('received') != size:  # or here since before, and its record not kept
                about.update(total=size, received=size, lastByteAt=now)
                about.setdefault('startedAt', now)
                self._keep(folder, about)
        return given

    # ── a file handed over ──────────────────────────────────────────────────────

    def expect(self, run_id: str) -> None:
        """Say that a run's file is handed over by Google: nobody sends it, and `place` is where it goes."""
        self._change(run_id, handover=True)

    def place(self, run_id: str) -> Path:
        """Where the file handed over for a run goes, once all of it is in."""
        folder = self._folder(run_id)
        assert folder is not None  # only a run that was taken is handed a file
        return folder / WHOLE

    def note(self, run_id: str, received: int, total: int) -> None:
        """How much of a file handed over is in. Never all of it: it is whole once it is checked (`keep_whole`)."""
        self._change(run_id, received=min(received, total - 1), total=total, lastByteAt=self._clock())

    def keep_whole(self, run_id: str) -> None:
        """A file handed over is whole and in its place: its workflow is woken, as for the last stretch of an upload."""
        size = self.place(run_id).stat().st_size
        self._change(run_id, received=size, total=size, lastByteAt=self._clock())
        self._wake_when_whole(run_id)

    def lose(self, run_id: str, word: str) -> None:
        """A file handed over will not come, for the plain `word`: its workflow is woken with it, and its run ends with it
        (`patience`). A workflow that has not come to its wait yet is told as it does (`out_of_time`)."""
        about = self._change(run_id, lost=word)
        if not about.get('resumeUrl') or about.get('woken'):
            return
        self._change(run_id, woken=True)
        self._call(run_id, str(about['resumeUrl']), {'runId': run_id, 'step': STEP, 'outcome': 'failed', 'ended': False,
                                                     'error': word, 'findings': {}})

    def _change(self, run_id: str, **said: object) -> dict[str, object]:
        folder = self._folder(run_id)
        assert folder is not None
        with self._lock:
            folder.mkdir(parents=True, exist_ok=True)
            about = self._about(folder) or {}
            about.setdefault('startedAt', self._clock())
            about.update(said)
            self._keep(folder, about)
        return about

    # ── the workflow's wait ─────────────────────────────────────────────────────

    def wait(self, run_id: str, address: object) -> Received | None:
        """Have the whole file wake the run's workflow at `address` (its `$execution.resumeUrl`); at once when it
        is whole already. Asked again, the newest address is the one woken, and the file's time is still counted from
        the first."""
        folder = self._folder(run_id)
        if folder is None or not is_waiting_address(address):
            raise Refused('bad-request')
        with self._lock:
            folder.mkdir(parents=True, exist_ok=True)
            about, now = self._about(folder) or {}, self._clock()
            if not about.get('resumeUrl'):  # the first wait; one kept before `waitedAt` was is counted from `startedAt`
                about['waitedAt'] = now
            about.update(resumeUrl=str(address), woken=False)
            about.setdefault('startedAt', now)
            self._keep(folder, about)
        received = self.state(run_id)
        if received is not None and received.complete:
            self._wake_when_whole(run_id)
        return received

    def _wake_when_whole(self, run_id: str) -> bool:
        """Wake the wait kept for a whole file, once: the mark is set before the call, so a second stretch or a
        second ask never wakes it twice, and set back when the call failed, so a restart tries again. Whether there
        was one to wake."""
        folder = self._folder(run_id)
        with self._lock:
            about = self._about(folder) if folder else None
            if not about or not about.get('resumeUrl') or about.get('woken') or not (folder / WHOLE).is_file():
                return False
            size = (folder / WHOLE).stat().st_size  # the file's own: its record may be the one thing a fault lost
            about['woken'] = True
            self._keep(folder, about)
        body: dict[str, object] = {'runId': run_id, 'step': STEP, 'outcome': 'done', 'ended': False, 'findings': {'bytes': size}}
        self._call(run_id, str(about['resumeUrl']), body)
        return True

    def _call(self, run_id: str, address: str, body: dict[str, object]) -> None:
        folder = self._folder(run_id)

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

    def recover(self, *, ended: Callable[[str], bool] | None = None) -> int:
        """Let go of every whole file whose run is over, then wake every other one whose wait was not woken: a restart, or
        an engine that was down when it came in. How many were woken.

        `ended` says which runs are known to be over, those the restart itself cut short among them (`Runs.recover`,
        which comes first): nothing is left to let their files go, whether their waits were woken or not, and the run's
        end is what its workflow hears, never that its file came in well."""
        if not self._root.is_dir():
            return 0
        whole = [folder.name for folder in self._root.iterdir() if (folder / WHOLE).is_file()]
        over = [run_id for run_id in whole if ended is not None and ended(run_id)]
        # a file on its way from Google goes with its run: the thread that brought it ended with the service
        over += [folder.name for folder in self._root.iterdir()
                 if folder.name not in whole and (self._about(folder) or {}).get('handover') and ended is not None and ended(folder.name)]
        for run_id in over:
            self.let_go(run_id)
        return sum(self._wake_when_whole(run_id) for run_id in whole if run_id not in over)

    # ── letting go ──────────────────────────────────────────────────────────────

    def let_go(self, run_id: str) -> None:
        """Remove a run's file and all that came with it: the run has ended, and the file was the owner's. A ready sample
        loses the run's name for it and nothing else."""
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
