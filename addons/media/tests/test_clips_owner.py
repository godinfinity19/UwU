"""A clips run on its owner's own file (ADR-173, YT-9): received, matched, heard in chunks its workflow hears, and
cut on this server. YouTube is never asked anything, and the file goes when the run ends however it ends.

The steps are the same fakes as the clips kind's own tests (`test_clips_kind.Steps`); what is tested here is the
lane's own stages, their order, what the run asks of the file, how long its first gate waits for one still coming in
(`ReceiveGateTest`: the service's own door, runs and intake, over a real socket), what that door takes of a file whose
run is over (`OverTest`), and what a restart wakes (`RestartTest`).
"""
import http.client
import json
import os
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator
from unittest import mock

from tests import test_api
from tests.run_lifetime import ClosingRuns, release
from tests.test_clips_kind import Steps, clip_number, is_small, moments
from tests.test_steps import Three, waiting
from uwu_media import __main__ as entry
from uwu_media import api
from uwu_media import intake as intake_module
from uwu_media import runs as runs_module
from uwu_media.clips import hear, local, verify
from uwu_media.intake import Intake
from uwu_media.kinds import clips as kind
from uwu_media.kinds import owner_file
from uwu_media.progress import Plan, Stage
from uwu_media.reporting import EventLog
from uwu_media.runs import LENT_FILE, Failed, Run, Work
from uwu_media.settings import Settings
from uwu_media.steps import Steps as Gates

OWNER = {'fileSizeBytes': 812_334_112, 'durationMs': 1_500_000}
GIVEN = {'link': 'https://www.youtube.com/watch?v=abcdefghijk', 'source': 'owner-file', 'owner': OWNER}
SECONDS = 1500.0
"""Twenty-five minutes: three chunks of ten minutes at most."""


def heard(chunk: int) -> dict:
    """What a chunk was heard as, on its own clock: a word every half second of its first five minutes."""
    return {'words': [{'w': f'w{chunk}', 't0': 2.0 + i * 0.5, 't1': 2.3 + i * 0.5} for i in range(600)]}


class Files:
    """The intake as the kind sees it: a run's whole file, or none, and the runs whose file it let go."""

    def __init__(self, file: Path | None) -> None:
        self.whole, self.gone = file, []

    def file(self, run_id: str) -> Path | None:
        return self.whole

    def patience(self, run_id: str, at: float | None = None) -> None:
        return None

    def let_go(self, run_id: str) -> None:
        self.gone.append(run_id)


class OwnerFileFakes(unittest.TestCase):
    """The lane's tools replaced by fakes, for the kind worked by hand and for the whole service alike: `file` is the
    owner's file as the run finds it."""

    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__('shutil').rmtree(self.home, ignore_errors=True))
        self.file = self.home / 'the-owners-file'
        self.checked: list[Path] = []
        self.cut: list[tuple[str, float, float]] = []
        self.chunks: list[str] = []

    def fake(self, steps: Steps, match: str | Failed = 'original') -> None:
        for patch in steps.patches() + self.patches(steps, match):
            patch.start()
            self.addCleanup(patch.stop)

    def patches(self, steps: Steps, match: str | Failed) -> list:
        def check(file, owned, *, log):
            self.checked.append(Path(file))
            if isinstance(match, Failed):
                raise match
            return match

        def cut_chunks(file, folder, chunks, *, log):
            for chunk in chunks:
                (Path(folder) / chunk.name).write_bytes(b'mp3')
                self.chunks.append(chunk.name)
            return [Path(folder) / chunk.name for chunk in chunks]

        def cut(small):
            def step(file, start, end, target, *, log):
                target = Path(target)
                steps.asked[clip_number(target)] = (start, end)
                self.cut.append(('small' if small else 'section', round(start, 3), round(end, 3)))
                steps._maybe_fail('small' if is_small(target) else 'fetch', target)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b'section')
            return step

        def never(*_, **__):
            raise AssertionError('YouTube is never asked anything on an owner file')

        def picked(words, heatmap, duration, **_):
            self.picked = (words, heatmap, duration)
            return moments(steps.count)

        return [
            mock.patch.object(verify, 'check', check),
            mock.patch.object(hear, 'cut', cut_chunks),
            mock.patch.object(local, 'cut_section', cut(False)),
            mock.patch.object(local, 'cut_small', cut(True)),
            mock.patch.object(kind.media, 'probe', lambda media, **_: (
                {'duration': SECONDS, 'width': 1920, 'height': 1080, 'fps': 30.0, 'start': 0.0, 'picture_start': 0.0}
                if Path(media) == self.file else
                {'duration': 80.0, 'width': 3840, 'height': 2160, 'fps': 30.0, 'start': 0.0, 'picture_start': 6.0})),
            mock.patch.object(kind.youtube, 'fetch_facts', never),
            mock.patch.object(kind.youtube, 'fetch_section', never),
            mock.patch.object(kind.pick, 'pick', picked),
        ]


