"""A run whose file Google hands over (`handover.py`): asked for with the run's pass, fetched as the run waits, told of as
an upload is, and given up with a word. The service's own door, runs and intake, over a real socket; the control plane and
the archive are stood in for, and nothing here reaches the network."""

import contextlib
import io
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable
from urllib.parse import parse_qs

from tests import test_clips_owner as owner
from tests.test_steps import waiting
from uwu_media import handover
from uwu_media.far_archive import DEFLATED, STORED, FarVideo
from uwu_media.handover import Export, Handovers, ask_for, export_of
from uwu_media.runs import Failed, Refused

ADDRESS = 'https://storage.googleapis.com/export/videos.zip?X-Goog-Signature=made-up-for-this-test'
ASK = {'url': 'https://dashboard.example/api/engine-model', 'pass': 'v2.key.sealed-for-this-test'}
SAID = {'address': ADDRESS, 'offset': 4096, 'packed': 900, 'size': 12, 'method': 'deflated', 'crc': 7}
VIDEO = FarVideo(ADDRESS, 4096, 900, 12, DEFLATED, 7)


class AskTest(unittest.TestCase):
    """What the control plane is asked, and what is made of its answer."""

    def setUp(self) -> None:
        self.asked: list[tuple[str, dict]] = []
        self.answers: list[tuple[int, bytes]] = []
        self.waits: list[float] = []

    def post(self, url: str, body: bytes) -> tuple[int, bytes]:
        self.asked.append((url, parse_qs(body.decode('ascii'))))
        return self.answers.pop(0)

    def ask(self, *answers: tuple[int, bytes]) -> FarVideo:
        self.answers = list(answers)
        return ask_for(Export(ASK['url'], ASK['pass']), post=self.post, sleep=self.waits.append)

    def test_the_gateway_is_asked_with_the_pass_and_says_where_the_one_video_lies(self) -> None:
        self.assertEqual(self.ask((200, json.dumps(SAID).encode())), VIDEO)
        self.assertEqual(self.asked, [(ASK['url'], {'pass': [ASK['pass']], 'shape': ['file']})])
        self.assertEqual(self.ask((200, json.dumps({**SAID, 'method': 'stored'}).encode())).method, STORED)

    def test_a_gateway_that_cannot_answer_just_now_is_asked_again(self) -> None:
        self.assertEqual(self.ask((0, b''), (503, b''), (429, b''), (408, b''), (200, json.dumps(SAID).encode())), VIDEO)
        self.assertEqual(self.waits, [2, 4, 8, 16])

    def test_a_gateway_that_never_answers_is_asked_five_times_and_no_more(self) -> None:
        with self.assertRaises(Failed) as caught:
            self.ask(*[(0, b'')] * 5)
        self.assertEqual((caught.exception.code, len(self.asked)), ('no-address', 5))

    def test_a_refusal_is_final(self) -> None:
        for status in (400, 401, 403, 410):
            with self.subTest(status=status), self.assertRaises(Failed) as caught:
                self.asked.clear()
                self.ask((status, b''))
            self.assertEqual((caught.exception.code, len(self.asked)), ('no-address', 1))

    def test_an_answer_that_is_not_one_is_no_address(self) -> None:
        for said in (b'', b'[]', b'null', b'"x"', json.dumps({**SAID, 'method': 'lzma'}).encode(),
                     json.dumps({**SAID, 'method': []}).encode(), json.dumps({k: v for k, v in SAID.items() if k != 'crc'}).encode()):
            with self.subTest(said=said), self.assertRaises(Failed) as caught:
                self.ask((200, said))
            self.assertEqual(caught.exception.code, 'no-address')

    def test_the_pass_travels_over_https_only(self) -> None:
        self.assertIsNone(export_of({'source': 'owner-file'}))
        self.assertEqual(export_of({'export': ASK}), Export(ASK['url'], ASK['pass']))
        for wrong in ({**ASK, 'url': 'http://dashboard.example/x'}, {**ASK, 'url': 'https:///x'}, {**ASK, 'url': 'https://a@b.example/x'},
                      {**ASK, 'url': 'https://b.example:port/x'}, {**ASK, 'url': 'https://b.example/x y'}, {**ASK, 'url': None},
                      {**ASK, 'url': 'https://b.example/' + 'x' * 2000}, {**ASK, 'url': 'https://b.example/\u00e9'},
                      {**ASK, 'pass': ''}, {**ASK, 'pass': 'x' * 2001}, {'url': ASK['url']}, 'yes', [], True):
            with self.subTest(wrong=wrong), self.assertRaises(Refused) as caught:
                export_of({'export': wrong})
            self.assertEqual(caught.exception.code, 'bad-request')

    def test_neither_the_pass_nor_the_address_shows_in_what_holds_them(self) -> None:
        self.assertNotIn(ASK['pass'], repr(Export(ASK['url'], ASK['pass'])))
        self.assertNotIn(ADDRESS, repr(VIDEO))


