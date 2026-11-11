"""Where events go: signed as the control plane checks them, newest first, and never to an address a caller chose."""

import base64
import json
import tempfile
import threading
import unittest
from pathlib import Path

from uwu_media.engine import KEY_HEADER, ResumeError, resume, resume_target
from uwu_media.reporting import SIGNATURE_HEADER, TIMESTAMP_HEADER, ControlPlane, EventLog, sign

ENGINE = 'http://n8n:5678'
KEY = 'k' * 40


class SigningTest(unittest.TestCase):
    def test_the_signature_is_the_one_the_control_plane_computes(self) -> None:
        # the same three values and the same answer are asserted in app/src/lib/live/run-signature.test.ts
        signature = sign('a-shared-secret-for-the-contract-test', 1762887600, '{"runId":"7","status":"running"}')
        self.assertEqual(signature, 'v1=54d626ec1485401fbd703b36f8d3d467cc06441647593d0183b525c97bd77d0d')


class Link:
    """A control plane that answers what a test tells it, and remembers what it was sent."""

    def __init__(self, answers: list[int]) -> None:
        self.answers, self.sent = answers, []
        self.hold = threading.Event()
        self.hold.set()
        self.arrived = threading.Event()

    def __call__(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        self.arrived.set()
        self.hold.wait(5)
        self.sent.append((url, json.loads(body), headers))
        return self.answers.pop(0) if self.answers else 204


class ControlPlaneTest(unittest.TestCase):
    def plane(self, link: Link) -> ControlPlane:
        plane = ControlPlane('https://dashboard.example/api/hooks/runs/c-1', 'secret', send=link, sleep=lambda _seconds: None)
        self.addCleanup(plane.close)
        return plane

    def test_an_event_arrives_signed_over_its_exact_body(self) -> None:
        link = Link([204])
        plane = self.plane(link)
        plane.tell({'runId': '7', 'status': 'running'})
        self.assertTrue(plane.settle(5))
        url, event, headers = link.sent[0]
        self.assertEqual(url, 'https://dashboard.example/api/hooks/runs/c-1')
        self.assertEqual(event, {'runId': '7', 'status': 'running'})
        self.assertEqual(headers[SIGNATURE_HEADER], sign('secret', int(headers[TIMESTAMP_HEADER]), '{"runId":"7","status":"running"}'))

    def test_under_a_slow_link_only_the_newest_waiting_event_is_sent(self) -> None:
        link = Link([204, 204])
        link.hold.clear()
        plane = self.plane(link)
        plane.tell({'seq': 1})
        self.assertTrue(link.arrived.wait(5))  # the first is on the wire
        plane.tell({'seq': 2})
        plane.tell({'seq': 3})
        link.hold.set()
        self.assertTrue(plane.settle(5))
        self.assertEqual([event for _url, event, _headers in link.sent], [{'seq': 1}, {'seq': 3}])

    def test_an_event_is_tried_again_until_the_control_plane_takes_it(self) -> None:
        link = Link([0, 503, 204])
        plane = self.plane(link)
        plane.tell({'seq': 9})
        self.assertTrue(plane.settle(5))
        self.assertEqual(len(link.sent), 3)

    def test_a_refusal_for_good_is_not_tried_again(self) -> None:
        link = Link([401, 204])
        plane = self.plane(link)
        plane.tell({'seq': 9})
        self.assertTrue(plane.settle(5))
        self.assertEqual(len(link.sent), 1)


class EventLogTest(unittest.TestCase):
    def test_every_event_is_one_line_in_the_runs_own_folder(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            log = EventLog(Path(home))
            log.write('41', {'runId': '41', 'status': 'queued'})
            log.write('41', {'runId': '41', 'status': 'running'})
            lines = (Path(home) / 'runs' / '41' / 'events.jsonl').read_text(encoding='utf-8').splitlines()
            self.assertEqual([json.loads(line)['event']['status'] for line in lines], ['queued', 'running'])


class ResumeTest(unittest.TestCase):
    def test_only_the_path_is_taken_and_it_is_called_on_the_engines_own_address(self) -> None:
        given = 'https://evil.example/webhook-waiting/88?signature=abc'
        self.assertEqual(resume_target(ENGINE, given), 'http://n8n:5678/webhook-waiting/88?signature=abc')
        self.assertEqual(resume_target(ENGINE, 'https://n8n.example/webhook-waiting/88/done'), 'http://n8n:5678/webhook-waiting/88/done')

    def test_an_address_that_is_not_a_waiting_address_is_refused(self) -> None:
        for given in (
            'https://n8n.example/webhook/uwu/content-repost',
            'https://n8n.example/webhook-waiting/../rest/users',
            'https://n8n.example/webhook-waiting/88/a/b',
            'https://n8n.example/rest/workflows',
            'not an address',
            '',
        ):
            with self.assertRaises(ResumeError, msg=given):
                resume_target(ENGINE, given)

    def test_the_engine_is_asked_again_while_the_run_is_not_waiting_yet(self) -> None:
        link = Link([404, 409, 200])
        woken = resume(ENGINE, 'https://x/webhook-waiting/88', KEY, {'runId': '88', 'outcome': 'succeeded'}, send=link, sleep=lambda _s: None)
        self.assertTrue(woken)
        self.assertEqual(len(link.sent), 3)
        url, summary, headers = link.sent[-1]
        self.assertEqual(url, 'http://n8n:5678/webhook-waiting/88')
        self.assertEqual(summary, {'runId': '88', 'outcome': 'succeeded'})
        # the engine stores this call's headers: it is given a token that expires, and never the key
        self.assertNotIn(KEY_HEADER, headers)
        self.assertNotIn(KEY, json.dumps(headers))
        kind, token = headers['authorization'].split(' ')
        claims = json.loads(base64.urlsafe_b64decode(token.split('.')[1] + '=='))
        self.assertEqual((kind, claims['sub'], claims['exp'] - claims['iat']), ('Bearer', 'resume', 60))

    def test_it_says_so_when_the_engine_never_takes_the_end(self) -> None:
        link = Link([500] * 20)
        self.assertFalse(resume(ENGINE, 'https://x/webhook-waiting/88', KEY, {}, send=link, sleep=lambda _s: None))


if __name__ == '__main__':
    unittest.main()