class OwnerFileLaneTest(OwnerFileFakes):
    def setUp(self) -> None:
        super().setUp()
        self.file.write_bytes(b'the video')
        self.files = Files(self.file)

    def start(self, steps: Steps, given: dict | None = None, *, chunks_heard: tuple = (1, 2, 3), match: str | Failed = 'original'):
        clips = kind.Clips('http://203.0.113.7:12323', jobs=steps.cleaner, files=self.files)
        given = dict(GIVEN) if given is None else given
        run = Run(id='r1', kind='clips', workflow_id='w', workflow_name=None, resume_url=None, given=given,
                  plan=Plan(clips.plan(given, {})), accepted_at=0.0)
        folder = self.home / 'runs' / 'r1'
        (folder / 'handed').mkdir(parents=True)
        for n in chunks_heard:
            (folder / 'handed' / f'heard-{n}.json').write_text(json.dumps(heard(n)), encoding='utf-8')
        self.fake(steps, match)
        return clips, run, folder, Work(run, folder, self.home, lambda: None)

    def test_the_plan_receives_and_hears_the_file_where_a_link_run_reads_youtube(self):
        clips = kind.Clips('', files=self.files)
        self.assertEqual([stage.id for stage in clips.plan(GIVEN, {})],
                         ['receive', 'hear', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'])
        self.assertEqual([stage.id for stage in clips.plan({'link': GIVEN['link']}, {})][0], 'fetch-info')

    def test_three_clips_are_made_from_the_owners_file_and_its_heard_words_and_the_file_goes_at_the_end(self):
        steps = Steps()
        clips, run, folder, work = self.start(steps)
        result = clips.do(work)
        self.assertEqual([c['file'] for c in result['clips']], ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
        self.assertEqual(self.checked, [self.file], 'the file is matched to what YouTube said of it, once')
        self.assertEqual(self.chunks, ['hear-1.mp3', 'hear-2.mp3', 'hear-3.mp3'])
        words, heatmap, duration = self.picked
        self.assertEqual((heatmap, duration), ([], SECONDS))
        self.assertEqual(len(words), 1800, 'every chunk heard, each word once, on the video clock')
        self.assertEqual(words[600], {'t0': 598.0 + 2.0, 't1': 598.0 + 2.3, 'w': 'w2'})
        self.assertEqual(self.cut[:2], [('section', 24.0, 102.0), ('small', 24.0, 102.0)],
                         'each section is cut from the file with the lead and tail a fetched one has')
        self.assertTrue(all(s['state'] == 'done' for s in run.plan.report()['stages']))
        self.assertEqual(self.files.gone, ['r1'])

    def test_a_file_that_never_arrived_fails_at_receive_and_nothing_is_heard(self):
        self.files.whole = None
        clips, run, folder, work = self.start(Steps())
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'no-file')
        self.assertEqual((self.checked, self.chunks), ([], []))
        self.assertEqual(self.files.gone, ['r1'])

    def test_a_file_that_is_not_the_channels_video_fails_at_receive(self):
        clips, run, folder, work = self.start(Steps(), match=Failed('file-does-not-match'))
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'file-does-not-match')
        self.assertEqual(self.chunks, [])
        failed_stage = [s['id'] for s in run.plan.report()['stages'] if s['state'] == 'failed']
        self.assertEqual(failed_stage, ['receive'])
        self.assertEqual(self.files.gone, ['r1'], 'a file that is not the video is not kept either')

    def test_a_chunk_its_workflow_never_handed_fails_the_pick_with_no_transcript(self):
        clips, run, folder, work = self.start(Steps(), chunks_heard=(1, 3))
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'no-transcript')
        self.assertEqual([s['id'] for s in run.plan.report()['stages'] if s['state'] == 'failed'], ['pick'])

    def test_the_chunks_are_lent_by_name_and_served_as_mp3(self):
        clips, run, folder, work = self.start(Steps(), chunks_heard=())
        with self.assertRaises(Failed):
            clips.do(work)
        for name in ('hear-1.mp3', 'hear-80.mp3', 'hear-999.mp3'):
            self.assertTrue(LENT_FILE.fullmatch(name), name)
        for name in ('hear-0.mp3', 'hear-1000.mp3', 'hear-01.mp3', 'hear-1.ogg', 'clip-1-sound.mp3'):
            self.assertFalse(LENT_FILE.fullmatch(name), name)
        self.assertEqual(api.FILE_TYPES['.mp3'], 'audio/mpeg')

    def gates(self, given: dict) -> dict[str, float]:
        """How many gates each stage of a stepped run is waited for, its workflow asking for each as soon as it may."""
        waited: dict[str, float] = {}

        class Asked(Gates):
            def wait(self, name: str, seconds: float, attempt: int = 1) -> bool:
                waited[name] = seconds / runs_module.GATE_SECONDS
                self.ask(name, attempt)
                return super().wait(name, 0.0, attempt)

        clips, run, folder, work = self.start(Steps(), given)
        run.stepped, run.steps = True, Asked(run.plan.names())
        clips.do(work)
        return {name: round(gates, 1) for name, gates in waited.items()}

    def test_an_owner_files_pick_and_every_store_wait_two_gates_and_no_other_stage_does(self):
        self.assertEqual(self.gates(GIVEN), {'receive': 1, 'hear': 1, 'pick': 2, 'fetch': 1, 'words': 1, 'frame': 1, 'render': 1,
                                             'inspect': 1, 'store': 2})

    def test_a_links_pick_waits_one_gate_since_nothing_is_heard_before_it(self):
        with mock.patch.object(OwnerFileFakes, 'patches', lambda *_: []):  # the link's own fakes alone
            self.assertEqual(self.gates({'link': GIVEN['link']}), {'fetch-info': 1, 'pick': 1, 'fetch': 1, 'words': 1, 'frame': 1, 'render': 1,
                                                                   'inspect': 1, 'store': 2})

    def test_a_run_without_the_owners_record_fails_before_the_file_is_read(self):
        given = {k: v for k, v in GIVEN.items() if k != 'owner'}
        clips, run, folder, work = self.start(Steps(), given)
        with self.assertRaises(Failed) as failed:
            clips.do(work)
        self.assertEqual(failed.exception.code, 'bad-owner-record')
        self.assertEqual(self.checked, [])


FILE_BYTES = b'twelve bytes'
"""An owner's whole file here, sent in stretches of four."""
TICK = 0.05
"""What two clocks may differ by when one measures what the other waited: Windows moves both sixteen milliseconds at a time."""


