"""The runs this service works on: taken one at a time, each told about as it goes.

One run at a time is the rule the clip era paid for: three encodes at once on a small server starved
each other until none finished. A second run waits its turn and says so.

A run is worked in one of two ways. A single run works all its stages and wakes its workflow once, at its end.
A stepped run (ADR-163) is conducted by its workflow: each stage waits at its gate until the workflow asks for it
(`steps.py`), and wakes that stage's own wait when it ends, with what it found. A stepped run keeps its turn
while it waits at a gate, so runs are still worked one at a time, whole.

A stage may be one its workflow asks for again (`Work.tried`, ADR-165): when its work fails for a reason that
may pass by itself, it wakes its wait with `again` instead of ending the run, and waits to be asked for its
next try. How long to wait before that, and which try is the last, are the workflow's to say.
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import threading
import time
import traceback
from contextlib import contextmanager
from datetime import datetime
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Collection, Iterator, Literal, Mapping, Protocol, TypeVar

from .engine import is_waiting_address
from .kept import DAY_SECONDS, ENDED, MAX_REMEMBERED, MIN_FREE_BYTES, Disk, Keeping, going
from .progress import NAME, Plan, PlanError, Stage
from .reporting import LOG, utc
from .starts import START, Starts, is_start_key
from .steps import ASKED, KNOWN, MOST_TRIES, Steps

Answer = TypeVar('Answer')

# Matched whole (`fullmatch`): a pattern's `$` also matches before a final line break, which would let one through.
RUN_ID = re.compile(r'[A-Za-z0-9_-]{1,64}')
ERROR_CODE = re.compile(r'[a-z0-9-]{1,40}')
OUT_FILE = re.compile(r'clip-[1-9](?:\.mp4|\.jpg|-preview\.mp4|-thumb\.jpg)')
"""What a run may hand out: a finished clip, its poster, the small copy of it a page plays, and its thumbnail
(ADR-167), named by the run, never by what it was asked."""
LENT_FILE = re.compile(r'clip-[1-9]-(?:sound\.ogg|words\.json|frame\.jpg)|hear-[1-9]\d{0,2}\.mp3')
"""What a run may lend while it is worked: a clip's sound, its caption lines with their times, one frame of its
picture, and a chunk of an owner's file to be heard (`clips/hear.py`, ADR-173)."""
HANDED_FILE = re.compile(r'clip-[1-9]-scene')
"""What a run's workflow may hand it while it is worked: a clip's painted thumbnail scene (ADR-167)."""
HANDED_WORDS = re.compile(r'heard-[1-9]\d{0,2}')
"""What a chunk of an owner's file was heard as (ADR-173), a JSON object kept as `<name>.json`."""
HANDED_MAX_BYTES = 8 * 1024 * 1024
"""A painted scene is a few megabytes at most: Google paints a 9:16 picture at 768x1376 or 1536x2752."""
HANDED_PICTURES = {b'\xff\xd8\xff': '.jpg', b'\x89PNG\r\n\x1a\n': '.png'}
"""The pictures a run takes, by their first bytes, and the name each is kept under."""
HANDED_SUFFIXES = (*HANDED_PICTURES.values(), '.json')
MAX_WAITING = 20
BEAT_SECONDS = 5.0
"""A running run speaks at least this often. The control plane calls a run quiet after six missed beats."""
GATE_SECONDS = 600.0
"""How long a stepped run waits at a gate for its workflow to ask for the stage. A workflow asks within a second of
being woken; one that does not ask in ten minutes has stopped (it was edited, or its engine went down), and the run
is let go, failed as `abandoned`, so the next run in line is not held behind it.

One gate may be waited at for longer: the first of a run whose file is still coming in (`Work.stage`, `patience`).
Its workflow is not silent, it waits for that file, so the run keeps the one turn for as long as the intake says a file
may take (`intake.FILE_TOTAL_SECONDS`, `intake.FILE_IDLE_SECONDS`), the runs in line behind it, and then fails as
`file-late`. Once the file is whole its workflow has this gate again to ask in.

A stage whose workflow has long work of its own to do before it asks is given more than one gate (`Work.stage`,
`gates`), and is let go in the same words once they are over."""
RECEIVE = 'receive'
"""The first stage of a run made from its owner's own file (`kinds/owner_file.py`), and what tells such a run from any
other here: its workflow waits for the file before it asks for a stage at all (`Runs.note_file_wait`)."""
Findings = Callable[[], dict[str, object]]
"""What a stage found, in numbers and plain words, for the wait it wakes; asked for only when a wait is woken."""
UploadState = tuple[Literal['pending', 'whole'], float] | tuple[Literal['lost'], str] | None
"""How the file a run waits for stands: `pending` with the seconds it may still take, none left at zero or under;
`whole` with the seconds since its last byte; `lost` with the plain word for why it will not come (`handover.py`); None
while nobody waits for a file."""
Patience = Callable[[float | None], UploadState]
"""Asks for that at a moment of the wall clock, or now for None (`intake.Intake.patience`)."""
FINISHED = ('succeeded', 'failed', 'cancelled')
RESULT = 'result.json'
"""A run's result, written whole as the run ends and before its end is said: a run asked about after a restart is read
back from its folder, this file and its log's last event."""
WORK = 'work'
"""The folder of a run's working files (sections, sound, proxies). Its kind removes it when the run ends; a restart
removes it for a run it cut short. The finished clips are kept elsewhere in the run's folder."""
OUT = 'out'
"""The folder of the clips a run kept, the only files a run hands out (`finished_file`)."""
LENT = 'lent'
"""The folder of what a run lends while it is worked (`Work.lent`, `lent_file`): a clip's sound for the workflow's
model to hear, a frame for it to paint from (ADR-166). It goes when the run ends, and a restart removes it."""
HANDED = 'handed'
"""The folder of what a run's workflow hands it while it is worked (`Runs.hand`, `Work.handed_file`): a clip's painted
thumbnail scene (ADR-167). It goes when the run ends, and a restart removes it."""


