"""What two independent reviewers found on 2026-11-11, each held by a test."""

import contextlib
import io
import json
import re
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from uwu_media import api as api_module
from uwu_media import runs as runs_module
from uwu_media.api import Server
from uwu_media.engine import ResumeError, resume_target
from uwu_media.progress import Plan, PlanError, Stage
from uwu_media.reporting import ControlPlane, EventLog, Outlets, post
from uwu_media.runs import Refused, Run, Runs, Work

KEY = 'the-shared-key-between-engine-and-service-0001'


def closed_unanswered(connection: socket.socket, request: bytes) -> bool:
    """Send a request and say whether the service closed the connection without a byte of answer. It may close
    before the request arrives or after: before, the answer is an empty read; after, the closed socket still held the
    unread request, so the connection is reset, which reads as an error (WinError 10053 here, 2026-12-14)."""
    try:
        connection.sendall(request)
        return connection.recv(4096) == b''
    except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
        return True


class Link:
    def __init__(self, answers: list[object]) -> None:
        self.answers, self.sent = answers, []
        self.hold = threading.Event()
        self.hold.set()
        self.arrived = threading.Event()

    def __call__(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        self.arrived.set()
        self.hold.wait(5)
        self.sent.append(json.loads(body))
        answer = self.answers.pop(0) if self.answers else 204
        if isinstance(answer, Exception):
            raise answer
        return answer


class SenderTest(unittest.TestCase):
    def plane(self, link: Link) -> ControlPlane:
        self.lines: list[str] = []
        plane = ControlPlane('https://dashboard.example/api/hooks/runs/c-1', 'secret', send=link, sleep=lambda _s: None, note=self.lines.append)
        self.addCleanup(plane.close)
        return plane

    def test_another_runs_event_never_drops_a_runs_last_one(self) -> None:
        link = Link([503, 204, 204])
        link.hold.clear()
        plane = self.plane(link)
        plane.tell({'runId': 'A', 'status': 'succeeded'})
        self.assertTrue(link.arrived.wait(5))  # A's last event is on the wire, about to be refused once
        plane.tell({'runId': 'B', 'status': 'queued'})
        link.hold.set()
        self.assertTrue(plane.settle('A', 5))
        self.assertTrue(plane.settle('B', 5))
        self.assertEqual([(event['runId'], event['status']) for event in link.sent], [('A', 'succeeded'), ('A', 'succeeded'), ('B', 'queued')])

    def test_a_newer_event_of_the_same_run_still_replaces_the_one_waiting(self) -> None:
        link = Link([204, 204])
        link.hold.clear()
        plane = self.plane(link)
        plane.tell({'runId': 'A', 'seq': 1})
        self.assertTrue(link.arrived.wait(5))
        plane.tell({'runId': 'A', 'seq': 2})
        plane.tell({'runId': 'A', 'seq': 3})
        link.hold.set()
        self.assertTrue(plane.settle('A', 5))
        self.assertEqual([event['seq'] for event in link.sent], [1, 3])

    def test_whatever_the_link_raises_does_not_end_the_sender(self) -> None:
        link = Link([RuntimeError('a status line nobody can read'), 204])
        plane = self.plane(link)
        with contextlib.redirect_stderr(io.StringIO()):
            plane.tell({'runId': 'A', 'seq': 1})
            self.assertFalse(plane.settle('A', 0.5), 'what was raised counts as no answer: the event is kept for later')
            plane.tell({'runId': 'A', 'seq': 2})
            self.assertTrue(plane.settle('A', 5))
        self.assertEqual([event['seq'] for event in link.sent], [1, 2])
        self.assertEqual(self.lines, [
            'run A: its event did not reach the control plane (no answer); it is tried again until it does',
            'run A: the control plane has taken its newest event',
        ])

    def test_a_peer_that_answers_nonsense_is_no_answer_not_a_crash(self) -> None:
        listener = socket.socket()
        listener.bind(('127.0.0.1', 0))
        listener.listen(1)
        self.addCleanup(listener.close)

        def nonsense() -> None:
            peer, _ = listener.accept()
            peer.recv(4096)
            peer.sendall(b'HTTP/9.9 banana\r\n\r\n')
            peer.close()

        threading.Thread(target=nonsense, daemon=True).start()
        self.assertEqual(post(f'http://127.0.0.1:{listener.getsockname()[1]}/', b'{}', {}), 0)


class OutletsTest(unittest.TestCase):
    def run_of(self) -> Run:
        return Run(id='41', kind='steps', workflow_id='wf', workflow_name=None, resume_url=None, given={}, plan=Plan([Stage('fetch', 1)]), accepted_at=1.0)

    def test_an_outlet_that_fails_never_silences_the_next(self) -> None:
        heard: list[dict] = []

        def full_disk(run_id: str, event: dict) -> None:
            raise OSError('no space left on device')

        outlets = Outlets(full_disk, lambda run_id, event: heard.append(event))
        with contextlib.redirect_stderr(io.StringIO()):
            outlets.tell(self.run_of())
        self.assertEqual([event['runId'] for event in heard], ['41'])

    def test_events_leave_in_the_order_they_were_numbered(self) -> None:
        numbers: list[int] = []
        outlets = Outlets(lambda run_id, event: numbers.append(event['progress']['seq']))
        run = self.run_of()
        tellers = [threading.Thread(target=lambda: [outlets.tell(run) for _ in range(200)]) for _ in range(4)]
        for teller in tellers:
            teller.start()
        for teller in tellers:
            teller.join()
        self.assertEqual(numbers, sorted(numbers))
        self.assertEqual(len(numbers), 800)


class ResumeQueryTest(unittest.TestCase):
    def test_a_query_is_passed_on_only_when_it_is_plain(self) -> None:
        self.assertEqual(resume_target('http://n8n:5678', 'https://x/webhook-waiting/1?signature=ab12-_.~%3D&x=1'), 'http://n8n:5678/webhook-waiting/1?signature=ab12-_.~%3D&x=1')
        for query in ('a b', 'a="x"', 'a=<b>', 'a=' + 'x' * 600):
            with self.assertRaises(ResumeError, msg=query):
                resume_target('http://n8n:5678', f'https://x/webhook-waiting/1?{query}')


class Quick:
    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('fetch', 1), Stage('render', 1)]

    def do(self, work: Work) -> dict[str, object]:
        with work.stage('fetch'):
            work.at(0.5)
        with work.stage('render'):
            time.sleep(0.05)
        return {'ok': True}