class OwnerFileService(OwnerFileFakes):
    """The lane as its workflow meets it: a run opened, its file sent in stretches, and each stage asked for, all
    through the service's door. Run 41 is made from its owner's file; run 42, when a test starts it, holds the one
    turn runs are worked in while 41 waits for its own."""

    call, declared, fetch = test_api.ApiTest.call, test_api.ApiTest.declared, test_api.ApiTest.fetch
    works = True
    """Whether the service works the runs it takes. One that does not is stopped, as by a crash, with its runs in line."""

    def setUp(self) -> None:
        super().setUp()
        self.file = self.home / 'intake' / '41' / 'file'
        self.behind = 0.0
        """How many seconds the intake's clock stands behind the wall clock."""
        self.turn = threading.Condition()
        self.file_wakes: list[tuple[str, dict]] = []
        self.woken: list[tuple[str, str | None, dict]] = []
        """What woke the waits of run 41's stages: the address, the stage, and the body."""
        self.ended: dict[str, Run] = {}
        self.end_calls: list[tuple[str, str | None, str | None, dict]] = []
        """The runs whose end wakes a wait: the run, the address, the wait's name, and the body."""
        steps = Steps()
        self.fake(steps)
        self.three = Three()
        self.intake = Intake(self.home, lambda address, body: self.file_wakes.append((address, body)),
                             room=lambda _path: 1 << 40, wake_later=lambda work: work(), clock=self.clock)
        log = EventLog(self.home)
        self.kinds = {'clips': kind.Clips('', jobs=steps.cleaner, files=self.intake), 'three': self.three}
        self.runs = ClosingRuns(self.home, self.kinds, lambda run: log.write(run.id, run.event()), self.end, wake=self.wake)
        if self.works:
            self.runs.start()
            self.addCleanup(release, self.runs, '41', '42')
        self.addCleanup(self.three.hold.set)  # first: a held stage ends before its run is let go
        self.server = api.Server(('127.0.0.1', 0), test_api.KEY, self.runs, intake=self.intake)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'

    def clock(self) -> float:
        return time.time() - self.behind

    def wake(self, run: Run, body: dict[str, object]) -> None:
        with self.turn:
            self.woken.append((str(run.resume_url), run.resume_step, body))
            self.turn.notify_all()

    def end(self, run: Run) -> None:
        self.ended[run.id] = run
        call = run.end_call()
        if call is not None:
            self.end_calls.append((run.id, run.resume_url, *call))

    def open_run(self, **asked: object) -> None:
        opened = {'kind': 'clips', 'run': {'id': '41', 'workflowId': 'uwuContentRepost', 'resumeUrl': waiting('41')},
                  'input': {**GIVEN, 'owner': {'fileSizeBytes': len(FILE_BYTES), 'durationMs': 1_500_000}, **asked}, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)

    def until_running(self) -> None:
        deadline = time.monotonic() + 5
        while self.call('GET', '/v1/runs/41')[1]['status'] == 'queued':
            self.assertLess(time.monotonic(), deadline, 'the run did not get its turn')
            time.sleep(0.01)

    def wait_for_file(self, n: int = 1) -> None:
        status, body = self.call('POST', '/v1/intake/41/wait', {'resumeUrl': waiting('41', n)})
        self.assertEqual((status, body['waiting']), (200, True))

    def send(self, offset: int) -> tuple[int, dict]:
        return self.call('POST', f'/v1/intake/41?offset={offset}&total={len(FILE_BYTES)}', raw=FILE_BYTES[offset:offset + 4])

    def refused(self, offset: int) -> tuple[int, dict]:
        """What the stretch at `offset` is answered when none of it is to be read: it is named, and never sent."""
        return self.declared(f'/v1/intake/41?offset={offset}&total={len(FILE_BYTES)}', 4)

    def ask(self, stage: str, n: int) -> None:
        answer = self.call('POST', f'/v1/runs/41/steps/{stage}', {'resumeUrl': waiting('41', n)})
        self.assertEqual(answer[0], 202, (stage, answer))

    def woken_with(self, count: int) -> dict:
        """What the `count`th stage woke its wait with, once it has."""
        with self.turn:
            self.assertTrue(self.turn.wait_for(lambda: len(self.woken) >= count, 10), 'the stage did not wake its wait')
            return self.woken[count - 1][2]

    def closed(self, run_id: str = '41') -> Run:
        self.assertTrue(self.runs.wait_closed(run_id, 10), f'run {run_id} was not closed')
        return self.ended[run_id]

    def noted(self, run_id: str = '41') -> tuple[str | None, str | None]:
        """The wait a restart would wake for the run, as its folder keeps it."""
        about = json.loads((self.home / 'runs' / run_id / 'run.json').read_text(encoding='utf-8'))
        return about['resumeStep'], about['resumeUrl']

    def restart(self) -> ClosingRuns:
        """A second service over the same home, not yet recovered: what a restart of this one finds."""
        return ClosingRuns(self.home, self.kinds, lambda run: None, self.end)

    @contextmanager
    def limits(self, *, gate: float = 600.0, idle: float = 1800.0, total: float = 7200.0) -> Iterator[None]:
        """The three limits in a test's own seconds; one a test does not name stays the service's, far past the test."""
        with mock.patch.object(runs_module, 'GATE_SECONDS', gate), mock.patch.object(intake_module, 'FILE_IDLE_SECONDS', idle), \
                mock.patch.object(intake_module, 'FILE_TOTAL_SECONDS', total):
            yield

    def late_at(self, n: int) -> list[tuple[str, str, str, dict]]:
        """The one call a late file's run makes: its end, at the file wait whose address is the `n`th."""
        return [('41', waiting('41', n), 'file', {'runId': '41', 'step': 'file', 'outcome': 'failed', 'error': 'receive: file-late',
                                                  'result': {}, 'ended': True})]

    def ends(self) -> list[tuple[str, str | None, str | None, dict]]:
        return [call for call in self.end_calls if call[0] == '41']

    def queue_behind_42(self) -> None:
        """Run 42 held at work, and run 41 in line behind it with its workflow waiting for the file."""
        self.three.hold.clear()
        opened = {'kind': 'three', 'run': {'id': '42', 'workflowId': 'w', 'resumeUrl': waiting('42')}, 'input': {}}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)
        self.assertTrue(self.three.in_render.wait(5))
        self.open_run()
        self.wait_for_file()

    def let_42_end(self) -> None:
        self.assertEqual(self.call('GET', '/v1/runs/41')[1]['status'], 'queued', 'nothing is said of a run before its turn')
        self.three.hold.set()
        self.assertEqual(self.closed('42').status, 'succeeded')


