"""Where events go: signed as the control plane checks them, newest first, and never to an address a caller chose."""

import base64
import json
import ssl
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from typing import Callable
from unittest import mock

from uwu_media import reporting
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


def eventually(check: Callable[[], object], timeout: float = 5) -> bool:
    """Whether `check` holds within the time given: for what another thread does after the call that set it going."""
    deadline = time.monotonic() + timeout
    while not check():
        if time.monotonic() > deadline:
            return False
        time.sleep(0.01)
    return True


NOT_REACHED = 'run {}: its event did not reach the control plane ({}); it is tried again until it does'


class ControlPlaneTest(unittest.TestCase):
    def plane(self, link: Callable[[str, bytes, dict[str, str]], int]) -> ControlPlane:
        self.lines: list[str] = []
        plane = ControlPlane('https://dashboard.example/api/hooks/runs/c-1', 'secret', send=link, sleep=lambda _seconds: None, note=self.lines.append)
        self.addCleanup(plane.close)
        return plane

    def test_an_event_arrives_signed_over_its_exact_body(self) -> None:
        link = Link([204])
        plane = self.plane(link)
        plane.tell({'runId': '7', 'status': 'running'})
        self.assertTrue(plane.settle('7', 5))
        url, event, headers = link.sent[0]
        self.assertEqual(url, 'https://dashboard.example/api/hooks/runs/c-1')
        self.assertEqual(event, {'runId': '7', 'status': 'running'})
        self.assertEqual(headers[SIGNATURE_HEADER], sign('secret', int(headers[TIMESTAMP_HEADER]), '{"runId":"7","status":"running"}'))

    def test_under_a_slow_link_only_the_newest_waiting_event_is_sent(self) -> None:
        link = Link([204, 204])
        link.hold.clear()
        plane = self.plane(link)
        plane.tell({'runId': '7', 'seq': 1})
        self.assertTrue(link.arrived.wait(5))  # the first is on the wire
        plane.tell({'runId': '7', 'seq': 2})
        plane.tell({'runId': '7', 'seq': 3})
        link.hold.set()
        self.assertTrue(plane.settle('7', 5))
        self.assertEqual([event['seq'] for _url, event, _headers in link.sent], [1, 3])

    def test_an_event_is_tried_again_until_the_control_plane_takes_it(self) -> None:
        link = Link([0, 503, 204])
        plane = self.plane(link)
        plane.tell({'runId': '7', 'seq': 9})
        self.assertTrue(plane.settle('7', 5))
        self.assertEqual(len(link.sent), 3)
        self.assertEqual(self.lines, [], 'an event taken within its first tries is nothing to tell')

    def test_a_refusal_for_good_is_not_tried_again_and_the_log_says_so(self) -> None:
        link = Link([401, 204])
        plane = self.plane(link)
        plane.tell({'runId': '7', 'status': 'succeeded'})
        self.assertFalse(plane.settle('7', 5), 'the last event of the run never reached the control plane')
        self.assertEqual(len(link.sent), 1)
        self.assertEqual(self.lines, ['run 7: the control plane refused its event (401); it is not sent again'])

    def test_an_event_nothing_takes_is_said_and_the_run_is_not_settled(self) -> None:
        link = Link([503] * 5)
        plane = self.plane(link)
        plane.tell({'runId': '7', 'status': 'succeeded'})
        self.assertFalse(plane.settle('7', 0.5))
        self.assertEqual(len(link.sent), 5, 'its first tries, at once; the next is a later one')
        self.assertEqual(self.lines, [NOT_REACHED.format('7', 503)])

    def test_an_event_not_taken_is_tried_later_until_the_control_plane_takes_it(self) -> None:
        link = Link([0] * 5 + [503, 204])
        with mock.patch.object(reporting, 'LATER_WAITS_SECONDS', (0.05,)):
            plane = self.plane(link)
            plane.tell({'runId': '7', 'status': 'succeeded'})
            self.assertTrue(plane.settle('7', 5), 'the run ended while the control plane was away, and still reaches it')
        self.assertEqual(len(link.sent), 7)
        self.assertEqual(self.lines, [NOT_REACHED.format('7', 'no answer'), 'run 7: the control plane has taken its newest event'])

    def test_a_newer_event_of_the_run_replaces_the_one_kept_for_a_later_try(self) -> None:
        sent: list[int] = []

        def link(_url: str, body: bytes, _headers: dict[str, str]) -> int:
            seq = json.loads(body)['seq']
            sent.append(seq)
            return 204 if seq == 2 else 0

        with mock.patch.object(reporting, 'LATER_WAITS_SECONDS', (0.01,)):
            plane = self.plane(link)
            plane.tell({'runId': '7', 'seq': 1})
            self.assertTrue(eventually(lambda: len(sent) > 6), 'the first event is kept and tried again later')
            plane.tell({'runId': '7', 'seq': 2})
            self.assertTrue(plane.settle('7', 5))
            tries = len(sent)
            time.sleep(0.2)
        self.assertEqual(len(sent), tries, 'the kept one is not tried again once a newer one was taken')
        self.assertEqual(sent[-1], 2)

    def test_each_run_whose_events_are_refused_is_said_once(self) -> None:
        link = Link([401] * 4)
        plane = self.plane(link)
        for run_id, seq in (('7', 1), ('7', 2), ('7', 3), ('8', 1)):
            plane.tell({'runId': run_id, 'seq': seq})
            self.assertFalse(plane.settle(run_id, 5))
        self.assertEqual(len(link.sent), 4)
        self.assertEqual(self.lines, [
            'run 7: the control plane refused its event (401); it is not sent again',
            'run 8: the control plane refused its event (401); it is not sent again',
        ])

    def test_past_the_bound_the_run_untaken_longest_is_let_go_and_said(self) -> None:
        link = Link([0] * 15)
        with mock.patch.object(reporting, 'MAX_UNTAKEN', 2):
            plane = self.plane(link)
            for run_id, lines in (('5', 1), ('6', 2), ('7', 4)):
                plane.tell({'runId': run_id, 'status': 'succeeded'})
                self.assertTrue(eventually(lambda: len(self.lines) >= lines), run_id)
        self.assertEqual(self.lines, [
            NOT_REACHED.format('5', 'no answer'),
            NOT_REACHED.format('6', 'no answer'),
            NOT_REACHED.format('7', 'no answer'),
            'run 5: its event is let go untold; 2 other runs wait for the control plane',
        ])