class PostTest(unittest.TestCase):
    """The ask itself, over a socket: what a control plane says, and one that says nothing usable."""

    def setUp(self) -> None:
        self.answer: tuple[int, dict[str, str], bytes] = (200, {}, b'{}')
        self.asked: list[bytes] = []
        case = self

        class Gateway(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 - the name http.server calls
                case.asked.append(self.rfile.read(int(self.headers['content-length'])))
                status, headers, body = case.answer
                self.send_response(status)
                for name, value in {**headers, 'content-length': str(len(body))}.items():
                    self.send_header(name, value)
                self.end_headers()
                with contextlib.suppress(OSError):  # the asker reads no further than it needs
                    self.wfile.write(body)

            def log_message(self, *_: object) -> None:
                pass

        self.gateway = ThreadingHTTPServer(('127.0.0.1', 0), Gateway)
        self.addCleanup(self.gateway.server_close)
        self.addCleanup(self.gateway.shutdown)
        threading.Thread(target=self.gateway.serve_forever, daemon=True).start()
        self.url = f'http://127.0.0.1:{self.gateway.server_port}/api/engine-model'

    def test_the_answer_comes_back_as_it_was_said_and_no_longer_than_an_answer_is(self) -> None:
        self.assertEqual(handover.post_form(self.url, b'shape=file'), (200, b'{}'))
        self.assertEqual(self.asked, [b'shape=file'])
        self.answer = (200, {}, b'x' * (handover.ANSWER_MAX_BYTES + 1))
        self.assertEqual(len(handover.post_form(self.url, b'')[1]), handover.ANSWER_MAX_BYTES)

    def test_a_refusal_is_its_number_and_a_way_elsewhere_is_not_followed(self) -> None:
        self.answer = (403, {}, b'{"refused":"door"}')
        self.assertEqual(handover.post_form(self.url, b''), (403, b''))
        self.answer = (302, {'location': self.url}, b'')
        self.asked.clear()
        self.assertEqual((handover.post_form(self.url, b''), len(self.asked)), ((302, b''), 1), 'the pass goes to one address')

    def test_a_control_plane_that_is_not_there_is_no_answer(self) -> None:
        self.gateway.shutdown()
        self.gateway.server_close()
        self.assertEqual(handover.post_form(self.url, b''), (0, b''))


class HandoverTest(owner.OwnerFileService):
    """Run 41, its file fetched by a stand-in the test moves by hand."""

    def setUp(self) -> None:
        super().setUp()
        self.now = 0.0
        self.go, self.at_work = threading.Event(), threading.Event()
        self.addCleanup(self.go.set)
        self.ends_with: Exception | None = None
        self.seen: list[Export] = []
        self.fetching: list[threading.Thread] = []
        self.steps_of_fetch: list[tuple[float, int]] = []
        self.stopped_with: str | None = None
        self.once_whole: Callable[[], object] = lambda: None
        self.server.handovers = Handovers(self.intake, ask=self.asked_for, fetch=self.fetch_it, later=self.later, clock=lambda: self.now)

    def later(self, work: object) -> None:
        self.fetching.append(threading.Thread(target=work, daemon=True))
        self.fetching[-1].start()

    def asked_for(self, export: Export) -> FarVideo:
        self.seen.append(export)
        return VIDEO

    def fetch_it(self, video: FarVideo, target: Path, *, moved: object) -> None:
        """Google's bytes: the steps a test named, then a wait for its word, then the file or its failure."""
        self.assertEqual(video, VIDEO)
        for seconds, written in self.steps_of_fetch:
            self.now += seconds
            moved(written)
        self.at_work.set()
        self.assertTrue(self.go.wait(10))
        try:
            moved(12)
        except Failed as stopped:
            self.stopped_with = stopped.code
            raise
        if self.ends_with is not None:
            raise self.ends_with
        target.write_bytes(owner.FILE_BYTES)
        self.once_whole()

    def open_from_google(self) -> None:
        self.open_run(export=ASK)
        self.assertTrue(self.at_work.wait(5))

    def fetched(self) -> None:
        self.go.set()
        for thread in self.fetching:
            thread.join(10)

    def test_the_file_is_fetched_and_the_run_goes_on_as_if_it_had_been_sent(self) -> None:
        self.steps_of_fetch = [(5, 3), (5, 12)]
        self.open_from_google()
        self.until_running()
        self.wait_for_file()
        self.assertEqual(self.call('GET', '/v1/intake/41'), (200, {'received': 11, 'total': 12, 'complete': False}),
                         'all of it in is not yet a file that was checked')
        self.assertEqual(self.file_wakes, [])
        self.fetched()
        self.assertEqual(self.file_wakes, [(waiting('41', 1), {'runId': '41', 'step': 'file', 'outcome': 'done', 'ended': False,
                                                               'findings': {'bytes': 12}})])
        self.assertEqual(self.call('GET', '/v1/intake/41')[1]['complete'], True)
        self.ask('receive', 2)
        self.assertEqual(self.woken_with(1)['findings'], {'match': 'original', 'seconds': 1500.0, 'height': 1080})
        self.assertEqual(self.checked, [self.file], 'the file is held to what YouTube said of it, as an upload is')
        self.assertEqual(self.seen, [Export(ASK['url'], ASK['pass'])])
        self.call('POST', '/v1/runs/41/abandon', {})
        self.closed()

    def test_what_has_come_in_is_written_down_now_and_then_and_not_at_every_read(self) -> None:
        self.steps_of_fetch = [(5, 3), (1, 7)]
        self.open_from_google()
        self.assertEqual(self.call('GET', '/v1/intake/41')[1]['received'], 3)

    def test_a_workflow_that_waits_after_the_file_is_in_is_woken_at_once(self) -> None:
        self.open_from_google()
        self.fetched()
        self.wait_for_file()
        self.assertEqual([body['outcome'] for _, body in self.file_wakes], ['done'])

    def test_a_fetch_that_fails_tells_the_workflow_and_ends_the_run_with_its_word(self) -> None:
        self.ends_with = Failed('wrong-crc')
        self.open_from_google()
        self.until_running()
        self.wait_for_file()
        self.fetched()
        self.assertEqual(self.file_wakes, [(waiting('41', 1), {'runId': '41', 'step': 'file', 'outcome': 'failed', 'ended': False,
                                                               'error': 'wrong-crc', 'findings': {}})])
        self.call('POST', '/v1/runs/41/abandon', {})  # what the workflow's own failure does next
        run = self.closed()
        self.assertEqual((run.status, run.error, self.ends()), ('failed', 'receive: wrong-crc', []))
        self.assertFalse((self.home / 'intake' / '41').exists())

    def test_a_run_nobody_lets_go_still_ends_with_the_word_at_its_next_look(self) -> None:
        self.ends_with = Failed('line-broke')
        with self.limits(gate=0.3):
            self.open_from_google()
            self.until_running()
            self.wait_for_file()
            self.fetched()
            run = self.closed()
        self.assertEqual((run.error, run.abandoned), ('receive: line-broke', False))

    def test_a_workflow_that_waits_after_the_fetch_failed_is_refused(self) -> None:
        self.ends_with = Failed('no-room')
        self.queue_behind_google()
        self.fetched()
        self.assertEqual(self.call('POST', '/v1/intake/41/wait', {'resumeUrl': waiting('41', 1)}), (409, {'error': 'ended'}))
        self.call('POST', '/v1/runs/41/abandon', {})
        self.let_42_end()
        self.assertEqual(self.closed().error, 'receive: no-room')

    def queue_behind_google(self) -> None:
        """Run 42 held at work, and run 41 in line behind it with its file on its way."""
        self.three.hold.clear()
        opened = {'kind': 'three', 'run': {'id': '42', 'workflowId': 'w', 'resumeUrl': waiting('42')}, 'input': {}}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 202)
        self.assertTrue(self.three.in_render.wait(5))
        self.open_from_google()

    def test_a_fetch_past_its_time_is_given_up(self) -> None:
        self.queue_behind_google()
        self.wait_for_file()
        self.now += handover.FETCH_SECONDS + 1
        self.fetched()
        self.assertEqual(self.file_wakes[0][1]['error'], 'fetch-slow')
        self.assertLess(handover.FETCH_SECONDS, 7200, 'the reason comes before the workflow\'s own wait of two hours runs out')

    def test_a_run_that_is_over_stops_its_fetch_and_leaves_nothing(self) -> None:
        self.open_from_google()
        self.until_running()
        self.wait_for_file()
        self.call('POST', '/v1/runs/41/abandon', {})
        self.closed()
        self.fetched()
        self.assertEqual(self.stopped_with, 'ended')
        self.assertEqual(self.file_wakes, [])
        self.assertFalse((self.home / 'intake' / '41').exists())

    def test_a_run_let_go_as_its_last_byte_lands_keeps_no_file(self) -> None:
        def let_go() -> None:
            self.call('POST', '/v1/runs/41/abandon', {})
            self.closed()

        self.once_whole = let_go
        self.open_from_google()
        self.until_running()
        self.wait_for_file()
        self.fetched()
        self.assertEqual(self.file_wakes, [])
        self.assertFalse((self.home / 'intake' / '41').exists(), 'nobody is left to let gigabytes go')

    def test_the_same_start_twice_fetches_once(self) -> None:
        self.open_from_google()
        opened = {'kind': 'clips', 'run': {'id': '41', 'workflowId': 'w', 'resumeUrl': waiting('41')}, 'input': {**owner.GIVEN, 'export': ASK}, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened)[0], 200)
        self.assertEqual(len(self.fetching), 1)

    def test_nobody_sends_a_file_google_hands_over(self) -> None:
        self.open_from_google()
        self.assertEqual(self.refused(0), (409, {'error': 'conflict'}))

    def test_a_start_that_names_no_place_to_ask_is_refused_and_not_taken(self) -> None:
        opened = {'kind': 'clips', 'run': {'id': '41', 'workflowId': 'w', 'resumeUrl': waiting('41')}, 'input': {**owner.GIVEN, 'export': {}}, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened), (400, {'error': 'bad-request'}))
        self.assertEqual(self.call('GET', '/v1/runs/41')[0], 404)

    def test_a_service_that_can_fetch_nothing_refuses_the_start(self) -> None:
        self.server.handovers = None
        opened = {'kind': 'clips', 'run': {'id': '41', 'workflowId': 'w', 'resumeUrl': waiting('41')}, 'input': {**owner.GIVEN, 'export': ASK}, 'stepped': True}
        self.assertEqual(self.call('POST', '/v1/runs', opened), (400, {'error': 'bad-request'}))

    def test_a_fault_of_our_own_ends_with_a_word_and_never_prints_the_address(self) -> None:
        self.ends_with = ValueError(f'no idea what {ADDRESS} is')
        said = io.StringIO()
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            self.queue_behind_google()
            self.wait_for_file()
            self.fetched()
        self.assertEqual(self.file_wakes[0][1]['error'], 'unexpected')
        self.assertIn('ValueError', said.getvalue())
        self.assertNotIn('X-Goog-Signature', said.getvalue())

    def test_a_restart_removes_what_a_cut_fetch_left_with_its_run(self) -> None:
        self.queue_behind_google()
        (self.home / 'intake' / '41' / 'file.0.far').write_bytes(b'part of the video')
        self.assertEqual(self.intake.recover(ended=lambda run_id: run_id == '41'), 0)
        self.assertFalse((self.home / 'intake' / '41').exists())


if __name__ == '__main__':
    unittest.main()