def ask(run_id: str, **about: object) -> dict[str, object]:
    return {'kind': 'steps', 'run': {'id': run_id, 'workflowId': 'wf-9', **about}, 'input': {'source': 'x' * 2000}}


class RunsTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.events: list[dict] = []
        self.ended: list[Run] = []
        self.turn = threading.Condition()

    def service(self, kinds: dict | None = None) -> Runs:
        log = EventLog(self.home)

        def tell(run: Run) -> None:
            event = run.event()
            log.write(run.id, event)
            self.events.append(event)

        def ended(run: Run) -> None:
            with self.turn:
                self.ended.append(run)
                self.turn.notify_all()

        return Runs(self.home, kinds or {'steps': Quick()}, tell, ended)

    def finish(self, count: int) -> None:
        with self.turn:
            self.assertTrue(self.turn.wait_for(lambda: len(self.ended) >= count, 10), 'the runs did not end')

    def test_a_run_says_its_end_in_one_piece(self) -> None:
        with mock.patch.object(runs_module, 'BEAT_SECONDS', 0.001):
            runs = self.service()
            runs.start()
            for n in range(5):
                runs.accept(ask(str(n)))
            self.finish(5)
        for event in self.events:
            self.assertEqual(event['status'] in ('succeeded', 'failed'), event['finishedAt'] is not None, event)

    def test_finished_runs_are_forgotten_past_a_number_and_what_was_asked_is_dropped_at_the_end(self) -> None:
        with mock.patch.object(runs_module, 'MAX_REMEMBERED', 2), contextlib.redirect_stdout(io.StringIO()):
            runs = self.service()
            runs.start()
            for n in range(4):
                runs.accept(ask(str(n)))
            self.finish(4)
            self.assertTrue(all(run.given == {} for run in self.ended))
            # forgotten in mind, its folder kept: the id may be taken again, a remembered one may not
            self.assertFalse(runs.accept(ask('3'))[1])
            self.assertTrue(runs.accept(ask('0'))[1])
            self.finish(5)  # that one too: it writes in the folder this test removes

    def test_a_name_that_cannot_be_written_is_left_out_and_an_id_that_cannot_is_refused(self) -> None:
        runs = self.service()
        runs.start()
        run, _ = runs.accept(ask('7', workflowName='broken \ud800 name'))
        self.assertIsNone(run.workflow_name)
        self.finish(1)
        with self.assertRaises(Refused) as refusal:
            runs.accept({'kind': 'steps', 'run': {'id': '8', 'workflowId': 'wf \ud800'}})
        self.assertEqual(refusal.exception.code, 'bad-request')

    def cut_short(self, run_id: str, lines: list[str], kind: str = 'steps') -> None:
        folder = self.home / 'runs' / run_id
        folder.mkdir(parents=True)
        about = {'id': run_id, 'kind': kind, 'workflowId': 'wf-9', 'workflowName': 'Content repost', 'resumeUrl': f'https://n8n/webhook-waiting/{run_id}', 'acceptedAt': 1_762_887_000.0}
        (folder / 'run.json').write_text(json.dumps(about), encoding='utf-8')
        (folder / 'events.jsonl').write_text(''.join(lines), encoding='utf-8')

    @staticmethod
    def line(seq: int, status: str = 'running') -> str:
        stages = [{'id': 'fetch', 'expected': 1, 'state': 'done', 'elapsed': 0.4}, {'id': 'render', 'expected': 1, 'state': 'running', 'elapsed': 0.2}]
        event = {'runId': '41', 'workflowId': 'wf-9', 'status': status, 'startedAt': '2026-11-11T19:10:00.000Z', 'finishedAt': None, 'error': None, 'progress': {'seq': seq, 'stages': stages}}
        return json.dumps({'at': '2026-11-11T19:10:05.000Z', 'event': event}) + '\n'

    def test_a_run_whose_last_line_a_crash_cut_short_is_still_ended(self) -> None:
        self.cut_short('41', [self.line(7), self.line(9), self.line(8), '{"at":"2026-11-11T19:10:09.000Z","event":{"runId":"41","sta'])
        runs = self.service()
        self.assertEqual(runs.recover(), 1)
        self.finish(1)
        run = self.ended[0]
        self.assertEqual((run.status, run.error), ('failed', 'render: interrupted'))
        last = self.events[-1]
        self.assertEqual(last['progress']['seq'], 10, 'newer than every report the log holds, whatever order they were written in')
        self.assertEqual(last['startedAt'], '2026-11-11T19:10:00.000Z', 'its start is the one it reported, not when it was accepted')

    def test_a_run_that_never_wrote_an_event_is_still_ended(self) -> None:
        self.cut_short('42', [])
        runs = self.service()
        self.assertEqual(runs.recover(), 1)
        self.finish(1)
        run = self.ended[0]
        self.assertEqual((run.id, run.status, run.error), ('42', 'failed', 'run: interrupted'))
        self.assertEqual([stage['state'] for stage in self.events[-1]['progress']['stages']], ['pending', 'pending'])

    def test_a_folder_of_a_kind_nobody_knows_and_no_event_is_left_alone(self) -> None:
        self.cut_short('43', [], kind='gone')
        self.assertEqual(self.service().recover(), 0)