class CertificateTest(unittest.TestCase):
    """Python inside the image has no certificate store of its own: with the default check every HTTPS report
    failed, and none would have reached the control plane the day reports were switched on (ISSUES BUG-25)."""

    def test_an_https_report_is_checked_against_the_bundle_the_image_carries(self) -> None:
        bundle = SimpleNamespace(where=lambda: '/opt/venv/certifi/cacert.pem')
        with mock.patch.dict(sys.modules, {'certifi': bundle}), \
                mock.patch.object(reporting.ssl, 'create_default_context', return_value='the check') as made:
            self.assertEqual(reporting.checked_context(), 'the check')
        made.assert_called_once_with(cafile='/opt/venv/certifi/cacert.pem')

    def test_where_the_bundle_is_not_installed_the_systems_own_store_is_used(self) -> None:
        with mock.patch.dict(sys.modules, {'certifi': None}), \
                mock.patch.object(reporting.ssl, 'create_default_context', return_value='the check') as made:
            self.assertEqual(reporting.checked_context(), 'the check')
        made.assert_called_once_with()

    def test_the_sender_of_reports_is_built_with_that_check(self) -> None:
        check = ssl.create_default_context()
        with mock.patch.object(reporting, 'checked_context', return_value=check):
            opener = reporting.build_opener()
        secure = [handler for handler in opener.handlers if isinstance(handler, urllib.request.HTTPSHandler)]
        self.assertEqual(len(secure), 1)
        self.assertIs(secure[0]._context, check)
        self.assertFalse(any(isinstance(handler, urllib.request.HTTPRedirectHandler) and not isinstance(handler, reporting._NoRedirect)
                             for handler in opener.handlers), 'and still follows no redirect')


class EventLogTest(unittest.TestCase):
    def test_every_event_is_one_line_in_the_runs_own_folder(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            log = EventLog(Path(home))
            log.write('41', {'runId': '41', 'status': 'queued'})
            log.write('41', {'runId': '41', 'status': 'running'})
            lines = (Path(home) / 'runs' / '41' / 'events.jsonl').read_text(encoding='utf-8').splitlines()
            self.assertEqual([json.loads(line)['event']['status'] for line in lines], ['queued', 'running'])


class ResumeTest(unittest.TestCase):
    def test_the_path_and_its_plain_query_are_called_on_the_engines_own_address(self) -> None:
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
