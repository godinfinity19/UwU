"""The service's door, over a real socket: the key, the limits, and the three addresses."""

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable
from unittest import mock

from tests import door
from tests.run_lifetime import ClosingRuns, release
from uwu_media.api import MAX_BODY_BYTES, Server
from uwu_media.engine import KEY_HEADER
from uwu_media.intake import STRETCH_MAX_BYTES, Intake
from uwu_media.progress import Stage
from uwu_media.runs import ENDED, HANDED_MAX_BYTES, Failed, Refused, Run, Work

KEY = 'the-shared-key-between-engine-and-service-0001'


class Quick:
    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('tools', 1), Stage('save', 1)]

    def do(self, work: Work) -> dict[str, object]:
        with work.stage('tools'):
            pass
        with work.stage('save'):
            pass
        return {'ok': True}


CLIP = b'\x00\x00\x00\x18ftypmp42' + bytes(range(256)) * 9000  # over two of the door's pieces
POSTER = b'\xff\xd8\xff\xe0 a poster'
PREVIEW = b'\x00\x00\x00\x18ftypmp42 the small copy to watch'


class Maker(Quick):
    """A run that leaves a clip, its poster and its small copy, as a clips run does, beside a file it must never hand out."""

    def do(self, work: Work) -> dict[str, object]:
        out = work.folder / 'out'
        out.mkdir()
        (out / 'clip-1.mp4').write_bytes(CLIP)
        (out / 'clip-1.jpg').write_bytes(POSTER)
        (out / 'clip-1-preview.mp4').write_bytes(PREVIEW)
        (out / 'clip-1-preview.jpg').write_bytes(b'no such file is ever made, and none is handed out')
        (out / 'clip-1.mkv').write_bytes(b'not for handing out')
        return super().do(work)


class Owned(Quick):
    """A run made from its owner's own file: the file goes as the run ends, however it ends."""

    def __init__(self, files: Callable[[], Intake]) -> None:
        self._files = files

    def do(self, work: Work) -> dict[str, object]:
        try:
            if work.given.get('fails'):
                raise Failed('no-file')
            return super().do(work)
        finally:
            self._files().let_go(work.folder.name)


class ApiTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.ended = threading.Event()
        runs = ClosingRuns(Path(folder.name), {'check': Quick(), 'clips': Maker(), 'owned': Owned(lambda: self.intake)},
                           lambda run: None, lambda run: self.ended.set())
        runs.start()
        # Every id a test here starts: its run is closed after the door is shut and before the folder goes.
        self.addCleanup(release, runs, '41', '44', '51', '52', '61', '71', '72', '73')
        self.woken: list[tuple[str, dict]] = []
        self.intake = Intake(Path(folder.name), lambda address, body: self.woken.append((address, body)), room=lambda _p: 1 << 40,
                             wake_later=lambda work: work())
        self.server = Server(('127.0.0.1', 0), KEY, runs, intake=self.intake)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'

    def call(self, method: str, path: str, body: object = None, key: str | None = KEY, raw: bytes | None = None) -> tuple[int, dict]:
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        request = urllib.request.Request(self.base + path, data=data, method=method)
        if key is not None:
            request.add_header(KEY_HEADER, key)
        try:
            with urllib.request.urlopen(request, timeout=5) as answer:
                return answer.status, json.loads(answer.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read() or b'{}')

    def start(self, run_id: str = '41') -> tuple[int, dict]:
        return self.call('POST', '/v1/runs', {'kind': 'check', 'run': {'id': run_id, 'workflowId': 'wf-9'}})

    def test_health_needs_no_key_and_says_only_that_it_is_up(self) -> None:
        self.assertEqual(self.call('GET', '/healthz', key=None), (200, {'ok': True}))

    def test_without_the_key_every_other_address_gets_401_and_nothing_else(self) -> None:
        # no body: one the service never reads would make Windows reset the connection before the answer is read
        for method, path in (('GET', '/'), ('GET', '/v1/runs'), ('GET', '/v1/runs/../../etc'), ('POST', '/v1/runs/41'), ('GET', '/v1/secrets'), ('GET', '/healthz/')):
            self.assertEqual(self.call(method, path, key=None), (401, {'error': 'unauthorized'}), f'{method} {path}')

    def test_a_run_starts_with_the_key_and_can_be_followed_to_its_end(self) -> None:
        status, body = self.start()
        self.assertEqual((status, body['runId'], body['stages']), (202, '41', ['tools', 'save']))
        self.assertTrue(self.ended.wait(5))
        status, view = self.call('GET', '/v1/runs/41')
        self.assertEqual((status, view['status'], view['result']), (200, 'succeeded', {'ok': True}))
        self.assertEqual([stage['state'] for stage in view['progress']['stages']], ['done', 'done'])

    def test_the_same_run_again_answers_the_run_already_known(self) -> None:
        self.start()
        status, body = self.start()
        self.assertEqual((status, body['runId']), (200, '41'))

    def test_a_start_asked_for_again_under_its_key_is_refused_and_the_key_answers_the_run(self) -> None:
        key = 'start-7b0d6f1e3a524c0f9d3e5f1a2b3c4d5e'
        asked = lambda run_id: {'kind': 'check', 'run': {'id': run_id, 'workflowId': 'wf-9'}, 'input': {'start': key}}  # noqa: E731
        self.assertEqual(self.call('GET', f'/v1/runs/{key}'), (404, {'error': 'not-found'}))
        self.assertEqual(self.call('POST', '/v1/runs', asked('41'))[0], 202)
        self.assertEqual(self.call('POST', '/v1/runs', asked('42')), (409, {'error': 'already-started'}))
        status, view = self.call('GET', f'/v1/runs/{key}')
        self.assertEqual((status, view['runId']), (200, '41'))
        self.assertTrue(self.ended.wait(5))

    def test_nothing_is_done_or_shown_without_the_key(self) -> None:
        self.start()
        for key in (None, '', 'wrong', KEY[:-1], KEY + 'x'):
            self.assertEqual(self.declared('/v1/runs', 60, key=key)[0], 401)
            self.assertEqual(self.call('GET', '/v1/runs/41', key=key)[0], 401)
        self.assertEqual(self.call('GET', '/v1/runs/42')[0], 404, 'the refused start never became a run')

    def test_a_body_is_refused_before_it_is_read_when_it_is_too_large_or_not_json(self) -> None:
        self.assertEqual(self.declared('/v1/runs', MAX_BODY_BYTES + 1), (413, {'error': 'too-large'}))
        self.assertEqual(self.call('POST', '/v1/runs', raw=b'{not json')[0], 400)
        self.assertEqual(self.call('POST', '/v1/runs', {'kind': 'nothing', 'run': {'id': '43', 'workflowId': 'w'}}), (400, {'error': 'unknown-kind'}))

    def test_a_stepped_runs_workflow_hands_it_a_picture_as_the_body_itself(self) -> None:
        opened = {'kind': 'check', 'run': {'id': '44', 'workflowId': 'wf-9', 'resumeUrl': 'https://n8n.example/webhook-waiting/44?signature=t'},
                  'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)
        scene = b'\x89PNG\r\n\x1a\n a painted scene'
        self.assertEqual(self.call('POST', '/v1/runs/44/hand/clip-1-scene', raw=scene), (200, {'runId': '44', 'handed': 'clip-1-scene'}))
        self.assertEqual(self.call('POST', '/v1/runs/44/hand/clip-1-scene', raw=b'{"not": "a picture"}'), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('POST', '/v1/runs/44/hand/clip-1-poster', raw=scene), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('POST', '/v1/runs/45/hand/clip-1-scene', raw=scene), (404, {'error': 'not-found'}))
        self.assertEqual(self.declared('/v1/runs/44/hand/clip-1-scene', HANDED_MAX_BYTES + 1)[0], 413)
        self.assertEqual(self.declared('/v1/runs/44/hand/clip-1-scene', len(scene), key=None), (401, {'error': 'unauthorized'}))
        self.assertEqual(self.call('POST', '/v1/runs/44/abandon', {})[0], 200)
        self.assertTrue(self.ended.wait(5))

    def declared(self, path: str, length: int, key: str | None = KEY) -> tuple[int, dict]:
        """What a POST the door refuses unread is answered, its body never sent (`door.declared`)."""
        return door.declared(self.server, path, length, key)

    def fetch(self, path: str, key: str | None = KEY) -> tuple[int, str, bytes]:
        request = urllib.request.Request(self.base + path)
        if key is not None:
            request.add_header(KEY_HEADER, key)
        try:
            with urllib.request.urlopen(request, timeout=5) as answer:
                return answer.status, answer.headers.get('content-type', ''), answer.read()
        except urllib.error.HTTPError as error:
            return error.code, error.headers.get('content-type', ''), error.read()

    def test_an_ended_runs_clip_and_poster_are_handed_out_whole_with_the_key(self) -> None:
        self.call('POST', '/v1/runs', {'kind': 'clips', 'run': {'id': '51', 'workflowId': 'w'}})
        self.assertTrue(self.ended.wait(5))
        self.assertEqual(self.fetch('/v1/files/51/clip-1.mp4'), (200, 'video/mp4', CLIP))
        self.assertEqual(self.fetch('/v1/files/51/clip-1.jpg'), (200, 'image/jpeg', POSTER))
        self.assertEqual(self.fetch('/v1/files/51/clip-1-preview.mp4'), (200, 'video/mp4', PREVIEW), 'the small copy a page plays')
        self.assertEqual(self.fetch('/v1/files/51/clip-1-preview.mp4', key=None)[0], 401)
        self.assertEqual(self.fetch('/v1/files/51/clip-1.mp4', key=None)[0], 401)
        self.assertEqual(self.fetch('/v1/files/51/clip-1.mp4', key='wrong')[0], 401)

    def test_no_other_file_is_handed_out(self) -> None:
        self.call('POST', '/v1/runs', {'kind': 'clips', 'run': {'id': '52', 'workflowId': 'w'}})
        self.assertTrue(self.ended.wait(5))
        for name in ('clip-1.mkv', 'run.json', 'events.jsonl', 'clip-2.mp4', '..', 'clip-1.mp4.', 'CLIP-1.MP4',
                     'clip-1-preview.jpg', 'clip-2-preview.mp4', 'clip-1-previews.mp4', 'clip-1-preview.mp4.', 'clips.json'):
            self.assertEqual(self.fetch(f'/v1/files/52/{name}')[0], 404, name)
        for path in ('/v1/files/52/../52/out/clip-1.mp4', '/v1/files/99/clip-1.mp4', '/v1/files/52', '/v1/files/52/out/clip-1.mp4'):
            self.assertEqual(self.fetch(path)[0], 404, path)

    def test_any_other_address_is_not_found(self) -> None:
        for method, path in (('GET', '/'), ('GET', '/v1/runs'), ('GET', '/v1/runs/../../etc'), ('POST', '/v1/runs/41'), ('GET', '/v1/secrets')):
            answer = self.declared(path, 2) if method == 'POST' else self.call(method, path)
            self.assertEqual(answer[0], 404, f'{method} {path}')


    def test_an_owner_file_comes_in_stretches_and_says_how_much_is_in(self) -> None:
        data = bytes(range(256)) * 16
        self.assertEqual(self.call('GET', '/v1/intake/1385'), (404, {'error': 'not-found'}))
        self.assertEqual(self.call('POST', '/v1/intake/1385/wait', {'resumeUrl': 'https://e.example/webhook-waiting/1385'})[0], 200)
        self.assertEqual(self.call('POST', f'/v1/intake/1385?offset=0&total={len(data)}', raw=data[:2048]),
                         (200, {'received': 2048, 'total': len(data), 'complete': False}))
        self.assertEqual(self.call('POST', f'/v1/intake/1385?offset=0&total={len(data)}', raw=data[:2048])[1]['received'], 2048)
        self.assertEqual(self.call('GET', '/v1/intake/1385'), (200, {'received': 2048, 'total': len(data), 'complete': False}))
        self.assertEqual(self.call('POST', f'/v1/intake/1385?offset=2048&total={len(data)}', raw=data[2048:])[1]['complete'], True)
        self.assertEqual(self.intake.file('1385').read_bytes(), data)
        self.assertEqual(len(self.woken), 1)

    def test_an_owner_file_stretch_that_cannot_be_taken_is_answered_by_its_reason(self) -> None:
        self.call('POST', '/v1/intake/1385?offset=0&total=100', raw=b'x' * 10)
        self.assertEqual(self.declared('/v1/intake/1385?offset=50&total=100', 10), (409, {'error': 'out-of-order'}))
        self.assertEqual(self.declared('/v1/intake/1385?offset=10&total=99', 10), (409, {'error': 'conflict'}))
        for query in ('', '?offset=0', '?offset=x&total=100', '?offset=0&total=100&offset=10', '?offset=-1&total=100'):
            self.assertEqual(self.declared(f'/v1/intake/1386{query}', 1), (400, {'error': 'bad-request'}), query)
        self.assertEqual(self.declared('/v1/intake/1386?offset=0&total=999999999', STRETCH_MAX_BYTES + 1)[0], 413)
        self.assertEqual(self.declared('/v1/intake/1386?offset=0&total=100', 10, key=None), (401, {'error': 'unauthorized'}))
        self.assertEqual(self.call('POST', '/v1/intake/1386/wait', {'resumeUrl': 'https://elsewhere.example/x'}), (400, {'error': 'bad-request'}))

    # ── a file whose run has ended ──────────────────────────────────────────────

    def assert_takes_no_file(self, run_id: str) -> None:
        """Neither a stretch, the first or a later one, nor a wait is taken for a run that has ended, and none leaves
        a trace; a request that is not one is still answered as it always was."""
        for offset in (0, 10, 90):
            self.assertEqual(self.declared(f'/v1/intake/{run_id}?offset={offset}&total=100', 10), (409, {'error': 'ended'}), offset)
        wait = {'resumeUrl': f'https://e.example/webhook-waiting/{run_id}'}
        self.assertEqual(self.call('POST', f'/v1/intake/{run_id}/wait', wait), (409, {'error': 'ended'}))
        self.assertFalse((self.home / 'intake' / run_id).exists())
        self.assertEqual(self.call('GET', f'/v1/intake/{run_id}'), (404, {'error': 'not-found'}))
        self.assertEqual(self.woken, [])
        self.assertEqual(self.declared(f'/v1/intake/{run_id}?offset=0&total=100', 10, key=None), (401, {'error': 'unauthorized'}))
        self.assertEqual(self.declared(f'/v1/intake/{run_id}?offset=95&total=100', 10), (400, {'error': 'bad-request'}))
        self.assertEqual(self.declared(f'/v1/intake/{run_id}?offset=x&total=100', 10), (400, {'error': 'bad-request'}))
        self.assertEqual(self.declared(f'/v1/intake/{run_id}?offset=0&total=999999999', STRETCH_MAX_BYTES + 1)[0], 413)
        self.assertEqual(self.call('POST', f'/v1/intake/{run_id}/wait', {'resumeUrl': 'https://elsewhere.example/x'}), (400, {'error': 'bad-request'}))

    def test_a_file_is_taken_while_its_run_lives_and_none_of_it_once_the_run_has_ended(self) -> None:
        opened = {'kind': 'owned', 'run': {'id': '61', 'workflowId': 'wf-9'}, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)
        self.assertEqual(self.call('POST', '/v1/intake/61?offset=0&total=100', raw=b'x' * 10)[0], 200)
        self.assertEqual(self.call('POST', '/v1/runs/61/abandon', {})[0], 200)
        self.assertTrue(self.ended.wait(5))
        self.assertFalse((self.home / 'intake' / '61').exists(), 'the file went with its run')
        self.assert_takes_no_file('61')

    def test_a_run_that_ended_before_a_restart_takes_no_file_either(self) -> None:
        self.start()
        self.assertTrue(self.ended.wait(5))
        restarted = ClosingRuns(self.home, {'check': Quick()}, lambda run: None, lambda run: None)
        self.assertEqual(restarted.recover(), 0)
        self.server.runs = restarted  # the same door, after a restart: run 41 is known by its folder alone
        self.assert_takes_no_file('41')
        self.assertEqual(self.call('POST', '/v1/intake/1385/wait', {'resumeUrl': 'https://e.example/webhook-waiting/1385'}),
                         (200, {'runId': '1385', 'waiting': True}), 'one nobody knows is taken as ever')
        self.assertEqual(self.call('POST', '/v1/intake/1385?offset=0&total=100', raw=b'x' * 10)[0], 200)

    # ── a run started on a ready sample ─────────────────────────────────────────

    VIDEO, SAMPLE = 'NCpd1aaZvQ0', bytes(range(256)) * 30

    def keep_sample(self) -> Path:
        sample = self.home / 'ready' / self.VIDEO / 'file'
        sample.parent.mkdir(parents=True)
        sample.write_bytes(self.SAMPLE)
        return sample

    def start_ready(self, run_id: object = '71', ready: object = VIDEO, **asked: object) -> tuple[int, dict]:
        body = {'kind': 'owned', 'run': {'id': run_id, 'workflowId': 'wf-9'}, 'input': {'ready': ready}, 'stepped': True}
        return self.call('POST', '/v1/runs', {**body, **asked})

    def test_a_start_that_names_a_ready_sample_has_its_file_whole_and_its_wait_wakes_at_once(self) -> None:
        sample = self.keep_sample()
        self.assertEqual(self.start_ready()[0], 202)
        size = len(self.SAMPLE)
        self.assertEqual(self.call('GET', '/v1/intake/71'), (200, {'received': size, 'total': size, 'complete': True}))
        self.assertTrue(os.path.samefile(self.intake.file('71'), sample))
        wait = 'https://e.example/webhook-waiting/71'
        self.assertEqual(self.call('POST', '/v1/intake/71/wait', {'resumeUrl': wait}),
                         (200, {'runId': '71', 'waiting': True, 'received': size, 'total': size, 'complete': True}))
        self.assertEqual([(address, body['outcome'], body['findings']) for address, body in self.woken], [(wait, 'done', {'bytes': size})])

    def test_a_sample_that_is_not_here_is_said_and_no_run_is_known(self) -> None:
        self.keep_sample()
        for ready in ('aaaaaaaaaaa', '../../etc/x', '', 42, [self.VIDEO]):
            self.assertEqual(self.start_ready(ready=ready), (410, {'error': 'no-sample'}), ready)
        self.assertEqual(self.call('GET', '/v1/runs/71'), (404, {'error': 'not-found'}))
        self.assertFalse((self.home / 'intake').exists())
        self.assertEqual(self.start_ready()[0], 202, 'and the same run may still be started on one that is')

    def test_a_start_with_no_ready_sample_named_is_the_start_it_always_was(self) -> None:
        self.assertEqual(self.start_ready('71', ready=None)[0], 202)
        self.assertEqual(self.start_ready('72', input={})[0], 202)
        self.assertEqual(self.start_ready('73', input=None)[0], 202)
        self.assertFalse((self.home / 'intake').exists())

    def test_a_second_start_of_a_known_run_links_nothing(self) -> None:
        sample = self.keep_sample()
        self.assertEqual(self.start_ready()[0], 202)
        with mock.patch.object(self.intake, 'take_ready', side_effect=AssertionError('the run is known')):
            self.assertEqual(self.start_ready()[0], 200)
        self.assertEqual(self.call('POST', '/v1/runs/71/abandon', {})[0], 200)
        self.assertTrue(self.ended.wait(5))
        sample.unlink()  # a known run is answered as itself, whatever became of the sample since
        self.assertEqual(self.start_ready()[0], 200)
        self.assertFalse((self.home / 'intake' / '71').exists(), 'and no file is made for a run that is over')

    def test_the_sample_stays_when_its_run_succeeds_fails_or_is_let_go(self) -> None:
        sample = self.keep_sample()
        ends = [('71', {'stepped': False}), ('72', {'stepped': False, 'input': {'ready': self.VIDEO, 'fails': True}}), ('73', {})]
        for run_id, asked in ends:
            self.ended.clear()
            self.assertEqual(self.start_ready(run_id, **asked)[0], 202)
            if run_id == '73':
                self.assertEqual(self.call('POST', '/v1/runs/73/abandon', {})[0], 200)
            self.assertTrue(self.ended.wait(5))
            self.assertFalse((self.home / 'intake' / run_id).exists(), run_id)
            self.assertEqual(sample.read_bytes(), self.SAMPLE, run_id)
        self.assertEqual([self.call('GET', f'/v1/runs/{run_id}')[1]['status'] for run_id, _ in ends], ['succeeded', 'failed', 'failed'])

    def test_a_start_that_is_refused_keeps_nothing_of_the_sample_for_its_run(self) -> None:
        sample = self.keep_sample()
        self.assertEqual(self.start_ready(kind='nothing'), (400, {'error': 'unknown-kind'}))
        with mock.patch.object(self.server.runs, 'accept', side_effect=Refused('busy')):
            self.assertEqual(self.start_ready(), (503, {'error': 'busy'}))
        self.assertFalse((self.home / 'intake' / '71').exists())
        self.assertEqual(sample.read_bytes(), self.SAMPLE)

    def test_a_sample_start_asked_again_under_its_key_is_refused_and_leaves_no_file_of_its_own(self) -> None:
        sample = self.keep_sample()
        named = {'ready': self.VIDEO, 'start': 'start-' + '4e' * 16}
        self.assertEqual(self.start_ready('71', input=named)[0], 202)
        self.assertEqual(self.start_ready('72', input=named), (409, {'error': 'already-started'}))
        self.assertFalse((self.home / 'intake' / '72').exists(), 'the sample linked for the refused start is let go')
        self.assertTrue(os.path.samefile(self.intake.file('71'), sample), 'and the run the key began keeps its own')

    def test_a_refused_start_never_takes_the_file_of_a_run_started_beside_it(self) -> None:
        self.keep_sample()
        accept = self.server.runs.accept

        def taken_meanwhile(body: object) -> None:
            accept(body)  # the same start, sent twice: the other one took the last place in line
            raise Refused('busy')

        with mock.patch.object(self.server.runs, 'accept', taken_meanwhile):
            self.assertEqual(self.start_ready()[0], 503)
        self.assertIsNotNone(self.intake.file('71'))

    def test_a_file_the_owner_already_sent_is_kept_by_a_refused_start(self) -> None:
        self.keep_sample()
        self.assertEqual(self.call('POST', '/v1/intake/71?offset=0&total=10', raw=b'x' * 10)[0], 200)
        self.assertEqual(self.start_ready(kind='nothing')[0], 400)
        self.assertEqual(self.intake.file('71').read_bytes(), b'x' * 10)

    def test_a_ready_start_that_names_no_run_is_refused_and_so_is_one_with_no_intake(self) -> None:
        self.keep_sample()
        for run in ({'workflowId': 'w'}, {'id': 42, 'workflowId': 'w'}, {'id': ['71'], 'workflowId': 'w'}, {'id': '../x', 'workflowId': 'w'}, None, 'x'):
            self.assertEqual(self.start_ready(run=run), (400, {'error': 'bad-request'}), run)
        self.server.intake = None
        self.assertEqual(self.start_ready(), (400, {'error': 'bad-request'}))
        self.assertFalse((self.home / 'intake').exists())


class FileEndCheckTest(unittest.TestCase):
    """Whether a run takes any more of its file (`Runs.file_end_check`), as it is asked before a stretch is read and after."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.runs = self.service()

    def service(self) -> ClosingRuns:
        """A service that is not started: a run it takes stays in line."""
        return ClosingRuns(self.home, {'check': Quick()}, lambda run: None, lambda run: None)

    def accept(self, run_id: str, stepped: bool = True) -> Run:
        return self.runs.accept({'kind': 'check', 'run': {'id': run_id, 'workflowId': 'w'}, 'stepped': stepped})[0]

    def test_a_live_run_and_one_nobody_knows_take_their_file(self) -> None:
        self.accept('41')
        self.accept('42', stepped=False)
        for run_id in ('41', '42', '1385'):
            self.assertIs(self.runs.file_end_check(run_id)(), False, run_id)

    def test_an_answer_got_before_the_end_hears_of_it(self) -> None:
        def closed(run: Run) -> None:
            run.steps.close()

        def finished(run: Run) -> None:
            run.status = 'failed'

        def let_go(run: Run) -> None:
            run.abandoned = True

        for n, end in enumerate((closed, finished, let_go, lambda run: self.runs.abandon(run.id))):
            run = self.accept(str(n))
            check = self.runs.file_end_check(run.id)
            self.assertIs(check(), False)
            end(run)
            self.assertIs(check(), True)
            self.assertIs(self.runs.file_end_check(run.id)(), True)
        single = self.accept('9', stepped=False)
        check = self.runs.file_end_check('9')
        finished(single)
        self.assertIs(check(), True, 'a run with no gates is over when it has ended')

    def test_a_run_not_in_mind_is_told_by_the_mark_its_folder_got_whenever_that_came(self) -> None:
        check = self.runs.file_end_check('41')
        self.assertIs(check(), False)
        (self.home / 'runs' / '41').mkdir(parents=True)
        self.assertIs(check(), False, 'a folder alone is not an end')
        (self.home / 'runs' / '41' / ENDED).touch()
        self.assertIs(check(), True)

    def test_a_run_in_mind_is_never_told_by_the_mark_of_one_that_had_its_id(self) -> None:
        self.accept('41')
        (self.home / 'runs' / '41' / ENDED).touch()
        self.assertIs(self.runs.file_end_check('41')(), False)

    def test_an_id_that_is_not_one_reaches_no_folder(self) -> None:
        (self.home / 'outside').mkdir()
        (self.home / 'outside' / ENDED).touch()
        (self.home / 'runs').mkdir()
        for run_id in ('../outside', '..', '', 'a' * 65, '41\n'):
            self.assertIs(self.runs.file_end_check(run_id)(), False, run_id)

    def test_the_answer_is_given_while_the_registry_is_held(self) -> None:
        self.accept('41')
        checks, answers = [self.runs.file_end_check('41'), self.runs.file_end_check('1385')], []
        with self.runs._lock:  # the intake asks under its own lock: one that waited for this one there could wait for ever
            asking = threading.Thread(target=lambda: answers.extend(check() for check in checks), daemon=True)
            asking.start()
            asking.join(5)
            self.assertEqual(answers, [False, False])


if __name__ == '__main__':
    unittest.main()