def _handed_suffix(name: str, data: bytes) -> str | None:
    """What a handed file is kept as: a scene as the picture its first bytes say, words as JSON when they are a JSON
    object; None for anything else, a name the run does not take included. Only the shape is read here: what the
    words say is read by the stage that takes them (`hear.stitch`)."""
    if HANDED_FILE.fullmatch(name):
        return next((kept for first, kept in HANDED_PICTURES.items() if data.startswith(first)), None)
    if not HANDED_WORDS.fullmatch(name) or len(data) > HANDED_MAX_BYTES:
        return None
    try:
        return '.json' if isinstance(json.loads(data), dict) else None
    except ValueError:
        return None


class Refused(Exception):
    """A request this service will not take. `code` is safe to answer with."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class Failed(Exception):
    """A stage could not do its work. `code` is a short plain word, never a path or a tool's own output."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code if ERROR_CODE.fullmatch(code) else 'unexpected'


class Cancelled(Exception):
    """The run was asked to stop (`Runs.cancel`). Not a stage's failure, so nothing that holds a `Failed` holds it."""


class Kind(Protocol):
    """One kind of run: how it is planned on this server, and how it is done."""

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]: ...

    def do(self, work: 'Work') -> dict[str, object]: ...


@dataclass
class Run:
    id: str
    kind: str
    workflow_id: str
    workflow_name: str | None
    resume_url: str | None
    given: dict[str, object]
    plan: Plan
    accepted_at: float
    status: str = 'queued'
    started_at: float | None = None
    finished_at: float | None = None
    error: str | None = None
    result: dict[str, object] = field(default_factory=dict)
    stepped: bool = False
    """Whether its workflow conducts it a stage at a time (ADR-163)."""
    steps: Steps | None = None
    """A stepped run's gates while it is worked; None for any other run, and for one read back after a restart."""
    resume_step: str | None = None
    """The stage its workflow asked for last: the wait the run's end wakes. Before any stage is asked for, the wait for
    its owner's file when its workflow waits there (`Runs.note_file_wait`), and otherwise None."""
    abandoned: bool = False
    """Its workflow let it go, or never asked for its next stage: nothing waits for its end."""
    abandoned_at: float | None = None
    """When its workflow let it go in so many words (`Runs.abandon`), by the wall clock; None when it never did. A run
    let go while in line is judged by how its file stood then, not by how it stands when its turn comes."""
    cancelled: bool = False
    """Somebody asked for it to stop (`Runs.cancel`): it ends as `cancelled` at the nearest place its work can stop,
    whatever that work did meanwhile."""
    last_try: bool = True
    """Whether the try its workflow asked for last is that stage's last: a failure of it is then the run's,
    whatever it failed for. True until a workflow says otherwise, as one older than tries never does."""
    start_key: str | None = None
    """The key its start was asked for under (`starts.py`); None when it was asked for under none, and
    for a run read back after a restart: its folder still says it."""
    handed: dict[str, dict[str, object]] = field(default_factory=dict)
    """What each stage's ask handed it (`Runs.ask_step`), by the stage's name: what the workflow's own nodes made
    that the stage needs. Forgotten with what was asked when the run ends."""

    def event(self) -> dict[str, object]:
        """The run as the control plane's run event names it (`docs/api.md`). A new report every call."""
        return {
            'runId': self.id,
            'workflowId': self.workflow_id,
            'workflowName': self.workflow_name,
            'status': self.status,
            'startedAt': utc(self.started_at or self.accepted_at),
            'finishedAt': utc(self.finished_at) if self.finished_at else None,
            'error': self.error,
            'progress': self.plan.report(),
        }

    def summary(self) -> dict[str, object]:
        """What the waiting workflow is woken with."""
        return {'runId': self.id, 'outcome': self.status, 'error': self.error, 'result': self.result}

    def end_call(self) -> tuple[str | None, dict[str, object]] | None:
        """Where the run's end wakes its workflow, and with what: for a stepped run, the wait of the stage it was asked
        for last, or the wait for its file before any; for any other run, its one wait. None when nothing waits there:
        no address was given, a stepped run was never asked for a stage, or its workflow let it go."""
        if not self.resume_url or self.abandoned:
            return None
        if not self.stepped:
            return None, self.summary()
        if self.resume_step is None:
            return None
        return self.resume_step, {**self.summary(), 'step': self.resume_step, 'ended': True}