class ReceiveGateTest(OwnerFileService):
    """How long the run's first gate waits for its file, and what it says when the file does not come."""

    def test_a_file_still_coming_in_past_the_ordinary_gate_is_waited_for_and_its_clips_are_made(self) -> None:
        with mock.patch.object(runs_module, 'GATE_SECONDS', 0.4):  # restored as the last stretch is answered
            self.open_run()
            self.until_running()
            self.wait_for_file()
            began = time.monotonic()
            for offset in (0, 4, 8):
                if offset:
                    time.sleep(0.4)
                answer = self.send(offset)
                self.assertEqual(answer, (200, {'received': offset + 4, 'total': 12, 'complete': offset == 8}),
                                 f'the run says {self.runs.view("41")["error"]}')
            sent_for = time.monotonic() - began
        self.assertGreaterEqual(sent_for, 0.7)
        self.assertEqual(self.file_wakes, [(waiting('41', 1), {'runId': '41', 'step': 'file', 'outcome': 'done', 'ended': False,
                                                               'findings': {'bytes': 12}})])
        time.sleep(1.0)
        self.assertEqual(self.call('GET', '/v1/runs/41')[1]['progress']['stages'][0]['state'], 'pending')

        self.ask('receive', 2)
        self.assertEqual(self.woken_with(1)['findings'], {'match': 'original', 'seconds': 1500.0, 'height': 1080})
        self.ask('hear', 3)
        self.assertEqual(self.woken_with(2)['findings'], {'chunks': [{'n': 1}, {'n': 2}, {'n': 3}]})
        for n in (1, 2, 3):
            self.assertEqual(self.call('POST', f'/v1/runs/41/hand/heard-{n}', raw=json.dumps(heard(n)).encode())[0], 200)
        for count, stage in enumerate(('pick', 'fetch', 'words', 'frame', 'render', 'inspect'), start=3):
            self.ask(stage, count + 1)
            self.assertEqual((self.woken_with(count)['step'], self.woken[count - 1][2]['outcome']), (stage, 'done'))
        self.ask('store', 9)
        self.closed()

        status, view = self.call('GET', '/v1/runs/41')
        self.assertEqual((status, view['status'], view['error']), (200, 'succeeded', None))
        self.assertEqual([(stage['id'], stage['state']) for stage in view['progress']['stages']],
                         [(name, 'done') for name in ('receive', 'hear', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store')])
        for n in (1, 2, 3):
            self.assertEqual(self.fetch(f'/v1/files/41/clip-{n}.mp4'), (200, 'video/mp4', b'x' * 1000))
        self.assertEqual(self.checked, [self.file], 'the file the stretches made is the one matched')
        self.assertFalse((self.home / 'intake' / '41').exists(), 'the file goes as the run ends')
        self.assertEqual([(run_id, address, step, body['outcome']) for run_id, address, step, body in self.end_calls],
                         [('41', waiting('41', 9), 'store', 'succeeded')])

    def test_a_run_on_a_ready_sample_needs_no_upload_and_leaves_the_sample_where_it_is(self) -> None:
        sample = self.home / 'ready' / 'abcdefghijk' / 'file'
        sample.parent.mkdir(parents=True)
        sample.write_bytes(FILE_BYTES)
        self.open_run(ready='abcdefghijk')
        self.until_running()
        self.assertEqual(self.file_wakes, [])
        self.wait_for_file()
        self.assertEqual([(address, body['findings']) for address, body in self.file_wakes], [(waiting('41', 1), {'bytes': 12})])
        self.ask('receive', 2)
        self.woken_with(1)
        self.assertEqual(self.checked, [self.file], 'the sample is matched to its record like any other file')
        self.assertTrue(os.path.samefile(self.file, sample))
        self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {})[0], 200)
        self.closed()
        self.assertFalse(self.file.parent.exists())
        self.assertEqual(sample.read_bytes(), FILE_BYTES)

    # ── when the file does not come, or nobody asks ─────────────────────────────

    def test_a_run_whose_workflow_never_waits_for_the_file_is_let_go_at_the_ordinary_gate(self) -> None:
        with self.limits(gate=0.4, idle=3.0, total=6.0):
            self.open_run()
            self.send(0)  # bytes with no wait are not a workflow waiting
            run = self.closed()
        self.assertEqual((run.status, run.error, run.abandoned), ('failed', 'receive: abandoned', True))
        self.assertLess(run.finished_at - run.started_at, 2.0)
        self.assertEqual(self.ends(), [])
        self.assertEqual([stage['state'] for stage in self.runs.view('41')['progress']['stages']], ['failed'] + ['pending'] * 8)

    def test_a_whole_file_whose_receive_is_never_asked_for_has_one_ordinary_gate_from_its_last_byte(self) -> None:
        with self.limits(gate=0.5, idle=5.0, total=10.0):
            self.open_run()
            self.until_running()
            self.wait_for_file()
            for offset in (0, 4):
                self.send(offset)
            time.sleep(0.8)  # past the gate the run opened with
            whole_at = time.time()
            self.send(8)
            run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: abandoned', True))
        self.assertGreaterEqual(run.finished_at - whole_at, 0.5 - TICK)
        self.assertLess(run.finished_at - whole_at, 3.0, 'the time a file still to come had is over')
        self.assertEqual((len(self.file_wakes), self.ends()), (1, []))

    def test_a_file_never_begun_is_late_from_the_first_wait_and_says_so_at_the_newest(self) -> None:
        with self.limits(gate=0.4, idle=1.2):
            self.open_run()
            self.until_running()
            waited_at = time.time()
            self.wait_for_file(1)
            time.sleep(0.6)
            self.wait_for_file(2)
            self.assertEqual(self.noted(), ('file', waiting('41', 2)))
            run = self.closed()
        self.assertEqual((run.status, run.error, run.abandoned), ('failed', 'receive: file-late', False))
        self.assertGreaterEqual(run.finished_at - waited_at, 1.2 - TICK)
        self.assertEqual((self.ends(), self.file_wakes, self.woken), (self.late_at(2), [], []))
        self.assertEqual([stage['state'] for stage in self.runs.view('41')['progress']['stages']], ['failed'] + ['pending'] * 8)
        self.assertEqual(self.call('POST', '/v1/runs/41/steps/receive', {'resumeUrl': waiting('41', 3)}), (409, {'error': 'ended'}))
        self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {}), (409, {'error': 'ended'}), 'and there is nothing to let go')
        self.assertIsNotNone(run.end_call(), 'nor does a word that came after its end take the call back')

    def test_a_file_that_stops_coming_is_late_from_its_last_new_stretch(self) -> None:
        with self.limits(gate=0.4, idle=1.0):
            self.open_run()
            self.until_running()
            self.wait_for_file()
            time.sleep(0.6)
            self.send(0)
            last_at = time.time()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: file-late', False))
        self.assertGreaterEqual(run.finished_at - last_at, 1.0 - 2 * TICK)
        self.assertEqual(self.ends(), self.late_at(1))
        self.assertFalse((self.home / 'intake' / '41').exists(), 'what came of it goes with the run')

    def test_a_file_still_coming_when_its_whole_time_is_over_is_late_all_the_same(self) -> None:
        now = [1000.0]  # the intake's clock, moved by hand: how many stretches fit in a real second is the machine's affair
        with self.limits(gate=0.4, idle=1.0, total=1.8), mock.patch.object(self.intake, '_clock', lambda: now[0]):
            self.queue_behind_42()  # so its wait is kept before its gate opens, however slow the machine
            self.let_42_end()
            for kept in range(3):
                now[0] += 0.5
                self.assertEqual(self.call('POST', f'/v1/intake/41?offset={kept}&total=1000', raw=b'x')[0], 200)
            self.assertFalse(self.runs.wait_closed('41', 0.6), 'its stretches keep it past the idle time, and past an ordinary gate')
            now[0] += 0.31  # past its whole time, and well inside the idle time of its last byte
            run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: file-late', False))
        self.assertEqual(self.ends(), self.late_at(1))

    def test_a_run_let_go_before_its_file_is_late_is_abandoned_at_once_and_wakes_nobody(self) -> None:
        self.open_run()
        self.until_running()
        self.wait_for_file()
        self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {}), (200, {'runId': '41', 'abandoned': True}))
        run = self.closed()
        self.assertEqual((run.error, run.abandoned, self.ends()), ('receive: abandoned', True, []))

    def test_a_run_let_go_once_its_file_was_late_says_the_file_was_and_still_wakes_nobody(self) -> None:
        # the intake's clock stands hours behind the wall clock the run is let go by, so the gate itself has not run
        # out: what ends the wait is the workflow's word, said after the file's time
        self.behind = 10_000.0
        self.open_run()
        self.until_running()
        self.wait_for_file()
        self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {})[0], 200)
        run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: file-late', True))
        self.assertIsNone(run.end_call())
        self.assertEqual((self.ends(), self.file_wakes), ([], []))

    def test_receive_asked_for_before_any_file_still_fails_as_no_file_and_its_own_wait_hears_the_end(self) -> None:
        self.open_run()
        self.until_running()
        self.wait_for_file(1)
        self.ask('receive', 2)
        run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: no-file', False))
        self.assertEqual([(address, step, body['error']) for _, address, step, body in self.ends()],
                         [(waiting('41', 2), 'receive', 'receive: no-file')])

    def test_a_wait_for_the_file_asked_again_never_takes_the_end_back_from_a_stage(self) -> None:
        self.open_run()
        self.until_running()
        self.assertEqual(self.noted(), (None, waiting('41')))
        self.wait_for_file(1)
        self.assertEqual(self.noted(), ('file', waiting('41', 1)))
        for offset in (0, 4, 8):
            self.send(offset)
        self.ask('receive', 2)
        self.woken_with(1)
        self.wait_for_file(3)
        self.assertEqual(self.noted(), ('receive', waiting('41', 2)))
        self.assertEqual([address for address, _ in self.file_wakes], [waiting('41', 1), waiting('41', 3)],
                         'the wait itself is woken as ever: the file is whole')

    def test_a_restart_while_the_file_comes_in_wakes_the_wait_for_it(self) -> None:
        self.open_run()
        self.until_running()
        self.wait_for_file(1)
        self.wait_for_file(2)
        ended: list[Run] = []
        restarted = ClosingRuns(self.home, {'clips': kind.Clips('', files=self.intake)}, lambda run: None, ended.append)
        self.addCleanup(release, restarted, '41')
        self.assertEqual(restarted.recover(), 1)
        self.assertTrue(restarted.wait_closed('41'))
        step, body = ended[0].end_call()
        self.assertEqual((ended[0].resume_url, step, body['outcome'], body['ended']), (waiting('41', 2), 'file', 'failed', True))

    def test_only_a_run_made_from_its_owners_file_is_noted_as_waiting_for_one(self) -> None:
        self.assertEqual(owner_file.STAGES[0], runs_module.RECEIVE, 'the stage that tells such a run')
        opened = {'kind': 'three', 'run': {'id': '42', 'workflowId': 'w', 'resumeUrl': waiting('42')}, 'input': GIVEN, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)
        self.assertEqual(self.call('POST', '/v1/intake/42/wait', {'resumeUrl': waiting('42', 1)})[0], 200)
        self.assertEqual(self.noted('42'), (None, waiting('42')))
        self.assertEqual(self.call('POST', '/v1/intake/77/wait', {'resumeUrl': waiting('77', 1)}), (200, {'runId': '77', 'waiting': True}))
        self.assertEqual(self.runs.view('77'), None, 'a file may be waited for with no run known here')
        self.assertEqual(self.call('POST', '/v1/intake/42/wait', {'resumeUrl': 'https://elsewhere.example/x'}), (400, {'error': 'bad-request'}))

    # ── behind another run ──────────────────────────────────────────────────────

    def test_a_file_late_while_its_run_was_in_line_ends_the_run_as_its_turn_comes(self) -> None:
        with self.limits(idle=0.4):
            self.queue_behind_42()
            self.send(0)
            time.sleep(0.6)
            self.let_42_end()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: file-late', False))
        self.assertLess(run.finished_at - run.started_at, 2.0, 'at once, with an ordinary gate of ten minutes')
        self.assertEqual(self.ends(), self.late_at(1))

    def test_a_file_whole_long_before_its_runs_turn_leaves_it_a_whole_gate_from_that_turn(self) -> None:
        with self.limits(gate=0.6):
            self.queue_behind_42()
            for offset in (0, 4, 8):
                self.send(offset)
            time.sleep(0.9)
            self.assertEqual(len(self.file_wakes), 1)
            self.let_42_end()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned, self.ends()), ('receive: abandoned', True, []))
        self.assertGreaterEqual(run.finished_at - run.started_at, 0.6 - TICK)
        self.assertLess(run.finished_at - run.started_at, 3.0)

    def test_a_run_let_go_in_line_is_judged_by_when_it_was_let_go_and_not_by_when_its_turn_came(self) -> None:
        with self.limits(idle=0.5):
            self.queue_behind_42()
            self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {})[0], 200)
            time.sleep(0.8)
            self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {}), (409, {'error': 'ended'}), 'the first word is the one that counts')
            self.let_42_end()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned, self.ends(), self.file_wakes), ('receive: abandoned', True, [], []))

    def test_a_run_let_go_in_line_after_its_file_was_late_says_the_file_was(self) -> None:
        with self.limits(idle=0.4):
            self.queue_behind_42()
            time.sleep(0.6)
            self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {})[0], 200)
            self.let_42_end()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned, self.ends(), self.file_wakes), ('receive: file-late', True, [], []))


