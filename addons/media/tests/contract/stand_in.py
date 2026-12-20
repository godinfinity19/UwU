"""A stand-in for the media service in the Long to Shorts contract test (run.sh, ADR-163).

It is the service's own runs, gates, doors and wake-ups (`uwu_media.runs`, `.api`, `.engine`), started as
`__main__` starts them, with kinds that do no media work: a clips run walks the clips kind's own stages, a few
seconds each, and leaves one small file per clip; a hooks run has one stage. What a run is given steers it:
`stage_seconds` a stage, `count` its clips, `fail_at` a stage that fails, `refuse_step` a stage whose ask is
refused, `again` how many times its first stage may not be read yet (ADR-165). A clips run says back what it was
given and how often its first stage was tried (`standIn`), for the test to read what the workflow sent.
It runs inside the media image, on the throwaway engine's network, as `uwu-media`. Never beside a real engine.
"""

from __future__ import annotations

import sys
import time
from typing import Mapping

from uwu_media.api import serve
from uwu_media.engine import ResumeError, resume
from uwu_media.kinds.clips import STAGES
from uwu_media.progress import Stage
from uwu_media.reporting import EventLog, Outlets
from uwu_media.runs import OUT, Failed, Refused, Run, Runs, Work
from uwu_media.settings import SettingsError, load, prepare_home

LONGEST_STAGE_SECONDS = 30
MOST_CLIPS = 9
MOST_REFUSALS = 9
NOT_YET = 'stand-in-not-yet'
"""The word the first stage fails with while it may not be read yet: the one a workflow may ask again after."""
CLIP = b'stand-in clip '
"""What a stand-in clip holds, followed by its number: the test reads it back through the clip door."""


def _seconds(given: Mapping[str, object]) -> float:
    value = given.get('stage_seconds', 1)
    return float(value) if isinstance(value, (int, float)) and 0 <= value <= LONGEST_STAGE_SECONDS else 1.0


def _count(given: Mapping[str, object]) -> int:
    value = given.get('count', 2)
    return value if isinstance(value, int) and 1 <= value <= MOST_CLIPS else 2


def _refusals(given: Mapping[str, object]) -> int:
    value = given.get('again', 0)
    return value if isinstance(value, int) and 0 <= value <= MOST_REFUSALS else 0


def _work(given: Mapping[str, object], name: str) -> None:
    time.sleep(_seconds(given))
    if given.get('fail_at') == name:
        raise Failed('injected')


class StandInClips:
    """The clips kind's stages, in its order, each a sleep; the clips are written while it 'renders'."""

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        return [Stage(id=name, expected=_seconds(given)) for name in STAGES]

    def do(self, work: Work) -> dict[str, object]:
        out = work.folder / OUT
        out.mkdir(parents=True, exist_ok=True)
        count = _count(work.given)
        tries = 0

        def read() -> str:
            nonlocal tries
            tries += 1
            _work(work.given, STAGES[0])
            if tries <= _refusals(work.given):
                raise Failed(NOT_YET)
            return STAGES[0]

        # the first stage as the clips kind works it: a failure that may pass is asked about again
        work.tried(STAGES[0], read, {NOT_YET}, lambda name: {'standIn': name})
        for name in STAGES[1:]:
            with work.stage(name, lambda name=name: {'standIn': name}):
                _work(work.given, name)
                if name == 'render':
                    for n in range(1, count + 1):
                        (out / f'clip-{n}.mp4').write_bytes(CLIP + str(n).encode())
        clips = [{'n': n, 'file': f'clip-{n}.mp4', 'bytes': len(CLIP) + len(str(n))} for n in range(1, count + 1)]
        said = {'tries': tries, 'quality': work.given.get('quality'), 'seconds': work.given.get('seconds')}
        return {'format': 'clips', 'clips': clips, 'dropped': [], 'standIn': said}


class StandInHooks:
    """A burn of hook lines: one stage, worked in one piece."""

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        return [Stage(id='burn', expected=_seconds(given))]

    def do(self, work: Work) -> dict[str, object]:
        with work.stage('burn'):
            time.sleep(_seconds(work.given))
        return {'format': 'clips', 'clips': []}


class StandInRuns(Runs):
    """The service's runs, refusing the ask for a stage a run was told to refuse, as a stage it no longer takes."""

    def ask_step(self, run_id: str, step: str, address: object, attempt: object = 1, last: object = True,
                 given: object = None) -> tuple[Run, bool]:
        known = self._runs.get(run_id)
        if known is not None and known.given.get('refuse_step') == step:
            raise Refused('injected')
        return super().ask_step(run_id, step, address, attempt, last, given)


def main() -> int:
    try:
        settings = load()
        prepare_home(settings.home)
    except SettingsError as error:
        print(f'settings: {error}', file=sys.stderr, flush=True)
        return 2

    def woken(run: Run, step: str | None, body: dict[str, object]) -> bool:
        try:
            return bool(run.resume_url) and resume(settings.engine_url, str(run.resume_url), settings.key, body, suffix=step)
        except ResumeError:
            return False

    def ended(run: Run) -> None:
        call = run.end_call()
        if call is not None and not woken(run, *call):
            print(f'run {run.id}: the engine did not take its end', flush=True)

    def stage_done(run: Run, body: dict[str, object]) -> None:
        if not woken(run, str(body['step']), body):
            print(f'run {run.id}: the engine did not take the end of {body["step"]}', flush=True)

    runs = StandInRuns(settings.home, {'clips': StandInClips(), 'hooks': StandInHooks()},
                       Outlets(EventLog(settings.home).write).tell, ended, wake=stage_done)
    runs.recover()
    runs.start()
    print(f'stand-in listening on {settings.port}', flush=True)
    serve(settings.port, settings.key, runs)
    return 0


if __name__ == '__main__':
    sys.exit(main())