class Work:
    """What a kind is handed to do one run: what was asked, a folder of its own, and a way to say how far it is."""

    def __init__(
        self,
        run: Run,
        folder: Path,
        home: Path,
        tell: Callable[[], None],
        woke: Callable[[str, dict[str, object]], None] | None = None,
        again: Callable[[str, str, int], None] | None = None,
    ) -> None:
        """`woke` wakes the wait of a stage that is done, with what it found; `again` wakes the wait of a stage to
        be asked for once more, with the plain word its try failed for and that try's number."""
        self.given, self.folder, self.home = run.given, folder, home
        self._run, self._plan, self._tell, self._woke, self._again = run, run.plan, tell, woke, again

    def handed(self, stage_id: str) -> Mapping[str, object]:
        """What the workflow handed a stage with its ask (ADR-166): nothing for a stage asked for plainly, for one not
        asked for yet, and for every stage of a run that is not stepped. Read inside the stage, once it is let through."""
        return self._run.handed.get(stage_id, {})

    def handed_file(self, name: str) -> Path | None:
        """What the run's workflow handed it under `name` (`Runs.hand`): a JPEG or a PNG, the JSON of heard words, or None."""
        for suffix in HANDED_SUFFIXES:
            path = self.folder / HANDED / f'{name}{suffix}'
            if path.is_file():
                return path
        return None

    def lent(self) -> Path:
        """The folder of what the run lends while it is worked: a file written here under a name the run may lend
        (`LENT_FILE`) is handed out by `Runs.lent_file` until the run ends."""
        folder = self.folder / LENT
        folder.mkdir(exist_ok=True)
        return folder

    @contextmanager
    def stage(self, stage_id: str, findings: Findings | None = None, *, patience: Patience | None = None,
              gates: int = 1) -> Iterator[None]:
        """Work one stage: it is running inside the block, done after it, failed when the block raises.

        In a stepped run the stage first waits until its workflow asks for it, and once done it wakes that stage's
        wait with `findings` (the run's last stage leaves that to the run's end, which carries its result). With
        `patience` it waits for as long as the file it needs may still take (`_outlast`), and otherwise for `gates`
        times GATE_SECONDS."""
        self._wait_turn(stage_id, patience, gates)
        self._plan.start(stage_id)
        self._tell()
        try:
            yield
        except BaseException:
            self._plan.failed()
            raise
        self._plan.done()
        self._tell()
        self._say_done(stage_id, findings)

    def tried(self, stage_id: str, step: Callable[[], Answer], again: Collection[str],
              findings: Callable[[Answer], dict[str, object]] | None = None) -> Answer:
        """Work a stage its workflow may ask for again: `step` is its work, and `again` the plain words of the
        failures that may pass by themselves (a platform that answers otherwise a minute later).

        In a stepped run, a try that fails with one of those words wakes the stage's wait with `again` and the
        word, and the stage, still at work, waits at its gate for its next try to be asked for. The failure of a
        try said to be the last, a failure with any other word, and every failure of a run that is not stepped,
        is the stage's, as in `stage`. `findings` is handed what `step` answered."""
        self._wait_turn(stage_id)
        self._plan.start(stage_id)
        self._tell()
        try:
            while True:
                try:
                    answer = step()
                    break
                except Failed as failure:
                    if failure.code not in again or not self._asked_again(stage_id, failure.code):
                        raise
        except BaseException:
            self._plan.failed()
            raise
        self._plan.done()
        self._tell()
        self._say_done(stage_id, (lambda: findings(answer)) if findings else None)
        return answer

    def _heed_cancel(self) -> None:
        """Stop here when the run was asked to: called wherever its work can stop."""
        if self._run.cancelled:
            raise Cancelled()

    def _asked_again(self, stage_id: str, word: str) -> bool:
        """Have the workflow ask for the stage's next try, and wait until it has. False when no next try will be
        asked for: the run is not stepped, the try that failed was its last, or the stage has had its tries."""
        self._heed_cancel()
        run, steps = self._run, self._run.steps
        if steps is None or self._again is None or run.abandoned or run.last_try:
            return False
        following = steps.again(stage_id)
        if following is None:
            self._heed_cancel()  # its gates were closed by whoever asked it to stop
            return False
        self._again(stage_id, word, following - 1)
        asked = steps.wait(stage_id, GATE_SECONDS, following)
        self._heed_cancel()
        if asked:
            return True
        run.abandoned = True  # the workflow let the run go, or never asked: nothing is woken
        raise Failed('abandoned')

    def _wait_turn(self, stage_id: str, patience: Patience | None = None, gates: int = 1) -> None:
        self._heed_cancel()
        steps, lost = self._run.steps, None
        if steps is None:
            return
        if patience is None:
            asked = steps.wait(stage_id, GATE_SECONDS * gates)
        else:
            asked, lost = self._outlast(steps, stage_id, patience)
        self._heed_cancel()  # even when it was asked for: a gate already let through stays open once closed
        if asked:
            return
        if lost is None:
            # The workflow let the run go, or never asked: the run fails where it stopped, and nothing is woken.
            self._run.abandoned = True
        # A late or lost file leaves the mark as it is: a workflow still waiting for the file is woken with the run's
        # end, and one that let the run go first is not.
        self._plan.start(stage_id)
        self._plan.failed()
        raise Failed(lost or 'abandoned')

    def _outlast(self, steps: Steps, stage_id: str, patience: Patience) -> tuple[bool, str | None]:
        """Wait at the gate of a stage that needs a file still coming in: whether the stage was asked for, and when it
        was not, the word for a file that was late or lost. The gate is closed before a no is answered, so nobody is let through a
        gate the run has given up on.

        While the file is pending its own time is the limit; once it is whole its workflow has an ordinary gate to ask
        in, from its last byte or from the run's turn, whichever came later; with nobody waiting for a file, an
        ordinary gate. How the file stands is asked again at least once a gate, since stretches come in meanwhile."""
        opened = time.monotonic()
        while True:
            closed = steps.closed  # read first: `Runs.abandon` notes its moment, then closes, so a closed gate has its moment
            upload, gate = patience(self._run.abandoned_at), GATE_SECONDS
            if upload is not None and upload[0] == 'lost':
                steps.close()
                return False, upload[1]
            left = gate - (time.monotonic() - opened)
            if upload is not None:
                left = upload[1] if upload[0] == 'pending' else max(left, gate - upload[1])
            # a stage asked for already is let through whatever time is left: its workflow was told it was taken
            if steps.wait(stage_id, max(0.0, min(left, gate))):
                return True, None
            if closed or left <= 0:
                steps.close()
                return False, 'file-late' if left <= 0 and upload is not None and upload[0] == 'pending' else None

    def _say_done(self, stage_id: str, findings: Findings | None) -> None:
        if self._run.steps is None or self._woke is None or self._run.abandoned or self._run.cancelled \
                or stage_id == self._plan.names()[-1]:  # a cancelled run wakes this wait with its end
            return
        try:
            found = findings() if findings else {}
        except Exception:  # noqa: BLE001 - what a stage found is told, never the reason it fails
            traceback.print_exc()
            found = {}
        self._woke(stage_id, found)

    def at(self, fraction: float) -> None:
        """How far the running stage is. Only noted here: the run's beat is the one voice that reports it,
        so a stage may call this a thousand times a second and the control plane still hears one report a beat.
        A run asked to stop ends here."""
        self._heed_cancel()
        self._plan.at(fraction)

    def skip(self, stage_id: str) -> None:
        self._plan.skip(stage_id)