OVER = (409, {'error': 'ended'})


class OverTest(OwnerFileService):
    """What the door takes for a run that is over, or whose file has had all its time: nothing, and it says so. Its
    workflow and its sender hear it at once, where a 200 would leave the one waiting for hours and the other sending."""

    def setUp(self) -> None:
        super().setUp()
        self.kept = self.home / 'intake' / '41'

    def ask_to_wait(self, n: int, run_id: str = '41') -> tuple[int, dict]:
        return self.call('POST', f'/v1/intake/{run_id}/wait', {'resumeUrl': waiting(run_id, n)})

    def send_half(self, offset: int) -> http.client.HTTPConnection:
        """Half of a stretch, sent and being read by the service: it has passed the first check."""
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_address[1], timeout=10)
        self.addCleanup(connection.close)
        connection.putrequest('POST', f'/v1/intake/41?offset={offset}&total={len(FILE_BYTES)}')
        connection.putheader(test_api.KEY_HEADER, test_api.KEY)
        connection.putheader('content-length', '4')
        connection.endheaders()
        connection.send(FILE_BYTES[offset:offset + 2])
        deadline = time.monotonic() + 5
        while not list(self.kept.glob('*.stretch')):
            self.assertLess(time.monotonic(), deadline, 'the stretch was not taken in')
            time.sleep(0.01)
        return connection

    def send_rest(self, connection: http.client.HTTPConnection, offset: int) -> tuple[int, dict]:
        connection.send(FILE_BYTES[offset + 2:offset + 4])
        answer = connection.getresponse()
        return answer.status, json.loads(answer.read())

    def test_a_wait_for_the_file_of_a_run_that_failed_at_once_is_refused_and_leaves_nothing(self) -> None:
        self.open_run(seconds=-1)  # a length no clip has: the run fails before it looks at its file
        run = self.closed()
        self.assertEqual((run.status, run.error, run.abandoned), ('failed', 'run: bad-length', False))
        self.assertFalse(self.kept.exists())
        wait = (run.resume_step, run.resume_url, self.noted())
        self.assertEqual(wait, (None, waiting('41'), (None, waiting('41'))))

        self.assertEqual(self.ask_to_wait(1), OVER)
        self.assertEqual((self.refused(0), self.refused(4)), (OVER, OVER))
        self.assertFalse(self.kept.exists(), 'no wait is kept for it, and no byte')
        self.assertEqual((run.resume_step, run.resume_url, self.noted()), wait, 'and its own wait is the one it had')
        self.assertEqual((self.file_wakes, self.woken, self.end_calls), ([], [], []))

        restarted = self.restart()
        self.assertEqual(restarted.recover(), 0)
        self.server.runs = restarted  # the same door, after a restart: the run is known by its folder alone
        self.assertEqual((self.ask_to_wait(2), self.refused(0)), (OVER, OVER))
        self.assertFalse(self.kept.exists())
        self.assertEqual((self.file_wakes, self.noted()), ([], wait[2]))
        self.assertEqual(self.ask_to_wait(1, '77'), (200, {'runId': '77', 'waiting': True}), 'a run nobody knows waits as ever')

    def test_a_run_that_ends_while_its_wait_is_being_kept_is_refused_and_leaves_nothing(self) -> None:
        # the workflow asks to wait right after it opened its run, which may be failing at that very moment
        self.open_run()
        self.until_running()
        really = self.intake.wait

        def ended_first(run_id: str, address: object):
            self.runs.abandon('41')
            self.closed()
            return really(run_id, address)

        with mock.patch.object(self.intake, 'wait', ended_first):
            self.assertEqual(self.ask_to_wait(1), OVER)
        self.assertFalse(self.kept.exists(), 'the wait kept a moment too late is not left behind')
        self.assertEqual((self.noted(), self.end_calls, self.file_wakes), ((None, waiting('41')), [], []))

    def test_a_run_that_ends_once_its_wait_is_noted_says_so_there_and_only_there(self) -> None:
        self.queue_behind_42()
        really = self.runs.note_file_wait

        def then_ends(*args: object):
            noted = really(*args)
            self.behind = -10_000.0  # its file runs out of time, and then its turn comes
            self.three.hold.set()
            self.closed()
            return noted

        with mock.patch.object(self.runs, 'note_file_wait', then_ends):
            self.assertEqual(self.ask_to_wait(2)[0], 200)
        self.assertEqual(self.ends(), self.late_at(2), 'one word of the end, not a refusal and a call')

    def end_while_coming_in(self, offset: int) -> None:
        """The run let go with half of the stretch at `offset` in: the other half changes nothing."""
        self.open_run()
        self.until_running()
        self.wait_for_file()
        for before in range(0, offset, 4):
            self.assertEqual(self.send(before)[0], 200)
        connection = self.send_half(offset)
        self.assertEqual(self.call('POST', '/v1/runs/41/abandon', {})[0], 200)
        self.assertEqual(self.closed().status, 'failed')
        self.assertEqual(self.send_rest(connection, offset), OVER)
        self.assertFalse(self.kept.exists(), 'the file that went with the run is not made again')
        self.assertEqual((self.file_wakes, self.ends()), ([], []))

    def test_a_run_that_ends_while_its_first_stretch_comes_in_keeps_none_of_it(self) -> None:
        self.end_while_coming_in(0)

    def test_a_run_that_ends_while_its_last_stretch_comes_in_is_not_told_its_file_is_whole(self) -> None:
        self.end_while_coming_in(8)

    def test_time_that_runs_out_while_the_last_stretch_comes_in_wakes_nobody(self) -> None:
        self.open_run()
        self.until_running()
        self.wait_for_file()
        self.assertEqual((self.send(0)[0], self.send(4)[0]), (200, 200))
        connection = self.send_half(8)
        self.behind = -1801.0  # half an hour goes by, by the intake's clock
        self.assertEqual(self.send_rest(connection, 8), OVER)
        self.assertEqual((self.file_wakes, self.intake.file('41')), ([], None), 'the file is not made whole')
        self.assertEqual(self.intake.state('41').received, 8, 'and what had come is the run\'s to let go')
        self.assertEqual(list(self.kept.glob('*.stretch')), [])

    def test_a_file_out_of_time_takes_no_more_while_its_run_is_still_in_line(self) -> None:
        self.queue_behind_42()
        self.assertEqual(self.send(0)[0], 200)
        self.behind = -1790.0
        self.assertEqual(self.send(4), (200, {'received': 8, 'total': 12, 'complete': False}), 'new bytes in time are taken')
        self.behind -= 1790.0
        self.assertEqual(self.send(4)[0], 200, 'and one of them sent again')
        self.behind -= 11.0
        self.assertEqual((self.refused(8), self.refused(4), self.refused(0)), (OVER, OVER, OVER))
        self.assertEqual(self.ask_to_wait(2), OVER, 'nor is there anything left to wait for')
        self.assertEqual((self.noted(), self.intake.state('41').received), (('file', waiting('41', 1)), 8))
        self.let_42_end()
        self.assertEqual((self.closed().error, self.ends(), self.file_wakes), ('receive: file-late', self.late_at(1), []))
        self.assertFalse(self.kept.exists())

    def test_a_wait_asked_again_for_a_run_nobody_knows_is_taken_whatever_the_hour(self) -> None:
        self.assertEqual(self.ask_to_wait(1, '77')[0], 200)
        self.behind = -10_000.0
        self.assertEqual(self.ask_to_wait(2, '77'), (200, {'runId': '77', 'waiting': True}))


