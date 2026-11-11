"""The service's door, over a real socket: the key, the limits, and the three addresses."""

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from uwu_media.api import MAX_BODY_BYTES, Server
from uwu_media.engine import KEY_HEADER
from uwu_media.progress import Stage
from uwu_media.runs import Run, Runs, Work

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


class ApiTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.ended = threading.Event()
        runs = Runs(Path(folder.name), {'check': Quick()}, lambda run: None, lambda run: self.ended.set())
        runs.start()
        self.server = Server(('127.0.0.1', 0), KEY, runs, 'here')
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
        status, body = self.call('GET', '/healthz', key=None)
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {'ok', 'version', 'reports'})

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

    def test_any_other_address_is_not_found(self) -> None:
        for method, path in (('GET', '/'), ('GET', '/v1/runs'), ('GET', '/v1/runs/../../etc'), ('POST', '/v1/runs/41'), ('GET', '/v1/secrets')):
            self.assertEqual(self.call(method, path, body={} if method == 'POST' else None)[0], 404, f'{method} {path}')


if __name__ == '__main__':
    unittest.main()