class PlanBoundsTest(unittest.TestCase):
    """The control plane refuses the whole event for one number out of range, so the plan refuses it first."""

    def test_a_plan_keeps_to_the_bounds_the_control_plane_checks(self) -> None:
        for stages in ([Stage('render', 86_401)], [Stage('render', 1, n=0, of=3)], [Stage('render', 1, n=4, of=3)], [Stage('render', 1, n=1, of=100)], [Stage('render', 1, n=1)]):
            with self.assertRaises(PlanError):
                Plan(stages)
        Plan([Stage('render', 86_400, n=99, of=99)])

    def test_a_stage_that_has_run_for_days_says_no_more_than_the_control_plane_takes(self) -> None:
        now = [0.0]
        plan = Plan([Stage('render', 10)], lambda: now[0])
        plan.start('render')
        now[0] = 500_000.0
        self.assertEqual(plan.report()['stages'][0]['elapsed'], 172_800)


class DoorTest(unittest.TestCase):
    def serve(self) -> Server:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        runs = Runs(Path(folder.name), {'steps': Quick()}, lambda run: None, lambda run: None)
        server = Server(('127.0.0.1', 0), KEY, runs)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server

    def raw(self, server: Server, data: bytes) -> bytes:
        with socket.create_connection(server.server_address, timeout=5) as peer:
            peer.sendall(data)
            peer.shutdown(socket.SHUT_WR)
            return b''.join(iter(lambda: peer.recv(4096), b''))

    def test_a_request_that_cannot_be_read_is_answered_and_logged_without_its_raw_bytes(self) -> None:
        server = self.serve()
        log = io.StringIO()
        with contextlib.redirect_stdout(log), contextlib.redirect_stderr(io.StringIO()):
            bad_version = self.raw(server, b'GET / HTTP/x\r\n\r\n')
            escapes = self.raw(server, b'GET /\x1b]0;x\x07\x1b[2J HTTP/1.0\r\n\r\n')
            time.sleep(0.2)
        # a version nobody can read is answered the old way, with no status line: what matters is that it is answered
        self.assertIn(b'Error code: 400', bad_version)
        self.assertTrue(escapes.startswith(b'HTTP/1.0 401'), escapes[:40])
        self.assertTrue(self.raw(server, b'GET /healthz HTTP/1.0\r\n\r\n').startswith(b'HTTP/1.0 200'), 'and the service still answers')
        self.assertNotIn('\x1b', log.getvalue())
        self.assertNotIn('\x07', log.getvalue())

    @staticmethod
    def status_of(answer: bytes) -> int | None:
        """An answer's status: from its status line, or from http.server's page when it came the HTTP/0.9 way, with none."""
        found = re.match(rb'HTTP/1\.0 (\d{3}) ', answer) or re.search(rb'<p>Error code: (\d{3})</p>', answer)
        return int(found.group(1)) if found else None

    def test_every_status_a_request_without_the_key_can_be_refused_with_is_named_where_the_door_is_described(self) -> None:
        # Each sends only what the server reads before it answers: bytes left unread at the close make
        # Windows reset the connection before the answer is read.
        keyless = (
            (b'GET /v1/runs/41 HTTP/1.0\r\n\r\n', 401),
            (b'POST /healthz HTTP/1.0\r\ncontent-length: 0\r\n\r\n', 401),
            (b'PUT /v1/runs HTTP/1.0\r\n\r\n', 501),
            (b'GET / HTTP/x\r\n', 400),
            (b'GET / a HTTP/1.0\r\n', 400),
            (b'GET / HTTP/2.0\r\n', 505),
            (b'GET /' + b'a' * 65532, 414),  # a request line one byte longer than http.server reads
            (b'GET / HTTP/1.0\r\nx-a: ' + b'a' * 65532, 431),  # a header line the same
            (b'GET / HTTP/1.0\r\n' + b''.join(b'x-%d: 1\r\n' % n for n in range(100)) + b'\r\n', 431),  # the blank line is the 101st
        )
        server = self.serve()
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            answered = [(request[:20], self.status_of(self.raw(server, request))) for request, _ in keyless]
        self.assertEqual(answered, [(request[:20], status) for request, status in keyless])

        readme = (Path(api_module.__file__).parents[1] / 'README.md').read_text(encoding='utf-8')
        _, heading, rest = readme.partition('\n## The contract\n')
        self.assertTrue(heading, 'README.md describes the door under "The contract"')
        for where, words in (('README.md, under "The contract",', rest.split('\n## ', 1)[0]), ('api.py', api_module.__doc__ or '')):
            for status in sorted({status for _, status in keyless}):
                self.assertTrue(re.search(rf'\b{status}\b', words), f'{where} never says that a request without the key can be answered {status}')

    def test_connections_past_the_limit_are_closed_and_a_freed_place_serves_again(self) -> None:
        with mock.patch.object(api_module, 'MAX_CONNECTIONS', 2):
            server = self.serve()
        idle = [socket.create_connection(server.server_address, timeout=5) for _ in range(2)]
        time.sleep(0.2)
        with socket.create_connection(server.server_address, timeout=5) as third:
            self.assertTrue(closed_unanswered(third, b'GET /healthz HTTP/1.0\r\n\r\n'), 'the third connection is closed unanswered')
        for peer in idle:
            peer.close()
        time.sleep(0.3)
        self.assertTrue(self.raw(server, b'GET /healthz HTTP/1.0\r\n\r\n').startswith(b'HTTP/1.0 200'))


if __name__ == '__main__':
    unittest.main()