def _text(value: object, limit: int) -> str | None:
    """A text of a sane length that can be written down, or None. JSON can carry half a character pair, which cannot."""
    if not isinstance(value, str) or not 0 < len(value) <= limit:
        return None
    try:
        value.encode('utf-8')
    except UnicodeEncodeError:
        return None
    return value


def _log_lines(folder: Path) -> list[str]:
    """The lines of a run's log. A crash can cut the last one inside a letter: that letter reads as a stand-in, and
    the line is passed over as cut short, never the whole log refused."""
    try:
        return (folder / LOG).read_text(encoding='utf-8', errors='replace').splitlines()
    except OSError:
        return []


def _event(line: str) -> dict[str, object] | None:
    """The event one line of a run's log holds, or None for a line a crash cut short."""
    try:
        event = json.loads(line)['event']
        int(event['progress']['seq'])
        list(event['progress']['stages'])
    except (ValueError, LookupError, TypeError):
        return None
    return event


def _events(folder: Path) -> list[dict[str, object]]:
    """Every event in a run's log that can be read, in the order written. A line a crash cut short is passed over."""
    return [event for line in _log_lines(folder) if (event := _event(line)) is not None]


def _last_event(folder: Path) -> dict[str, object] | None:
    """The newest event in a run's log that can be read: its last whole line, as the log is written newest last."""
    return next((event for line in reversed(_log_lines(folder)) if (event := _event(line)) is not None), None)


def _ended_view(folder: Path) -> dict[str, object] | None:
    """A run that ended before this service last started, as `Runs.view` answers a run: its log's last event, its
    kind (`run.json`) and its result (`RESULT`). None for a folder that is not an ended run's or cannot be read."""
    if not (folder / ENDED).is_file():
        return None
    try:
        about = json.loads((folder / 'run.json').read_text(encoding='utf-8'))
        result = json.loads((folder / RESULT).read_text(encoding='utf-8'))
        kind, run_id = about['kind'], about['id']
    except (OSError, ValueError, LookupError, TypeError):
        return None
    last = _last_event(folder)
    whole = isinstance(kind, str) and isinstance(result, dict) and run_id == folder.name
    if not whole or last is None or last.get('runId') != run_id or last.get('status') not in FINISHED:
        return None
    return {**last, 'kind': kind, 'result': result}


def _step_name(value: object) -> str | None:
    """A stage's name as a plan names it, or None."""
    return value if isinstance(value, str) and NAME.fullmatch(value) else None


def _about(run: Run) -> dict[str, object]:
    """What a run's folder keeps of it (`run.json`), to end it properly if a restart cuts it short. Never what it was asked."""
    return {'id': run.id, 'kind': run.kind, 'workflowId': run.workflow_id, 'workflowName': run.workflow_name,
            'resumeUrl': run.resume_url, 'acceptedAt': run.accepted_at, 'stepped': run.stepped, 'resumeStep': run.resume_step,
            'cancelled': run.cancelled, START: run.start_key}