class RestartTest(OwnerFileService):
    """A service stopped with run 41 in line and its workflow waiting for the file: what the next start wakes. The run is
    over, cut short, so its workflow hears that once, and never that the file came in well."""

    works = False

    def interrupted_at(self, n: int) -> tuple[str, str, str, dict]:
        """The end of the run a restart cut short before any stage of it began, at the `n`th file wait."""
        return ('41', waiting('41', n), 'file', {'runId': '41', 'step': 'file', 'outcome': 'failed', 'error': 'run: interrupted',
                                                 'result': {}, 'ended': True})

    def whole_and_not_woken(self, run_id: str) -> None:
        """A whole file whose wait the engine was not there to be woken at, as the intake keeps it."""
        for offset in (0, 4, 8):
            self.assertEqual(self.call('POST', f'/v1/intake/{run_id}?offset={offset}&total=12', raw=FILE_BYTES[offset:offset + 4])[0], 200)
        about = self.home / 'intake' / run_id / 'about.json'
        about.write_text(json.dumps({**json.loads(about.read_text(encoding='utf-8')), 'woken': False}), encoding='utf-8')
        self.file_wakes.clear()

    def test_the_run_ends_once_as_interrupted_at_the_newest_wait_for_its_file(self) -> None:
        self.open_run()
        self.wait_for_file(1)
        self.wait_for_file(2)
        self.assertEqual(self.noted(), ('file', waiting('41', 2)))
        restarted = self.restart()
        self.assertEqual(restarted.recover(), 1)
        self.assertTrue(restarted.wait_closed('41'))
        self.assertEqual((self.end_calls, self.file_wakes), ([self.interrupted_at(2)], []))
        self.server.runs = restarted
        self.assertEqual(self.call('POST', '/v1/intake/41/wait', {'resumeUrl': waiting('41', 3)}), OVER)
        self.assertEqual(self.refused(0), OVER)

    def test_a_wait_asked_after_the_restart_never_reaches_the_file_the_run_left_whole(self) -> None:
        self.open_run()
        self.wait_for_file(1)
        self.whole_and_not_woken('41')
        self.server.runs = self.restart()
        self.assertEqual(self.server.runs.recover(), 1)
        self.assertTrue(self.server.runs.wait_closed('41'))
        about = self.home / 'intake' / '41' / 'about.json'
        kept = about.read_bytes()
        self.assertEqual(self.call('POST', '/v1/intake/41/wait', {'resumeUrl': waiting('41', 2)}), OVER)
        self.assertEqual(self.refused(8), OVER, 'nor is a stretch sent again told that it is whole')
        self.assertEqual((about.read_bytes(), self.file_wakes), (kept, []), 'its workflow would have heard of a file that came in well')
        self.assertEqual(self.end_calls, [self.interrupted_at(1)])

    def test_the_service_starts_by_waking_each_wait_once_and_never_both_ways(self) -> None:
        self.open_run()
        for run_id in ('41', '77'):
            self.assertEqual(self.call('POST', f'/v1/intake/{run_id}/wait', {'resumeUrl': waiting(run_id, 1)})[0], 200)
            self.whole_and_not_woken(run_id)  # 77's run is not known here
        for start in ('the restart that cuts run 41 short', 'and the next, which knows it by its folder alone'):
            with self.subTest(start):
                calls = self.started()
                done = (waiting('77', 1), 'file', {'runId': '77', 'step': 'file', 'outcome': 'done', 'ended': False, 'findings': {'bytes': 12}})
                failed = self.interrupted_at(1)[1:]
                self.assertCountEqual(calls, [failed, done] if start.startswith('the restart') else [])
                self.assertFalse((self.home / 'intake' / '41').exists(), 'the owner\'s file goes with the run that was cut short')
                self.assertEqual(self.intake.file('77').read_bytes(), FILE_BYTES, 'and one whose run is not known to be over stays')

    def test_a_restart_leaves_no_file_of_a_run_whose_wait_was_woken_long_ago_and_never_takes_the_sample(self) -> None:
        sample = self.home / 'ready' / 'abcdefghijk' / 'file'
        sample.parent.mkdir(parents=True)
        sample.write_bytes(FILE_BYTES)
        self.open_run(ready='abcdefghijk')
        self.assertEqual(self.call('POST', '/v1/intake/41/wait', {'resumeUrl': waiting('41', 1)})[0], 200)
        self.assertEqual(len(self.file_wakes), 1)
        self.assertEqual(self.started(), [self.interrupted_at(1)[1:]])
        self.assertFalse((self.home / 'intake' / '41').exists())
        self.assertEqual(sample.read_bytes(), FILE_BYTES)

    def started(self) -> list[tuple[str, str | None, dict]]:
        """What the service wakes as it starts over this home, by its own entry point: the address, the wait and the body."""
        calls: list[tuple[str, str | None, dict]] = []

        def resume(engine_url: str, address: str, key: str, body: dict, *, suffix: str | None = None) -> bool:
            calls.append((address, suffix, body))
            return True

        settings = Settings(key=test_api.KEY, home=self.home, engine_url='http://n8n:5678', port=0, report_url=None, report_secret=None)
        with mock.patch.object(entry, 'load', lambda: settings), mock.patch.object(entry, 'resume', resume), \
                mock.patch.object(entry, 'serve', lambda *_, **__: None), mock.patch.object(Intake, 'forget_old', lambda _: 0):
            self.assertEqual(entry.main(), 0)
            for thread in threading.enumerate():
                if thread.name in ('recover', 'intake-wake'):  # every wake of a start is on one of these by the time it listens
                    thread.join(5)
        return calls


