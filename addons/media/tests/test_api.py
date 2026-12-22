"""The service's door, over a real socket: the key, the limits, and the three addresses."""

import http.client
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from uwu_media.api import MAX_BODY_BYTES, Server
from uwu_media.engine import KEY_HEADER
from uwu_media.intake import STRETCH_MAX_BYTES, Intake
from uwu_media.progress import Stage
from uwu_media.runs import HANDED_MAX_BYTES, Run, Runs, Work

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


class ApiTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.ended = threading.Event()
        runs = Runs(Path(folder.name), {'check': Quick(), 'clips': Maker()}, lambda run: None, lambda run: self.ended.set())
        runs.start()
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
            self.assertEqual(self.call('POST', '/v1/runs', {'kind': 'check', 'run': {'id': '42', 'workflowId': 'w'}}, key=key)[0], 401)
            self.assertEqual(self.call('GET', '/v1/runs/41', key=key)[0], 401)
        self.assertEqual(self.call('GET', '/v1/runs/42')[0], 404, 'the refused start never became a run')

    def test_a_body_is_refused_before_it_is_read_when_it_is_too_large_or_not_json(self) -> None:
        self.assertEqual(self.call('POST', '/v1/runs', raw=b'x' * (MAX_BODY_BYTES + 1))[0], 413)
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
        self.assertEqual(self.declared('/v1/runs/44/hand/clip-1-scene', HANDED_MAX_BYTES + 1), 413)
        self.assertEqual(self.call('POST', '/v1/runs/44/hand/clip-1-scene', raw=scene, key=None), (401, {'error': 'unauthorized'}))
        self.assertEqual(self.call('POST', '/v1/runs/44/abandon', {})[0], 200)
        self.assertTrue(self.ended.wait(5))

    def declared(self, path: str, length: int) -> int:
        """The status a POST that only declares its length is answered with, its body never sent: a body the service
        never reads would make Windows reset the connection before the answer is read."""
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_address[1], timeout=5)
        try:
            connection.putrequest('POST', path)
            connection.putheader(KEY_HEADER, KEY)
            connection.putheader('content-length', str(length))
            connection.endheaders()
            return connection.getresponse().status
        finally:
            connection.close()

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
            self.assertEqual(self.call(method, path, body={} if method == 'POST' else None)[0], 404, f'{method} {path}')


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
        self.assertEqual(self.call('POST', '/v1/intake/1385?offset=50&total=100', raw=b'x' * 10), (409, {'error': 'out-of-order'}))
        self.assertEqual(self.call('POST', '/v1/intake/1385?offset=10&total=99', raw=b'x' * 10), (409, {'error': 'conflict'}))
        for query in ('', '?offset=0', '?offset=x&total=100', '?offset=0&total=100&offset=10', '?offset=-1&total=100'):
            self.assertEqual(self.call('POST', f'/v1/intake/1386{query}', raw=b'x'), (400, {'error': 'bad-request'}), query)
        self.assertEqual(self.declared('/v1/intake/1386?offset=0&total=999999999', STRETCH_MAX_BYTES + 1), 413)
        self.assertEqual(self.call('POST', '/v1/intake/1386?offset=0&total=100', raw=b'x' * 10, key=None), (401, {'error': 'unauthorized'}))
        self.assertEqual(self.call('POST', '/v1/intake/1386/wait', {'resumeUrl': 'https://elsewhere.example/x'}), (400, {'error': 'bad-request'}))


if __name__ == '__main__':
    unittest.main()