def _about_in(about_file: Path) -> dict[str, object]:
    """What a run's folder keeps of it, only under its own name; nothing for one that cannot be read."""
    try:
        about = json.loads(about_file.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return about if isinstance(about, dict) and about.get('id') == about_file.parent.name else {}


def _moment(text: object) -> float | None:
    try:
        return datetime.fromisoformat(str(text).replace('Z', '+00:00')).timestamp()
    except ValueError:
        return None


def _cut_short(
    about_file: Path,
    events: list[dict[str, object]],
    clock: Callable[[], float],
    kinds: Mapping[str, Kind],
    measured: Mapping[str, object],
) -> Run | None:
    """The run a folder holds, ended as failed where its log stops. None when there is no run to end."""
    last = events[-1] if events else None
    try:
        about = json.loads(about_file.read_text(encoding='utf-8'))
        if about['id'] != about_file.parent.name:
            # the id names the folder a run's end is written into and its working files are removed from: a folder
            # is acted on only under its own name
            return None
        if last is not None:
            # newer than every report the log holds, whatever order they were written in
            stages = [Stage.cut_short(said) for said in last['progress']['stages']]
            seq = max(int(event['progress']['seq']) for event in events)
        else:
            # accepted and never told about: its stages are the ones its kind plans, none begun
            stages, seq = kinds[str(about['kind'])].plan({}, measured), 0
        plan = Plan(stages, clock, seq=seq)
        run = Run(
            id=str(about['id']),
            kind=str(about['kind']),
            workflow_id=str(about['workflowId']),
            workflow_name=_text(about.get('workflowName'), 200),
            resume_url=_text(about.get('resumeUrl'), 2000),
            given={},
            plan=plan,
            accepted_at=float(about['acceptedAt']),
            # a folder written before stepped runs were (0.9.0 and older) is a single run's
            stepped=about.get('stepped') is True,
            resume_step=_step_name(about.get('resumeStep')),
            cancelled=about.get('cancelled') is True,
        )
    except (OSError, ValueError, LookupError, TypeError, PlanError):
        return None  # a folder that cannot be read is left as it is: there is no run to end
    run.status, run.error = \
        ('cancelled', None) if run.cancelled else ('failed', f'{plan.stopped_in() or "run"}: interrupted')
    # its start is the one it reported, so the control plane's record of it does not move
    run.started_at = (_moment(last.get('startedAt')) if last else None) or run.accepted_at
    run.finished_at = time.time()
    return run


class Runs:
    def __init__(
        self,
        home: Path,
        kinds: Mapping[str, Kind],
        tell: Callable[[Run], None],
        ended: Callable[[Run], None],
        clock: Callable[[], float] = time.monotonic,
        *,
        wake: Callable[[Run, dict[str, object]], None] | None = None,
        keeping: Keeping = Keeping(),
        disk: Callable[[Path], Disk] = shutil.disk_usage,
    ) -> None:
        """`ended` is handed every run once its end is said; `wake`, a stepped run's stage once it is done, with what
        the stage's wait is woken with."""
        self._home, self._kinds, self._tell, self._ended, self._clock = home, kinds, tell, ended, clock
        self._wake = wake
        self._runs: dict[str, Run] = {}
        self._starts = Starts()
        self._waiting: queue.Queue[Run] = queue.Queue()
        self._lock = threading.Lock()
        self._keeping, self._disk = keeping, disk
        self._pruning = threading.Lock()  # a run's end and a start on a short disk may both remove
        self._said_over = self._said_many = False
        self._worker = threading.Thread(target=self._work, name='runs', daemon=True)

    def start(self) -> None:
        self._worker.start()

    def measured(self) -> dict[str, object]:
        """What the last server check measured here; empty before the first one."""
        try:
            data = json.loads((self._home / 'measured.json').read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def accept(self, body: object) -> tuple[Run, bool]:
        """Take a run, or hand back the one already known by that id: starting twice starts once. A start under a key
        that already began a run is refused, whatever id it comes with (`starts.py`)."""
        if not isinstance(body, dict) or not isinstance(body.get('run'), dict):
            raise Refused('bad-request')
        about, given, stepped = body['run'], body.get('input') or {}, body.get('stepped', False)
        run_id, workflow_id, kind_name = _text(about.get('id'), 64), _text(about.get('workflowId'), 200), _text(body.get('kind'), 40)
        if not run_id or not RUN_ID.fullmatch(run_id) or not workflow_id or not isinstance(given, dict) or not isinstance(stepped, bool):
            raise Refused('bad-request')
        start_key = given.get(START)
        if start_key is not None and not is_start_key(start_key):
            raise Refused('bad-request')
        given = {name: value for name, value in given.items() if name != START}
        if self._short_of_room():
            self._prune()  # what has aged since the last run ended may go now
        with self._lock:
            known = self._runs.get(run_id)
            if known is not None:
                return known, False
            if self._starts.has(start_key):
                raise Refused('already-started')
            kind = self._kinds.get(kind_name or '')
            if kind is None:
                raise Refused('unknown-kind')
            if self._waiting.qsize() >= MAX_WAITING:
                raise Refused('busy')
            if self._short_of_room():
                raise Refused('no-room')
            run = Run(
                id=run_id,
                kind=kind_name or '',
                workflow_id=workflow_id,
                workflow_name=_text(about.get('workflowName'), 200),
                resume_url=_text(about.get('resumeUrl'), 2000),
                given=given,
                plan=Plan(kind.plan(given, self.measured()), self._clock),
                accepted_at=time.time(),
                stepped=stepped,
                start_key=start_key,
            )
            if stepped:
                run.steps = Steps(run.plan.names())
            try:
                self._remember(run)
            except OSError:
                # nothing of the run is kept: the engine asks again and must not be told the run is known
                raise Refused('unavailable') from None
            self._runs[run_id] = run
            self._starts.keep(start_key, run_id)
        self._say(run)
        self._waiting.put(run)
        return run, True

    def _say(self, run: Run) -> None:
        """Tell about a run. Telling never stops the work: what could not be told is noted in this service's log."""
        try:
            self._tell(run)
        except Exception:  # noqa: BLE001 - a full disk or a broken link is not the run's failure
            traceback.print_exc()

    def _close(self, run: Run) -> None:
        """Hand a finished run to whoever waits for it. A failure there never stops the next run."""
        try:
            self._ended(run)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _close_all(self, runs: list[Run]) -> None:
        for run in runs:
            self._close(run)

    def _remember(self, run: Run) -> None:
        """What is needed to end the run properly if a restart cuts it short. Never what was asked for."""
        folder = self._home / 'runs' / run.id
        folder.mkdir(parents=True, exist_ok=True)
        # The folder may hold an earlier run under the same id, kept since it ended, and that run's mark would have
        # a restart pass this one over. The mark goes first, so this run's facts are never on disk beside it; and
        # with it everything else that run left, so none of it is ever read back or handed out as this one's: its
        # result, its log, its clips and any working file.
        (folder / ENDED).unlink(missing_ok=True)
        (folder / RESULT).unlink(missing_ok=True)
        (folder / LOG).unlink(missing_ok=True)
        for left in (OUT, WORK, LENT, HANDED):
            if (folder / left).exists():
                shutil.rmtree(folder / left)  # one that cannot be removed refuses the run: nothing is taken over it
        (folder / 'run.json').write_text(json.dumps(_about(run), ensure_ascii=False), encoding='utf-8')

    def ask_step(self, run_id: str, step: str, address: object, attempt: object = 1, last: object = True,
                 given: object = None) -> tuple[Run, bool]:
        """Let a stepped run's stage through, and have its end wake the wait at `address` (`$execution.resumeUrl`).
        Asked again, the stage is answered as known and starts nothing twice: an engine may try its call again.

        `attempt` is which try of the stage this is, 1 unless the stage asked to be asked again (`Work.tried`), and
        `last` whether its workflow will ask for no other: a try that is not the last may be answered `again`.
        `given` is what the workflow hands the stage, an object the stage reads itself (`Work.handed`); it is
        taken with the ask that lets the stage through, never with one answered as known."""
        a_try = isinstance(attempt, int) and not isinstance(attempt, bool) and 1 <= attempt <= MOST_TRIES
        if not is_waiting_address(address) or not a_try or not isinstance(last, bool) or not isinstance(given, (dict, type(None))):
            raise Refused('bad-request')
        with self._lock:
            run = self._runs.get(run_id) if RUN_ID.fullmatch(run_id) else None
            if run is None:
                raise Refused('not-found')
            if not run.stepped:
                raise Refused('not-stepped')
            answer = run.steps.ask(step, attempt) if run.steps is not None else 'ended'
            if answer not in (ASKED, KNOWN):
                raise Refused(answer)
            if answer == ASKED:
                run.last_try = last
                run.handed[step] = dict(given or {})
            if answer == ASKED or step == run.resume_step:  # an earlier stage asked again never takes the wait back
                run.resume_step, run.resume_url = step, str(address)
                self._note(run)
        return run, answer == ASKED

    def note_file_wait(self, run_id: str, step: str, address: object) -> bool:
        """Have the end of a run made from its owner's file wake the wait its workflow waits for the file at, named
        `step`, until a stage is asked for: a run whose file is late says so there. Asked again, the newest address is
        the one woken. Whether it was noted: it is not for a run this service does not know, one of another kind, one a
        stage has been asked of (that stage's wait is the one its end wakes), or one that is over or let go."""
        if not is_waiting_address(address):
            raise Refused('bad-request')
        with self._lock:
            run = self._runs.get(run_id)
            if run is None or run.steps is None or run.steps.closed or run.plan.names()[0] != RECEIVE:
                return False
            if run.resume_step not in (None, step):
                return False
            run.resume_step, run.resume_url = step, str(address)
            self._note(run)
            return True

    def knows(self, run_id: str) -> bool:
        """Whether this service holds the run in mind: one in line, at work, or ended since it last started."""
        with self._lock:
            return run_id in self._runs

    def file_end_check(self, run_id: str) -> Callable[[], bool]:
        """A way to ask, as often as needed, whether a run takes no more of its file: it has ended, its workflow let it
        go, or its gates are closed. For a run not held in mind, whether its folder says it ended (`ENDED`); never so
        for an id nobody knows, since a file may be sent before its run is.

        The run is looked up here, once, and the lock let go: the answer takes no lock of the registry's, so the
        intake may ask it under its own."""
        if not RUN_ID.fullmatch(run_id):
            return lambda: False
        with self._lock:
            run = self._runs.get(run_id)
        if run is None:
            return (self._home / 'runs' / run_id / ENDED).is_file
        return lambda: run.status in FINISHED or run.abandoned or (run.steps is not None and run.steps.closed)

    def hand(self, run_id: str, name: str, data: bytes) -> Run:
        """Keep what a stepped run's workflow hands it while the run is worked: a clip's painted thumbnail scene
        (ADR-167), only a JPEG or a PNG by its first bytes, or what a chunk was heard as (ADR-173), only a JSON object;
        under a name the run takes (`_handed_suffix`), for a run at work; the same name again replaces what it held. Kept whole or not at all, and gone when the run ends."""
        suffix = _handed_suffix(name, data)
        if suffix is None or len(data) > HANDED_MAX_BYTES:
            raise Refused('bad-request')
        with self._lock:  # held over the write: the run's end removes what it was handed only after it
            run = self._runs.get(run_id) if RUN_ID.fullmatch(run_id) else None
            if run is None:
                raise Refused('not-found')
            if not run.stepped:
                raise Refused('not-stepped')
            if run.steps is None or run.status in FINISHED:
                raise Refused('ended')
            folder = self._home / 'runs' / run.id / HANDED
            folder.mkdir(exist_ok=True)
            for kept in HANDED_SUFFIXES:
                (folder / f'{name}{kept}').unlink(missing_ok=True)
            part = folder / f'{name}{suffix}.part'
            part.write_bytes(data)
            os.replace(part, folder / f'{name}{suffix}')
        return run

    def abandon(self, run_id: str) -> Run:
        """Let a stepped run go, at its workflow's word (its workflow failed): it fails at its next gate, or at once
        while it waits at one, and nothing is woken. A stage already at work is finished first. A run whose gates are
        closed, let go before or given up on at a gate, is refused as `ended`: only the first word counts."""
        with self._lock:
            run = self._runs.get(run_id) if RUN_ID.fullmatch(run_id) else None
            if run is None:
                raise Refused('not-found')
            if not run.stepped:
                raise Refused('not-stepped')
            if run.steps is None or run.status in FINISHED or run.steps.closed:
                raise Refused('ended')
            run.abandoned, run.abandoned_at = True, time.time()  # both before the gate closes: its waiter reads them then
            run.steps.close()
        return run

    def cancel(self, run_id: str) -> Run:
        """Stop a run at a person's word, by its id or by the key it was started under: one still in line ends at once
        and is never worked; one at work ends as `cancelled` at the nearest place its work can stop (a gate, or its next
        word on how far it is); what it made goes with it. Asked twice it is answered twice; one that ended otherwise is
        refused as `ended`."""
        if not RUN_ID.fullmatch(run_id):
            raise Refused('not-found')
        with self._lock:
            named = self._starts.run_of(run_id)
            run = self._runs.get(named)
            if run is None:  # one that ended before this service last started is known by its folder alone
                raise Refused('ended' if (self._home / 'runs' / named / ENDED).is_file() else 'not-found')
            if run.cancelled:
                return run
            if run.status in FINISHED:
                raise Refused('ended')
            in_line = run.status == 'queued'
            run.cancelled = True
            if in_line:
                run.status, run.finished_at = 'cancelled', time.time()  # its turn, when it comes, passes it by
            self._note(run)  # a restart from here on ends it as cancelled too
            if run.steps is not None:
                run.steps.close()
        if in_line:
            try:
                self._end(run, 'cancelled')
            finally:  # on a thread of its own: waking its workflow may take retries, and whoever asked is waiting
                threading.Thread(target=self._close, args=(run,), name='cancelled', daemon=True).start()
        return run

    def _note(self, run: Run) -> None:
        """Keep a stepped run's newest wait in its folder, whole or not at all: a restart wakes that wait. One that
        cannot be kept is noted in this service's log; a restart then wakes the wait before it, which no longer waits."""
        folder = self._home / 'runs' / run.id
        part = folder / 'run.json.part'
        try:
            part.write_text(json.dumps(_about(run), ensure_ascii=False), encoding='utf-8')
            os.replace(part, folder / 'run.json')
        except OSError:
            print(f'run {run.id}: its newest wait could not be kept on disk', flush=True)

    def _woke(self, run: Run, step: str, findings: dict[str, object]) -> None:
        """Wake the wait of a stepped run's stage that is done. A failure there never stops the run: it waits at its
        next gate, and the workflow that was not woken waits out its limit."""
        self._wake_with(run, {'runId': run.id, 'step': step, 'outcome': 'done', 'ended': False, 'findings': findings})

    def _woke_again(self, run: Run, step: str, word: str, attempt: int) -> None:
        """Wake the wait of a stage to be asked for once more: the try that failed, and the plain word it failed
        for. A wait that is not woken waits out its limit, and the stage its gate's, as after any stage."""
        self._wake_with(run, {'runId': run.id, 'step': step, 'outcome': 'again', 'ended': False, 'error': word,
                              'try': attempt, 'findings': {}})

    def _wake_with(self, run: Run, body: dict[str, object]) -> None:
        if self._wake is None:
            return
        try:
            self._wake(run, body)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _keep_result(self, run: Run) -> None:
        """Write a finished run's result into its folder, whole or not at all, before its end is said: a restart that
        comes after its end then still answers for it. One that cannot be written is noted in this service's log."""
        folder = self._home / 'runs' / run.id
        part = folder / f'{RESULT}.part'
        try:
            part.write_text(json.dumps(run.result, ensure_ascii=False), encoding='utf-8')
            os.replace(part, folder / RESULT)
        except (OSError, TypeError, ValueError):
            print(f'run {run.id}: its result could not be kept on disk; after a restart it is not found', flush=True)

    def _mark_ended(self, run_id: str) -> None:
        """Note on disk that a run's end has been said, as its log's last line says it: a restart then leaves its folder unread."""
        try:
            (self._home / 'runs' / run_id / ENDED).touch()
        except OSError:
            print(f'run {run_id}: its end could not be noted on disk; the next start reads its log again', flush=True)

    def _short_of_room(self) -> bool:
        return self._disk(self._home).free < MIN_FREE_BYTES

    def _prune(self) -> None:
        """Remove the folders of ended runs the service may no longer keep: the oldest while their bytes are over the
        ceiling (`kept.going`). None goes for how many there are: that is only said. A run with no `ENDED` mark
        waits or works, and is neither counted nor touched."""
        with self._pruning:
            found = going(self._home, self._keeping, self._disk(self._home).total, time.time())
            for folder in found.over:
                self._remove(folder)
            self._say_over(found.left_bytes, found.ceiling)
            self._say_many(len(found.ended) - len(found.over))

    def _remove(self, folder: Path) -> None:
        """Remove an ended run's folder, and forget the run and the key it was started under with it."""
        try:
            shutil.rmtree(folder)
        except OSError:
            print(f'run {folder.name}: its folder could not be removed', flush=True)
            return
        with self._lock:
            run = self._runs.get(folder.name)
            if run is not None and run.status in FINISHED:
                del self._runs[folder.name]
            self._starts.forget(folder.name)

    def _say_over(self, left: int, ceiling: int) -> None:
        """Say once, until the ceiling has been met again, that it cannot be met without removing a young run or
        the newest one."""
        if left > ceiling and not self._said_over:
            print(f'kept runs hold {left / 1024**3:.1f} GB, over their ceiling of {ceiling / 1024**3:.1f} GB, and no more '
                  f'may be removed: the newest and those that ended less than {self._keeping.min_seconds / DAY_SECONDS:g} '
                  'days ago stay. Raise UWU_KEPT_RUNS_MAX_GB, lower UWU_KEPT_RUNS_MIN_DAYS, or give the disk more room.',
                  flush=True)
        self._said_over = left > ceiling

    def _say_many(self, count: int) -> None:
        """Say once, until there are fewer again, that more ended runs are kept than MAX_REMEMBERED."""
        if count > MAX_REMEMBERED and not self._said_many:
            print(f'{count} ended runs are kept, more than {MAX_REMEMBERED}: none is removed for their number. Their '
                  'folders stay on the disk until the ceiling on their bytes, or whoever runs this server, removes them.',
                  flush=True)
        self._said_many = count > MAX_REMEMBERED

    def recover(self) -> int:
        """End, as failed, every run a restart cut short, and say so: nothing is left looking alive.

        Only the logs of runs whose end was never noted are read; every folder says the key its run was started under,
        so a start asked for again after a restart is still known. Their ends are said here, and their
        working files removed (a clips run's are hundreds of megabytes); their workflows are woken on a thread
        of their own, so the service can listen at once rather than after the last of them has been woken.
        """
        cut_short, measured = [], self.measured()
        for about_file in sorted((self._home / 'runs').glob('*/run.json')):
            with self._lock:
                self._starts.read_back(_about_in(about_file))
            if (about_file.parent / ENDED).exists():
                continue
            events = _events(about_file.parent)
            if events and events[-1].get('status') in FINISHED:
                self._mark_ended(about_file.parent.name)  # it ended before ends were noted on disk
                continue
            run = _cut_short(about_file, events, self._clock, self._kinds, measured)
            if run is not None:
                cut_short.append(run)
        for run in cut_short:
            with self._lock:
                self._runs[run.id] = run
            self._keep_result(run)
            self._say(run)
            for left in (WORK, LENT, HANDED, *((OUT,) if run.cancelled else ())):
                shutil.rmtree(self._home / 'runs' / run.id / left, ignore_errors=True)
            self._mark_ended(run.id)
        self._prune()
        if cut_short:
            threading.Thread(target=self._close_all, args=(cut_short,), name='recover', daemon=True).start()
        return len(cut_short)

    def view(self, run_id: str) -> dict[str, object] | None:
        """Where a run is, and once it has ended its result; None for a run this service does not know. A run is asked
        about by its id, or by the key it was started under.

        A run this service holds in mind is answered from there; one that ended before it last started is read back
        from its folder. The folder is read under the lock a run is taken under, so a run started again under the
        same id is never read half replaced. One asked to stop says `stopping` until it has."""
        if not RUN_ID.fullmatch(run_id):
            return None
        with self._lock:
            run_id = self._starts.run_of(run_id)
            run = self._runs.get(run_id)
            if run is None:
                return _ended_view(self._home / 'runs' / run_id)
        ended = run.status in FINISHED
        return {**run.event(), 'kind': run.kind, 'result': run.result if ended else {},
                **({'stopping': True} if run.cancelled and not ended else {})}

    def finished_file(self, run_id: str, name: str) -> Path | None:
        """A file an ended run made, by its plain name (`clip-2.mp4`, `clip-2.jpg`); None for anything else.

        Only an ended run's: a clip still being written is not there to be read. The name is matched whole and
        joined to the run's own folder, so no name can reach another folder."""
        if not RUN_ID.fullmatch(run_id) or not OUT_FILE.fullmatch(name):
            return None
        folder = self._home / 'runs' / run_id
        path = folder / OUT / name
        return path if (folder / ENDED).exists() and path.is_file() else None

    def lent_file(self, run_id: str, name: str) -> Path | None:
        """A file a run lends while it is worked, by its plain name (`clip-2-sound.ogg`); None for anything else.

        Only of a run at work: the folder it lends from is removed as the run ends, before its end is said, and
        when a run is taken under the same id. The name is matched whole and joined to that folder, so no name
        can reach another."""
        if not RUN_ID.fullmatch(run_id) or not LENT_FILE.fullmatch(name):
            return None
        path = self._home / 'runs' / run_id / LENT / name
        return path if path.is_file() else None

    def _work(self) -> None:
        while True:
            run = self._waiting.get()
            try:
                self._do(run)
            except Exception:  # noqa: BLE001 - nothing one run does may stop the next
                traceback.print_exc()

    def _beat(self, run: Run, stop: threading.Event) -> None:
        while not stop.wait(BEAT_SECONDS):
            self._say(run)

    def _do(self, run: Run) -> None:
        folder = self._home / 'runs' / run.id
        with self._lock:
            if run.status != 'queued':
                return  # it was asked to stop while it was in line, and has ended already
            run.status, run.started_at = 'running', time.time()
        folder.mkdir(parents=True, exist_ok=True)
        self._say(run)
        stop = threading.Event()
        beat = threading.Thread(target=self._beat, args=(run, stop), name='beat', daemon=True)
        result: dict[str, object] = {}
        status, error = 'failed', 'run: unexpected'
        try:
            beat.start()  # inside the try: a thread that cannot start ends the run as failed, never leaves it running
            work = Work(run, folder, self._home, lambda: self._say(run), lambda step, found: self._woke(run, step, found),
                        lambda step, word, attempt: self._woke_again(run, step, word, attempt))
            result = self._kinds[run.kind].do(work)
            status, error = 'succeeded', None
        except Cancelled:
            pass  # `_end` says so, as it does of a run whose work met something else on its way to a stop
        except Failed as failure:
            error = f'{run.plan.stopped_in() or "run"}: {failure.code}'
        except Exception:  # noqa: BLE001 - whatever a stage raises, the run ends as failed and says where
            traceback.print_exc()
            error = f'{run.plan.stopped_in() or "run"}: unexpected'
        finally:
            stop.set()
            if beat.ident is not None:
                beat.join()
            try:
                self._end(run, status, error, result)  # the beat is silent now: nothing speaks over the end
            finally:
                # Last, so whoever waits for the run finds the rest of its end done. Whatever the bookkeeping meets
                # still reaches the worker's log, but never leaves the workflow to wait out its whole limit.
                self._close(run)

    def _end(self, run: Run, status: str, error: str | None = None, result: dict[str, object] | None = None) -> None:
        """End a run: its end set in one piece, what goes with it removed, its result kept, and its end said once and
        noted. A run asked to stop ends as cancelled and keeps nothing it made, whatever its work did meanwhile."""
        folder = self._home / 'runs' / run.id
        with self._lock:  # after any hand at work or any word to stop, and every later one finds the run ended
            if run.cancelled:
                status, error, result = 'cancelled', None, None
            # in one piece: no event shows a run ended without its end time, or failed without its error
            run.status, run.error, run.result, run.finished_at = status, error, result or {}, time.time()
            run.given, run.handed = {}, {}  # what was asked for, and handed to its stages, is not kept once the work is over
            for left in (LENT, HANDED, *((OUT, WORK) if run.cancelled else ())):
                shutil.rmtree(folder / left, ignore_errors=True)  # and nothing it lent, or was handed, outlives it
        if run.steps is not None:
            run.steps.close()  # a stage asked for from now on is refused as `ended`; one asked again is known
        # On disk before it is said: a restart after the end is said finds the result beside the event saying it.
        self._keep_result(run)
        self._say(run)
        self._mark_ended(run.id)
        self._forget_old()

    def _forget_old(self) -> None:
        """Keep the newest finished runs in mind and forget the older, whose folders answer for them: a service runs
        for months."""
        with self._lock:
            finished = [run_id for run_id, run in self._runs.items() if run.status in FINISHED]
            for run_id in finished[:-MAX_REMEMBERED]:
                del self._runs[run_id]
        self._prune()
