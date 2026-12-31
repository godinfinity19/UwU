"""A stand-in for the media service in the Long to Shorts contract test (run.sh, ADR-163).

A run on its owner's file walks that lane's stages (ADR-173), its file taken in by the service's own intake, and
lends chunks of "sound"; a clips run asked to lend does so as the service does. Every sound holds SOUND_MARK and
every word WORD_MARK, for the test to look for in what the engine keeps; the model is played here (`gateway`).

It is the service's own runs, gates, doors and wake-ups (`uwu_media.runs`, `.api`, `.engine`), started as
`__main__` starts them, with kinds that do no media work: a clips run walks the clips kind's own stages, a few
seconds each, and leaves one small file per clip; a hooks run has one stage. What a run is given steers it:
`stage_seconds` a stage, `count` its clips, `fail_at` a stage that fails, `refuse_step` a stage whose ask is
refused, `again` how many times its first stage may not be read yet (ADR-165). A clips run says back what it was
given, what its words stage was handed for the captions' spelling, and how often its first stage was tried (`standIn`),
for the test to read what the workflow sent.
It runs inside the media image, on the throwaway engine's network, as `uwu-media`. Never beside a real engine.
"""

from __future__ import annotations

import json
import sys
import time
from typing import Mapping

from uwu_media.api import serve
from uwu_media.engine import ResumeError, resume
from uwu_media.intake import STEP, Intake
from uwu_media.kinds import owner_file
from uwu_media.kinds.clips import STAGES
from uwu_media.progress import Stage
from uwu_media.reporting import EventLog, Outlets
from uwu_media.runs import OUT, Failed, Refused, Run, Runs, Work
from uwu_media.sending import Answer
from uwu_media.settings import SettingsError, load, prepare_home

LONGEST_STAGE_SECONDS = 30
MOST_CLIPS = 9
MOST_REFUSALS = 9
NOT_YET = 'stand-in-not-yet'
"""The word the first stage fails with while it may not be read yet: the one a workflow may ask again after."""
CLIP = b'stand-in clip '
"""What a stand-in clip holds, followed by its number: the test reads it back through the clip door."""


SOUND_MARK = b'uwu-the-owners-sound-7f3a'
WORD_MARK = 'uwuSpokenByTheOwner7f3a'
SOUND = SOUND_MARK * 2000
FRAME_MARK = b'uwu-the-presenters-face-7f3a'
SCENE_MARK = b'uwu-a-painted-face-7f3a'
FRAME = b'\xff\xd8\xff' + FRAME_MARK * 2000
SCENE = b'\x89PNG\r\n\x1a\n' + SCENE_MARK * 2000
CHUNKS = 2


def gateway(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
    return Answer(*_answered(body))


def _answered(body: bytes) -> tuple[int, bytes]:
    """The model's gateway, played: it answers a shape only when what it was sent is the run's sound, or its frame for a
    scene, which it answers with the picture itself, as the gateway does."""
    if b'name="shape"\r\n\r\nscene' in body:
        return (200, SCENE) if FRAME_MARK in body else (400, b'{"refused":"frame"}')
    if SOUND_MARK not in body:
        return 400, b'{"refused":"sound"}'
    if b'name="shape"\r\n\r\nwords' in body:
        words = [{'w': WORD_MARK, 's': i, 'e': i + 0.5} for i in range(200)]
        return 200, json.dumps({'words': words}).encode()
    if b'name="shape"\r\n\r\nhook' in body:
        return (200, b'{"n":1,"hook":"uwu-stand-in-hook"}') if WORD_MARK.encode() in body else (400, b'{"refused":"lines"}')
    n = int(body.split(b'name="n"\r\n\r\n')[1].split(b'\r\n')[0])
    return 200, json.dumps({'n': n, 'ok': True, 'seal': 's', 'words': 'two words', 'band': 'top', 'lettering': 'plain'}).encode()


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


def _lend_clips(work: Work, count: int) -> None:
    """What the service lends of each clip (`clips._lend`, `_inspect`): its sound, its lines and a frame."""
    for n in range(1, count + 1):
        (work.lent() / f'clip-{n}-sound.ogg').write_bytes(b'OggS' + SOUND)
        said = {'n': n, 'seconds': 30, 'lines': [{'i': i, 'from': i, 'to': i + 1, 'text': WORD_MARK} for i in range(1, 50)]}
        (work.lent() / f'clip-{n}-words.json').write_text(json.dumps(said), encoding='utf-8')
        (work.lent() / f'clip-{n}-frame.jpg').write_bytes(FRAME)


class StandInClips:
    """The clips kind's stages, in its order, each a sleep; the clips are written while it 'renders'."""

    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        names = owner_file.STAGES if owner_file.is_owner_file(given) else STAGES
        return [Stage(id=name, expected=_seconds(given)) for name in names]

    def _owner_file(self, work: Work) -> dict[str, object]:
        """The owner's file lane as far as the moments: received, its sound lent in chunks, then chosen from."""
        with work.stage('receive', lambda: {'standIn': 'receive'}):
            _work(work.given, 'receive')
        with work.stage('hear', lambda: {'chunks': [{'n': n} for n in range(1, CHUNKS + 1)]}):
            _work(work.given, 'hear')
            for n in range(1, CHUNKS + 1):
                (work.lent() / f'hear-{n}.mp3').write_bytes(b'ID3' + SOUND)
        with work.stage('pick', lambda: {'standIn': 'pick'}):
            _work(work.given, 'pick')
        return {'format': 'clips', 'clips': [], 'dropped': []}

    def do(self, work: Work) -> dict[str, object]:
        if owner_file.is_owner_file(work.given):
            return self._owner_file(work)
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
        found = [{'n': n, 'dropped': None, 'frame': 'face'} for n in range(1, count + 1)]
        for name in STAGES[1:]:
            with work.stage(name, lambda name=name: {'standIn': name, 'clips': found}):
                _work(work.given, name)
                if name == 'words' and work.handed('words').get('lend') is True:
                    _lend_clips(work, count)
                if name == 'render':
                    for n in range(1, count + 1):
                        (out / f'clip-{n}.mp4').write_bytes(CLIP + str(n).encode())
        clips = [{'n': n, 'file': f'clip-{n}.mp4', 'bytes': len(CLIP) + len(str(n))} for n in range(1, count + 1)]
        said = {'tries': tries, 'quality': work.given.get('quality'), 'seconds': work.given.get('seconds'),
                'spell': work.handed('words').get('spell')}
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

    def file_whole(address: str, body: dict[str, object]) -> None:
        if not resume(settings.engine_url, address, settings.key, body, suffix=STEP):
            raise ConnectionError('the engine did not take the whole file')

    runs = StandInRuns(settings.home, {'clips': StandInClips(), 'hooks': StandInHooks()},
                       Outlets(EventLog(settings.home).write).tell, ended, wake=stage_done)
    runs.recover()
    runs.start()
    print(f'stand-in listening on {settings.port}', flush=True)
    serve(settings.port, settings.key, runs, intake=Intake(settings.home, file_whole), send=gateway)
    return 0


if __name__ == '__main__':
    sys.exit(main())