class PatientGateTest(unittest.TestCase):
    """The gate itself, given a patience by hand: where its limits fall to the instant, and what it asks and closes."""

    def wait(self, patience, *, before=lambda run: None) -> tuple[Run, str | None]:
        """A stepped run's `receive` waited for with `patience`: the run after it, and the word it failed with."""
        run = Run(id='r1', kind='clips', workflow_id='w', workflow_name=None, resume_url=None, given={},
                  plan=Plan([Stage('receive', 5), Stage('hear', 5)]), accepted_at=0.0, stepped=True, steps=Gates(['receive', 'hear']))
        before(run)
        work = Work(run, Path('.'), Path('.'), lambda: None)
        with mock.patch.object(runs_module, 'GATE_SECONDS', 0.2):
            try:
                with work.stage('receive', patience=patience):
                    pass
            except Failed as failure:
                return run, failure.code
        return run, None

    def test_the_limit_itself_is_late_and_the_gate_is_closed_behind_it(self) -> None:
        for left in (0.0, -5.0):
            run, word = self.wait(lambda at: ('pending', left))
            self.assertEqual((word, run.abandoned, run.steps.closed), ('file-late', False, True), left)
            self.assertEqual(run.plan.report()['stages'][0]['state'], 'failed')

    def test_a_file_that_has_time_left_is_asked_about_again_until_it_has_none_or_is_whole(self) -> None:
        left = [0.01, 0.01, 0.0]
        self.assertEqual(self.wait(lambda at: ('pending', left.pop(0)))[1], 'file-late')
        self.assertEqual(left, [])
        states = [('pending', 0.01), ('whole', 0.0)]
        began = time.monotonic()
        run, word = self.wait(lambda at: states.pop(0) if len(states) > 1 else ('whole', time.monotonic() - began))
        self.assertEqual((word, run.abandoned, run.steps.closed), ('abandoned', True, True))
        self.assertGreaterEqual(time.monotonic() - began, 0.2 - TICK)

    def test_a_lost_file_ends_the_wait_with_its_word_and_the_gate_is_closed_behind_it(self) -> None:
        run, word = self.wait(lambda at: ('lost', 'no-room'))
        self.assertEqual((word, run.abandoned, run.steps.closed), ('no-room', False, True))

    def test_a_stage_asked_for_already_is_let_through_whatever_time_is_left(self) -> None:
        for state in (None, ('pending', 5.0), ('pending', -5.0), ('whole', 9.0)):
            self.assertEqual(self.wait(lambda at: state, before=lambda run: run.steps.ask('receive'))[1], None, state)

    def test_a_run_let_go_is_judged_by_the_moment_it_was(self) -> None:
        def let_go(run: Run) -> None:
            run.abandoned, run.abandoned_at = True, 0.0
            run.steps.close()

        asked: list[float | None] = []
        for left, word in ((0.001, 'abandoned'), (0.0, 'file-late')):
            run, said = self.wait(lambda at: asked.append(at) or ('pending', left), before=let_go)
            self.assertEqual((said, run.abandoned), (word, True))
        self.assertEqual(asked, [0.0, 0.0], 'the clock at zero is a moment too, not a run never let go')

    def test_a_run_that_is_not_stepped_waits_at_no_gate_and_asks_nothing(self) -> None:
        def never(at: float | None) -> None:
            raise AssertionError('there is no gate to be patient at')

        def single(run: Run) -> None:
            run.steps = None

        self.assertIsNone(self.wait(never, before=single)[1])


if __name__ == '__main__':
    unittest.main()
