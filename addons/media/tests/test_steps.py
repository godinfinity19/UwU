"""A stepped run (ADR-163): the engine's workflow asks for each stage in turn, and each stage wakes that stage's own
Wait node when it ends. The run's heavy state stays here; the workflow decides whether it goes on."""

import io
import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from tests.door import declared
from tests.run_lifetime import ClosingRuns, release
from uwu_media import runs as runs_module
from uwu_media.api import Server
from uwu_media.engine import KEY_HEADER, ResumeError, is_waiting_address, resume_target
from uwu_media.intake import Intake
from uwu_media.progress import Stage
from uwu_media.reporting import EventLog
from uwu_media.runs import Failed, Refused, Run, Work
from uwu_media.steps import MOST_TRIES, Steps

ENGINE = 'http://n8n:5678'
KEY = 'k' * 40


def waiting(run_id: str, n: int = 0) -> str:
    """The address n8n gives a waiting execution (`$execution.resumeUrl`), a token of its own each time it is asked."""
    return f'https://n8n.example/webhook-waiting/{run_id}?signature=token-{n}'


MAY_PASS = 'asked-to-wait'
"""A failure that may pass by itself, as a platform's refusal that it lifts a minute later."""
LENT_NAME, LENT_BYTES = 'clip-1-sound.ogg', b'OggS a sound of the clip'
SCENE_PNG, SCENE_JPEG = b'\x89PNG\r\n\x1a\n a painted scene', b'\xff\xd8\xff\xe0 a painted scene'
"""Pictures a workflow hands a run while it is worked, as Long to Shorts hands a clip's painted thumbnail scene."""
"""A file the kind's second stage lends while the run is worked, as a clips run lends a clip's sound to be heard."""


class Three:
    """A kind of three stages, each saying what it found, its second held or failed when a test says so. Its first
    stage may be asked for again: it fails with each of `refusals` in turn before it does its work."""

    def __init__(self) -> None:
        self.hold = threading.Event()
        self.hold.set()
        self.in_render = threading.Event()
        self.fail_with: Exception | None = None
        self.refusals: list[str] = []
        self.gates = 1
        """How many gates its second stage waits to be asked for."""
        self.handed: dict[str, dict] = {}
        """What each stage was handed by its ask, as the stage read it once it was let through."""
        self.scene: bytes | None = None
        """The picture the workflow handed for clip 1, as the last stage found it."""

    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('fetch-info', 5), Stage('render', 30), Stage('store', 1)]

    def _read(self) -> dict[str, object]:
        if self.refusals:
            raise Failed(self.refusals.pop(0))
        return {'seconds': 600.0}

    def do(self, work: Work) -> dict[str, object]:
        work.tried('fetch-info', self._read, again={MAY_PASS}, findings=lambda video: {'video': dict(video)})
        self.handed['fetch-info'] = dict(work.handed('fetch-info'))
        with work.stage('render', findings=lambda: {'clips': [{'n': 1, 'dropped': None}]}, gates=self.gates):
            self.handed['render'] = dict(work.handed('render'))
            (work.lent() / LENT_NAME).write_bytes(LENT_BYTES)
            self.in_render.set()
            self.hold.wait(5)
            self.handed['render, later'] = dict(work.handed('render'))
            if self.fail_with:
                raise self.fail_with
        with work.stage('store'):
            scene = work.handed_file('clip-1-scene')
            self.scene = scene.read_bytes() if scene else None
            return {'clips': [{'n': 1}], 'dropped': []}


def opening(run_id: str = '41', stepped: object = True) -> dict[str, object]:
    return {'kind': 'three', 'run': {'id': run_id, 'workflowId': 'uwuContentRepost', 'workflowName': 'Long to Shorts',
                                     'resumeUrl': waiting(run_id)}, 'input': {}, 'stepped': stepped}


class SteppedService(unittest.TestCase):
    """A service with one stepped kind, what it woke and what it ended. No test of its own."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.kind = Three()
        self.turn = threading.Condition()
        self.woken: list[tuple[str, str | None, dict[str, object]]] = []
        self.ended: list[Run] = []
        self.runs = self.service()
        self.runs.start()
        self.addCleanup(release, self.runs, '41', '42', '77')
        self.addCleanup(self.kind.hold.set)  # first: a held stage ends before its run is let go

    def service(self) -> ClosingRuns:
        log = EventLog(self.home)

        def wake(run: Run, body: dict[str, object]) -> None:
            with self.turn:
                self.woken.append((run.id, run.resume_step, body))
                self.turn.notify_all()

        def ended(run: Run) -> None:
            with self.turn:
                self.ended.append(run)
                self.turn.notify_all()

        return ClosingRuns(self.home, {'three': self.kind}, lambda run: log.write(run.id, run.event()), ended, wake=wake)

    def woken_at(self, count: int) -> list[str | None]:
        with self.turn:
            self.assertTrue(self.turn.wait_for(lambda: len(self.woken) >= count, 5), 'the stage did not wake its wait')
        return [step for _, step, _ in self.woken]

    def finish(self, count: int = 1) -> Run:
        with self.turn:
            self.assertTrue(self.turn.wait_for(lambda: len(self.ended) >= count, 5), 'the run did not end')
        return self.ended[-1]


class SteppedRunsTest(SteppedService):
    def test_no_stage_starts_until_the_workflow_asks_for_it(self) -> None:
        self.runs.accept(opening())
        self.assertFalse(self.kind.in_render.wait(0.3))
        self.assertEqual([stage['state'] for stage in self.runs.view('41')['progress']['stages']], ['pending'] * 3)
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.assertEqual(self.woken_at(1), ['fetch-info'])
        self.assertEqual(self.woken[0][2], {'runId': '41', 'step': 'fetch-info', 'outcome': 'done', 'ended': False,
                                            'findings': {'video': {'seconds': 600.0}}})
        self.assertFalse(self.kind.in_render.is_set(), 'the next stage waits to be asked for in its turn')

    def test_each_stage_wakes_its_own_wait_and_the_last_one_ends_the_run(self) -> None:
        self.runs.accept(opening())
        for n, step in enumerate(('fetch-info', 'render', 'store'), start=1):
            self.runs.ask_step('41', step, waiting('41', n))
            if step != 'store':
                self.woken_at(n)
        ended = self.finish()
        self.assertEqual([step for _, step, _ in self.woken], ['fetch-info', 'render'], 'the last stage wakes nobody before the end')
        self.assertEqual(self.woken[1][2]['findings'], {'clips': [{'n': 1, 'dropped': None}]})
        self.assertEqual(ended.end_call(), ('store', {'runId': '41', 'outcome': 'succeeded', 'error': None,
                                                      'result': {'clips': [{'n': 1}], 'dropped': []}, 'step': 'store', 'ended': True}))
        self.assertEqual(ended.resume_url, waiting('41', 3), 'the address the last stage was asked with')

    def test_stages_are_asked_in_the_plans_order_and_one_asked_again_is_answered_again(self) -> None:
        self.kind.hold.clear()
        self.runs.accept(opening())
        for step, code in (('render', 'out-of-order'), ('nothing', 'unknown-step')):
            with self.assertRaises(Refused) as refusal:
                self.runs.ask_step('41', step, waiting('41', 1))
            self.assertEqual(refusal.exception.code, code)
        run, new = self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.assertTrue(new)
        again, new_again = self.runs.ask_step('41', 'fetch-info', waiting('41', 2))
        self.assertIs(again, run)
        self.assertFalse(new_again, 'the engine retrying its call starts the stage once')
        self.assertEqual((run.resume_step, run.resume_url), ('fetch-info', waiting('41', 2)), 'and keeps the newest address')
        self.kind.hold.set()
        self.runs.abandon('41')
        self.finish()

    def test_a_run_that_is_not_stepped_takes_no_step_and_is_woken_once_at_its_end_as_before(self) -> None:
        self.runs.accept(opening(stepped=False))
        ended = self.finish()
        self.assertEqual(self.woken, [])
        self.assertEqual(ended.end_call(), (None, {'runId': '41', 'outcome': 'succeeded', 'error': None,
                                                   'result': {'clips': [{'n': 1}], 'dropped': []}}))
        for ask in (lambda: self.runs.ask_step('41', 'fetch-info', waiting('41')), lambda: self.runs.abandon('41')):
            with self.assertRaises(Refused) as refusal:
                ask()
            self.assertEqual(refusal.exception.code, 'not-stepped')

    def test_a_run_is_opened_stepped_only_when_told_so_in_plain_words(self) -> None:
        for told in ('yes', 1, None, [True]):
            with self.assertRaises(Refused) as refusal:
                self.runs.accept(opening(stepped=told))
            self.assertEqual(refusal.exception.code, 'bad-request', repr(told))

    def test_a_stage_that_fails_wakes_its_own_wait_with_the_runs_end(self) -> None:
        self.kind.fail_with = Failed('download-failed')
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.ask_step('41', 'render', waiting('41', 2))
        ended = self.finish()
        self.assertEqual([step for _, step, _ in self.woken], ['fetch-info'])
        self.assertEqual(ended.end_call(), ('render', {'runId': '41', 'outcome': 'failed', 'error': 'render: download-failed',
                                                       'result': {}, 'step': 'render', 'ended': True}))
        with self.assertRaises(Refused) as refusal:
            self.runs.ask_step('41', 'store', waiting('41', 3))
        self.assertEqual(refusal.exception.code, 'ended')

    def test_a_stage_never_asked_for_abandons_the_run_wakes_nobody_and_lets_the_next_run_work(self) -> None:
        with mock.patch.object(runs_module, 'GATE_SECONDS', 0.3):
            self.runs.accept(opening())
            self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
            self.woken_at(1)
            ended = self.finish()
        self.assertEqual((ended.status, ended.error), ('failed', 'render: abandoned'))
        self.assertIsNone(ended.end_call(), 'the workflow that stopped asking is not waiting anywhere')
        self.assertEqual([stage['state'] for stage in self.runs.view('41')['progress']['stages']], ['done', 'failed', 'pending'])
        self.runs.accept(opening('42', stepped=False))
        self.assertEqual(self.finish(2).id, '42')

    def test_a_stage_given_two_gates_is_still_asked_for_after_one(self) -> None:
        self.kind.gates = 2
        with mock.patch.object(runs_module, 'GATE_SECONDS', 1.0):
            self.runs.accept(opening())
            self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
            self.woken_at(1)
            time.sleep(1.2)
            self.assertEqual(self.runs.view('41')['status'], 'running')
            self.runs.ask_step('41', 'render', waiting('41', 2))
            self.assertTrue(self.kind.in_render.wait(5))
            self.runs.ask_step('41', 'store', waiting('41', 3))
            self.assertEqual(self.finish().status, 'succeeded')

    def test_a_stage_given_two_gates_is_let_go_after_both_and_the_next_stage_has_one(self) -> None:
        self.kind.gates = 2
        with mock.patch.object(runs_module, 'GATE_SECONDS', 0.3):
            self.runs.accept(opening())
            self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
            self.woken_at(1)
            began = time.monotonic()
            ended = self.finish()
        self.assertEqual((ended.status, ended.error, ended.end_call()), ('failed', 'render: abandoned', None))
        self.assertGreaterEqual(time.monotonic() - began, 0.6 - 0.05)

    def test_a_run_abandoned_at_its_gate_ends_at_once_and_wakes_nobody(self) -> None:
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.assertEqual(self.runs.abandon('41').id, '41')
        ended = self.finish()
        self.assertEqual((ended.status, ended.error, ended.end_call()), ('failed', 'render: abandoned', None))

    def test_a_run_abandoned_while_it_waits_its_turn_ends_at_its_first_stage(self) -> None:
        self.kind.hold.clear()
        self.runs.accept(opening('41'))
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.ask_step('41', 'render', waiting('41', 2))
        self.assertTrue(self.kind.in_render.wait(5))
        self.runs.accept(opening('42'))
        self.assertEqual(self.runs.view('42')['status'], 'queued')
        self.runs.abandon('42')
        self.kind.hold.set()
        self.woken_at(2)
        self.runs.ask_step('41', 'store', waiting('41', 3))
        self.finish(2)
        self.assertEqual([(run.id, run.status, run.error) for run in self.ended],
                         [('41', 'succeeded', None), ('42', 'failed', 'fetch-info: abandoned')])

    def test_what_cannot_be_abandoned_is_refused_by_name(self) -> None:
        with self.assertRaises(Refused) as refusal:
            self.runs.abandon('404')
        self.assertEqual(refusal.exception.code, 'not-found')
        self.runs.accept(opening())
        self.runs.abandon('41')
        self.finish()
        with self.assertRaises(Refused) as refusal:
            self.runs.abandon('41')
        self.assertEqual(refusal.exception.code, 'ended')

    def test_a_try_that_may_pass_wakes_its_wait_to_be_asked_again_and_the_next_try_goes_on(self) -> None:
        self.kind.refusals = [MAY_PASS]
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1), last=False)
        self.assertEqual(self.woken_at(1), ['fetch-info'])
        self.assertEqual(self.woken[0][2], {'runId': '41', 'step': 'fetch-info', 'outcome': 'again', 'ended': False,
                                            'error': MAY_PASS, 'try': 1, 'findings': {}})
        self.assertEqual(self.runs.view('41')['progress']['stages'][0]['state'], 'running', 'the stage is still at work')
        _, new = self.runs.ask_step('41', 'fetch-info', waiting('41', 1), last=False)
        self.assertFalse(new, 'the engine trying its first call again starts no second try')
        self.assertFalse(self.kind.in_render.is_set())
        run, new = self.runs.ask_step('41', 'fetch-info', waiting('41', 2), attempt=2, last=True)
        self.assertTrue(new)
        self.woken_at(2)
        self.assertEqual(self.woken[1][2], {'runId': '41', 'step': 'fetch-info', 'outcome': 'done', 'ended': False,
                                            'findings': {'video': {'seconds': 600.0}}})
        self.assertEqual(run.resume_url, waiting('41', 2), 'the wait of the try asked for last')

    def test_a_last_try_fails_the_run_with_its_word_and_so_does_one_never_said_not_to_be_the_last(self) -> None:
        # a workflow older than this (0.10.0's) names no try: its one ask is its last, and the run ends as it did
        for count, (run_id, told) in enumerate((('41', {'last': True}), ('42', {})), start=1):
            self.kind.refusals = [MAY_PASS]
            self.runs.accept(opening(run_id))
            self.runs.ask_step(run_id, 'fetch-info', waiting(run_id, 1), **told)
            ended = self.finish(count)
            self.assertEqual((ended.id, ended.status, ended.error), (run_id, 'failed', f'fetch-info: {MAY_PASS}'))
            self.assertEqual((ended.end_call()[0], ended.end_call()[1]['ended']), ('fetch-info', True))
        self.assertEqual(self.woken, [], 'no wait is woken to ask again')

    def test_a_failure_that_does_not_pass_by_itself_is_never_asked_for_again(self) -> None:
        self.kind.refusals = ['bad-link']
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1), last=False)
        ended = self.finish()
        self.assertEqual((ended.error, self.woken), ('fetch-info: bad-link', []))

    def test_a_stage_to_be_asked_again_and_never_asked_for_is_abandoned(self) -> None:
        with mock.patch.object(runs_module, 'GATE_SECONDS', 0.3):
            self.kind.refusals = [MAY_PASS]
            self.runs.accept(opening())
            self.runs.ask_step('41', 'fetch-info', waiting('41', 1), last=False)
            self.woken_at(1)
            ended = self.finish()
        self.assertEqual((ended.status, ended.error, ended.end_call()), ('failed', 'fetch-info: abandoned', None))
        self.assertEqual([stage['state'] for stage in self.runs.view('41')['progress']['stages']], ['failed', 'pending', 'pending'])

    def test_a_stage_has_its_tries_and_no_more_whatever_its_workflow_says(self) -> None:
        self.kind.refusals = [MAY_PASS] * (MOST_TRIES + 3)
        self.runs.accept(opening())
        for attempt in range(1, MOST_TRIES + 1):
            self.runs.ask_step('41', 'fetch-info', waiting('41', attempt), attempt=attempt, last=False)
            if attempt < MOST_TRIES:
                self.woken_at(attempt)
        ended = self.finish()
        self.assertEqual((ended.error, len(self.woken)), (f'fetch-info: {MAY_PASS}', MOST_TRIES - 1))

    def test_a_try_is_named_by_a_whole_number_within_the_tries_and_its_last_in_plain_words(self) -> None:
        self.runs.accept(opening())
        for told in ({'attempt': 0}, {'attempt': MOST_TRIES + 1}, {'attempt': True}, {'attempt': '2'}, {'attempt': 1.0},
                     {'last': 'yes'}, {'last': 1}, {'last': None}):
            with self.assertRaises(Refused) as refusal:
                self.runs.ask_step('41', 'fetch-info', waiting('41'), **told)
            self.assertEqual(refusal.exception.code, 'bad-request', told)
        with self.assertRaises(Refused) as refusal:
            self.runs.ask_step('41', 'fetch-info', waiting('41'), attempt=2)
        self.assertEqual(refusal.exception.code, 'out-of-order', 'a second try is asked for only once the first asked for it')
        self.runs.abandon('41')
        self.finish()

    def test_a_stage_is_handed_what_its_ask_carried_and_one_asked_plainly_is_handed_nothing(self) -> None:
        # the workflow's own nodes make what a later stage needs (a clip's hook line, ADR-166): the ask hands it over
        lines = {'lines': [{'n': 1, 'hook': 'three words here', 'destination': 'Watch full episode'}]}
        self.kind.hold.clear()
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.ask_step('41', 'render', waiting('41', 2), given=lines)
        self.assertTrue(self.kind.in_render.wait(5))
        self.assertEqual(self.kind.handed, {'fetch-info': {}, 'render': lines})
        # n8n may try a call again: the ask is known, and what the stage was handed first stays what it is handed
        self.runs.ask_step('41', 'render', waiting('41', 3), given={'lines': []})
        self.kind.hold.set()
        self.woken_at(2)
        self.assertEqual(self.kind.handed['render, later'], lines)
        self.runs.ask_step('41', 'store', waiting('41', 4))
        self.finish()

    def test_what_a_stage_is_handed_is_an_object_or_its_ask_is_refused(self) -> None:
        self.runs.accept(opening())
        for given in (['lines'], 'lines', 7, True):
            with self.assertRaises(Refused) as refusal:
                self.runs.ask_step('41', 'fetch-info', waiting('41'), given=given)
            self.assertEqual(refusal.exception.code, 'bad-request', given)
        self.assertEqual(self.runs.view('41')['progress']['stages'][0]['state'], 'pending', 'a refused ask lets nothing through')
        self.runs.abandon('41')
        self.finish()

    def test_a_run_that_is_not_stepped_hands_its_stages_nothing(self) -> None:
        self.runs.accept(opening(stepped=False))
        self.finish()
        self.assertEqual(self.kind.handed, {'fetch-info': {}, 'render': {}, 'render, later': {}})

    def test_a_file_a_run_lends_is_handed_out_while_it_is_worked_and_never_after(self) -> None:
        self.kind.hold.clear()
        self.runs.accept(opening())
        self.assertIsNone(self.runs.lent_file('41', LENT_NAME), 'nothing is lent before the stage that lends it')
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.ask_step('41', 'render', waiting('41', 2))
        self.assertTrue(self.kind.in_render.wait(5))
        lent = self.runs.lent_file('41', LENT_NAME)
        self.assertIsNotNone(lent)
        self.assertEqual(lent.read_bytes(), LENT_BYTES)
        for name in ('clip-1.mp4', '../run.json', 'clip-1-sound.ogg/..', 'clip-0-sound.ogg', 'clip-1-sound.wav', 'clip-1-sound.mp3', ''):
            self.assertIsNone(self.runs.lent_file('41', name), name)
        self.assertIsNone(self.runs.lent_file('9', LENT_NAME), 'a run nobody knows lends nothing')
        self.kind.hold.set()
        self.woken_at(2)
        self.runs.ask_step('41', 'store', waiting('41', 3))
        self.finish()
        self.assertIsNone(self.runs.lent_file('41', LENT_NAME), 'what a run lent goes when it ends')
        self.assertFalse((self.home / 'runs' / '41' / 'lent').exists())

    def test_a_picture_the_workflow_hands_is_kept_for_its_run_while_it_is_worked_and_never_after(self) -> None:
        self.runs.accept(opening())
        for name in ('clip-0-scene', 'clip-1-scene.jpg', 'clip-1-scene/..', '../run', 'clip-1-sound.ogg', ''):
            with self.assertRaises(Refused) as refusal:
                self.runs.hand('41', name, SCENE_PNG)
            self.assertEqual(refusal.exception.code, 'bad-request', name)
        for picture in (b'GIF89a a picture it does not take', b'', b'\x89PNG' + b'x' * runs_module.HANDED_MAX_BYTES):
            with self.assertRaises(Refused) as refusal:
                self.runs.hand('41', 'clip-1-scene', picture)
            self.assertEqual(refusal.exception.code, 'bad-request')
        with self.assertRaises(Refused) as refusal:
            self.runs.hand('9', 'clip-1-scene', SCENE_PNG)
        self.assertEqual(refusal.exception.code, 'not-found', 'a run nobody knows takes nothing')
        self.runs.hand('41', 'clip-1-scene', SCENE_JPEG)
        self.runs.hand('41', 'clip-1-scene', SCENE_PNG)  # the same name again replaces it, whatever picture it is
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.ask_step('41', 'render', waiting('41', 2))
        self.woken_at(2)
        self.runs.ask_step('41', 'store', waiting('41', 3))
        self.finish()
        self.assertEqual(self.kind.scene, SCENE_PNG)
        self.assertFalse((self.home / 'runs' / '41' / 'handed').exists(), 'what a run was handed goes when it ends')
        with self.assertRaises(Refused) as refusal:
            self.runs.hand('41', 'clip-1-scene', SCENE_PNG)
        self.assertEqual(refusal.exception.code, 'ended')

    def test_the_words_a_chunk_was_heard_as_are_kept_as_json_beside_the_pictures(self) -> None:
        self.runs.accept(opening())
        heard = json.dumps({'words': [{'w': 'kalima', 't0': 0.1, 't1': 0.5}]}).encode()
        for body in (b'not json', b'[1, 2]', SCENE_PNG, b'{' + b' ' * runs_module.HANDED_MAX_BYTES + b'}'):
            with self.assertRaises(Refused) as refusal:
                self.runs.hand('41', 'heard-3', body)
            self.assertEqual(refusal.exception.code, 'bad-request', body[:12])
        for name in ('heard-0', 'heard-1000', 'heard-01', 'heard-1.json'):
            with self.assertRaises(Refused) as refusal:
                self.runs.hand('41', name, heard)
            self.assertEqual(refusal.exception.code, 'bad-request', name)
        with self.assertRaises(Refused) as refusal:
            self.runs.hand('41', 'clip-1-scene', heard)
        self.assertEqual(refusal.exception.code, 'bad-request', 'a scene is a picture, never words')
        self.runs.hand('41', 'heard-3', heard)
        kept = self.home / 'runs' / '41' / 'handed' / 'heard-3.json'
        self.assertEqual(kept.read_bytes(), heard)

    def test_a_run_that_is_not_stepped_is_handed_nothing(self) -> None:
        self.kind.hold.clear()
        self.runs.accept(opening(stepped=False))
        self.assertTrue(self.kind.in_render.wait(5))
        with self.assertRaises(Refused) as refusal:
            self.runs.hand('41', 'clip-1-scene', SCENE_PNG)
        self.assertEqual(refusal.exception.code, 'not-stepped')
        self.kind.hold.set()
        self.finish()

    def test_a_run_that_is_not_stepped_tries_its_stage_once(self) -> None:
        self.kind.refusals = [MAY_PASS]
        self.runs.accept(opening(stepped=False))
        ended = self.finish()
        self.assertEqual((ended.error, self.woken), (f'fetch-info: {MAY_PASS}', []))

    def test_a_step_of_a_run_nobody_knows_is_not_found(self) -> None:
        with self.assertRaises(Refused) as refusal:
            self.runs.ask_step('404', 'fetch-info', waiting('404'))
        self.assertEqual(refusal.exception.code, 'not-found')

    def test_a_restart_wakes_a_stepped_run_at_the_stage_it_was_asked_for_last(self) -> None:
        self.kind.hold.clear()
        self.runs.accept(opening('77'))
        self.runs.ask_step('77', 'fetch-info', waiting('77', 1))
        self.woken_at(1)
        self.runs.ask_step('77', 'render', waiting('77', 2))
        self.assertTrue(self.kind.in_render.wait(5))
        about = json.loads((self.home / 'runs' / '77' / 'run.json').read_text(encoding='utf-8'))
        self.assertEqual((about['stepped'], about['resumeStep'], about['resumeUrl']), (True, 'render', waiting('77', 2)))

        restarted = self.service()
        self.addCleanup(release, restarted, '77')  # it closes the run on its own, whatever the service it replaced does
        self.assertEqual(restarted.recover(), 1)
        ended = self.finish()
        self.assertEqual((ended.id, ended.status, ended.error), ('77', 'failed', 'render: interrupted'))
        call = ended.end_call()
        self.assertEqual((call[0], call[1]['ended'], call[1]['outcome']), ('render', True, 'failed'))

        self.kind.hold.set()  # the service the restart replaced is, in this test, still alive: let it end
        self.woken_at(2)
        self.runs.ask_step('77', 'store', waiting('77', 3))
        self.finish(2)


class StepsTest(unittest.TestCase):
    def test_the_stages_are_asked_for_in_order_once_each(self) -> None:
        steps = Steps(['a', 'b', 'c'])
        self.assertEqual([steps.ask(name) for name in ('b', 'a', 'a', 'z', 'b')], ['out-of-order', 'asked', 'known', 'unknown-step', 'asked'])

    def test_a_gate_opens_when_its_stage_is_asked_for_and_never_after_it_is_closed(self) -> None:
        steps = Steps(['a', 'b'])
        threading.Timer(0.05, steps.ask, args=('a',)).start()
        self.assertTrue(steps.wait('a', 5))
        self.assertFalse(steps.wait('b', 0.05), 'a stage nobody asked for waits out its time')
        steps.close()
        self.assertFalse(steps.wait('b', 5), 'a closed gate answers at once')
        self.assertEqual(steps.ask('b'), 'ended')

    def test_a_stage_opened_again_is_let_through_once_more_and_only_by_its_next_try(self) -> None:
        steps = Steps(['a', 'b'])
        self.assertEqual(steps.ask('a'), 'asked')
        self.assertEqual(steps.again('a'), 2)
        self.assertEqual([steps.ask('a'), steps.ask('a', 1), steps.ask('b'), steps.ask('a', 3)],
                         ['known', 'known', 'out-of-order', 'out-of-order'],
                         'a call tried again starts nothing, and nothing passes the one try that is open')
        self.assertFalse(steps.wait('a', 0.05, 2))
        self.assertEqual([steps.ask('a', 2), steps.ask('a', 2), steps.ask('b')], ['asked', 'known', 'asked'])
        self.assertTrue(steps.wait('a', 0.05, 2))

    def test_a_stage_has_its_tries_and_is_opened_no_more_after_them(self) -> None:
        steps = Steps(['a'], tries=2)
        steps.ask('a')
        self.assertEqual(steps.again('a'), 2)
        self.assertEqual(steps.ask('a', 2), 'asked')
        self.assertIsNone(steps.again('a'))
        steps = Steps(['a', 'b'])
        steps.ask('a')
        steps.close()
        self.assertIsNone(steps.again('a'), 'nor once the gates are closed')


class WakingAStageTest(unittest.TestCase):
    def test_a_stage_is_woken_at_its_own_suffix_before_the_signature(self) -> None:
        self.assertEqual(resume_target(ENGINE, 'https://n8n.example/webhook-waiting/88?signature=abc', 'render'),
                         'http://n8n:5678/webhook-waiting/88/render?signature=abc')
        self.assertEqual(resume_target(ENGINE, 'https://n8n.example/webhook-waiting/88', 'fetch-info'),
                         'http://n8n:5678/webhook-waiting/88/fetch-info')

    def test_a_suffix_is_refused_on_an_address_that_has_one_and_when_it_is_not_a_plain_name(self) -> None:
        for given, suffix in (('https://x/webhook-waiting/88/done', 'render'), ('https://x/webhook-waiting/88', 'Render'),
                              ('https://x/webhook-waiting/88', '../x'), ('https://x/webhook-waiting/88', '')):
            with self.assertRaises(ResumeError):
                resume_target(ENGINE, given, suffix)

    def test_a_step_is_asked_only_with_an_address_the_engine_waits_at(self) -> None:
        self.assertTrue(is_waiting_address('https://n8n.example/webhook-waiting/88?signature=abc'))
        self.assertTrue(is_waiting_address('http://n8n:5678/webhook-waiting/88'))
        for address in ('https://x/webhook-waiting/88/done', 'https://x/webhook/88', 'https://x/webhook-waiting/88?a=<b>',
                        'not an address', '', 'https://x/webhook-waiting/' + 'a' * 65):
            self.assertFalse(is_waiting_address(address), address)


class StepAddressesTest(unittest.TestCase):
    """The two addresses a stepped run adds to the service's door."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.kind = Three()
        self.kind.hold.clear()
        runs = ClosingRuns(self.home, {'three': self.kind}, lambda run: None, lambda run: None)
        runs.start()
        self.addCleanup(release, runs, '41')
        self.addCleanup(self.kind.hold.set)
        self.server = Server(('127.0.0.1', 0), KEY, runs)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'

    def call(self, path: str, body: object) -> tuple[int, dict]:
        request = urllib.request.Request(self.base + path, data=json.dumps(body).encode(), headers={KEY_HEADER: KEY}, method='POST')
        try:
            with urllib.request.urlopen(request, timeout=5) as answer:
                return answer.status, json.loads(answer.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read() or b'{}')

    def test_a_step_is_asked_with_the_key_and_the_address_the_engine_waits_at(self) -> None:
        self.assertEqual(self.call('/v1/runs', opening())[0], 202)
        status, body = self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 1)})
        self.assertEqual((status, body['runId'], body['step']), (202, '41', 'fetch-info'))
        self.assertEqual(self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 2)})[0], 200)
        self.assertEqual(self.call('/v1/runs/41/steps/store', {'resumeUrl': waiting('41', 3)}), (409, {'error': 'out-of-order'}))
        self.assertEqual(self.call('/v1/runs/41/steps/nothing', {'resumeUrl': waiting('41', 3)}), (400, {'error': 'unknown-step'}))
        self.assertEqual(self.call('/v1/runs/41/steps/render', {'resumeUrl': 'https://elsewhere.example/steal'}), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('/v1/runs/41/steps/render', {}), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('/v1/runs/9/steps/fetch-info', {'resumeUrl': waiting('9')}), (404, {'error': 'not-found'}))
        self.assertEqual(declared(self.server, '/v1/runs/41/steps/render', 60, key=None), (401, {'error': 'unauthorized'}))

    def test_a_step_names_its_try_and_whether_it_is_the_last(self) -> None:
        self.kind.refusals = [MAY_PASS]
        self.call('/v1/runs', opening())
        self.assertEqual(self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 1), 'try': 1, 'last': False})[0], 202)
        deadline = time.monotonic() + 5
        while self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 2), 'try': 2, 'last': True})[0] == 409 and time.monotonic() < deadline:
            time.sleep(0.01)  # 409 until the first try has failed and asked for the second
        self.assertEqual(self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 2), 'try': 2, 'last': True})[0], 200, 'known by now')
        for told in ({'try': 0}, {'try': '2'}, {'last': 'no'}):
            self.assertEqual(self.call('/v1/runs/41/steps/render', {'resumeUrl': waiting('41', 3), **told}), (400, {'error': 'bad-request'}), told)

    def test_a_steps_ask_hands_its_stage_what_it_carries_and_what_the_run_lends_is_read_with_the_key(self) -> None:
        self.kind.hold.clear()
        self.call('/v1/runs', opening())
        handed = {'lines': [{'n': 1, 'hook': 'three words here', 'destination': ''}]}
        self.assertEqual(self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 1), 'given': ['not', 'an', 'object']}), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('/v1/runs/41/steps/fetch-info', {'resumeUrl': waiting('41', 1)})[0], 202)
        deadline = time.monotonic() + 5
        while self.call('/v1/runs/41/steps/render', {'resumeUrl': waiting('41', 2), 'given': handed})[0] == 409 and time.monotonic() < deadline:
            time.sleep(0.01)  # 409 while the first stage is still at work
        self.assertTrue(self.kind.in_render.wait(5))
        self.assertEqual(self.kind.handed['render'], handed)

        def read(path: str, key: str | None = KEY) -> tuple[int, str | None, bytes]:
            request = urllib.request.Request(self.base + path)
            if key is not None:
                request.add_header(KEY_HEADER, key)
            try:
                with urllib.request.urlopen(request, timeout=5) as answer:
                    return answer.status, answer.headers.get('content-type'), answer.read()
            except urllib.error.HTTPError as error:
                return error.code, None, b''

        self.assertEqual(read(f'/v1/runs/41/lent/{LENT_NAME}'), (200, 'audio/ogg', LENT_BYTES))
        self.assertEqual(read(f'/v1/runs/41/lent/{LENT_NAME}', key=None)[0], 401)
        self.assertEqual(read('/v1/runs/41/lent/clip-1.mp4')[0], 404)
        self.assertEqual(read(f'/v1/runs/9/lent/{LENT_NAME}')[0], 404)

    def test_a_run_is_abandoned_through_its_own_address(self) -> None:
        self.call('/v1/runs', opening())
        self.assertEqual(self.call('/v1/runs/41/abandon', {}), (200, {'runId': '41', 'abandoned': True}))
        self.assertEqual(self.call('/v1/runs/9/abandon', {}), (404, {'error': 'not-found'}))
        self.assertEqual(declared(self.server, '/v1/runs/41/abandon', 2, key=None), (401, {'error': 'unauthorized'}))


    def test_a_run_is_stopped_through_its_own_address(self) -> None:
        self.call('/v1/runs', opening())
        self.assertIn(self.call('/v1/runs/41/cancel', {}), ((202, {'runId': '41', 'status': 'stopping'}),
                                                           (200, {'runId': '41', 'status': 'cancelled'})))
        until = time.monotonic() + 5
        while self.call('/v1/runs/41/cancel', {})[0] == 202 and time.monotonic() < until:
            time.sleep(0.01)
        self.assertEqual(self.call('/v1/runs/41/cancel', {}), (200, {'runId': '41', 'status': 'cancelled'}))
        self.assertEqual(self.call('/v1/runs/9/cancel', {}), (404, {'error': 'not-found'}))
        self.assertEqual(declared(self.server, '/v1/runs/41/cancel', 2, key=None), (401, {'error': 'unauthorized'}))

    def test_a_run_stopped_in_the_line_leaves_no_file_of_its_owner(self) -> None:
        self.server.intake = Intake(self.home, wake=lambda *_: None)
        self.call('/v1/runs', opening())
        self.call('/v1/runs', opening('42'))
        self.server.intake.receive('42', 0, 4, io.BytesIO(b'clip').read, 4)
        kept = self.home / 'intake' / '42'
        self.assertTrue(kept.exists())
        self.assertEqual(self.call('/v1/runs/42/cancel', {}), (200, {'runId': '42', 'status': 'cancelled'}))
        self.assertFalse(kept.exists())


if __name__ == '__main__':
    unittest.main()
