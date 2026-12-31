"""The ask the service makes of the model's gateway for its workflow: what it lends never passes through the engine,
which keeps every byte its nodes hand out for as long as it keeps a failed run."""

import contextlib
import email.parser
import email.policy
import io
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.run_lifetime import ClosingRuns, release
from uwu_media import asking
from uwu_media.api import Server
from uwu_media.sending import Answer, send_form
from uwu_media.engine import KEY_HEADER
from uwu_media.progress import Stage
from uwu_media.runs import HANDED_MAX_BYTES, Work

KEY = 'the-shared-key-between-engine-and-service-0001'
GATEWAY = 'https://dashboard.example.com/api/engine-model'
ADDRESS = 'http://n8n:5678/webhook-waiting/1'
SOUND = b'ID3\x04 a chunk of its owner\'s sound\r\n--\x00\xff'
LINES = '{"n":1,"seconds":30,"lines":[{"i":1,"from":0,"to":2,"text":"ما قيل"}]}'
FRAME = b'\xff\xd8\xff a frame with its presenter\'s face'
SCENE = b'\x89PNG\r\n\x1a\n a painted scene'
WORDS = {'n': 3, 'words': [{'w': 'spoken', 's': 0.1, 'e': 0.4}, {'w': 'aloud', 's': 0.5, 'e': 0.9}]}


TWO_LONG_VIDEOS = 2 * 36
"""The chunks of two videos of six hours, each ten minutes: what may be asked of the model at the same moment."""
NOT_CONNECTED = (0, b'', 'refused', 'ConnectionRefusedError', False)
CUT = (0, b'', 'cut', 'IncompleteRead')
AWAY = (503, b'{"error":"away"}')


class Lender:
    """A run at work, lending a clip's sound, lines and frame and a chunk, until it is told to end."""

    def __init__(self) -> None:
        self.lent, self.end, self.heard = threading.Event(), threading.Event(), None
        self.work: Work | None = None

    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('hear', 1)]

    def do(self, work: Work) -> dict[str, object]:
        self.work = work
        with work.stage('hear'):
            (work.lent() / 'clip-1-sound.ogg').write_bytes(b'OggS' + SOUND)
            (work.lent() / 'clip-1-words.json').write_text(LINES, encoding='utf-8')
            (work.lent() / 'hear-3.mp3').write_bytes(SOUND)
            (work.lent() / 'clip-1-frame.jpg').write_bytes(FRAME)
            self.lent.set()
            self.end.wait(20)
        return {}


def parts(body: bytes, content_type: str) -> dict[str, tuple[str | None, str, bytes]]:
    """A multipart form as a reader of the standard takes it apart: name to (file name, type, bytes)."""
    message = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(
        b'content-type: ' + content_type.encode() + b'\r\n\r\n' + body)
    return {part.get_param('name', header='content-disposition'):
            (part.get_filename(), part.get_content_type(), part.get_payload(decode=True)) for part in message.iter_parts()}


class AskingTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.kind = Lender()
        self.over = threading.Event()
        runs = ClosingRuns(self.home, {'clips': self.kind}, lambda run: None, lambda run: self.over.set())
        runs.start()
        self.sent: list[tuple[str, bytes, str]] = []
        self.answer: tuple = (200, b'{"n":1,"hook":"a line"}')
        self.then: list[tuple] = []  # what the gateway answers before `answer`, one each try
        self.allowed: list[float] = []
        self.hold = threading.Event()
        self.hold.set()
        self.arrived = threading.Semaphore(0)

        def send(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
            self.sent.append((url, body, content_type))
            self.allowed.append(seconds)
            self.arrived.release()
            self.hold.wait(20)
            return Answer(*(self.then.pop(0) if self.then else self.answer))

        self.server = Server(('127.0.0.1', 0), KEY, runs, send=send)
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(release, runs, '1')
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.addCleanup(self.kind.end.set)
        self.addCleanup(self.hold.set)
        status, _ = self.call('/v1/runs', {'run': {'id': '1', 'workflowId': 'w', 'resumeUrl': ADDRESS}, 'kind': 'clips',
                                           'input': {}, 'stepped': True})
        self.assertEqual(status, 202)
        self.assertEqual(self.call('/v1/runs/1/steps/hear', {'resumeUrl': ADDRESS})[0], 202)
        self.assertTrue(self.kind.lent.wait(10))

    def call(self, path: str, body: object = None, key: str | None = KEY) -> tuple[int, dict]:
        request = urllib.request.Request(f'http://127.0.0.1:{self.server.server_address[1]}{path}',
                                         data=None if body is None else json.dumps(body).encode(),
                                         headers={} if key is None else {KEY_HEADER: key})
        try:
            with urllib.request.urlopen(request, timeout=15) as answer:
                return answer.status, json.loads(answer.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def hook(self, **changed: object) -> tuple[int, dict]:
        asked = {'url': GATEWAY, 'file': 'clip-1-sound.ogg', 'lines': 'clip-1-words.json',
                 'fields': {'pass': 'v2.sealed', 'shape': 'hook', 'craft': 'one\ntwo'}, **changed}
        return self.call('/v1/runs/1/ask', asked)

    def heard(self, keep: str = 'heard-3') -> tuple[int, dict]:
        return self.call('/v1/runs/1/ask', {'url': GATEWAY, 'file': 'hear-3.mp3', 'keep': keep,
                                            'fields': {'pass': 'v2.sealed', 'shape': 'words', 'n': '3'}})

    def test_the_gateway_is_sent_the_fields_the_lines_and_the_sound_and_its_answer_comes_back(self) -> None:
        self.assertEqual(self.hook(), (200, {'n': 1, 'hook': 'a line'}))
        (url, body, content_type), = self.sent
        self.assertEqual(url, GATEWAY)
        self.assertEqual(parts(body, content_type), {
            'pass': (None, 'text/plain', b'v2.sealed'), 'shape': (None, 'text/plain', b'hook'),
            'craft': (None, 'text/plain', b'one\ntwo'), 'lines': (None, 'text/plain', LINES.encode()),
            'sound': ('clip-1-sound.ogg', 'audio/ogg', b'OggS' + SOUND)})

    def test_the_words_of_a_chunk_stay_with_the_run_and_only_their_count_goes_back(self) -> None:
        self.answer = (200, json.dumps(WORDS).encode())
        self.assertEqual(self.heard(), (200, {'kept': 'heard-3', 'words': 2}))
        self.assertEqual(json.loads(self.kind.work.handed_file('heard-3').read_text()), WORDS)

    def test_a_refusal_is_told_with_its_status_and_nothing_is_kept(self) -> None:
        self.answer = (502, b'{"refused":"model"}')
        self.assertEqual(self.heard(), (502, {'refused': 'model'}))
        self.assertIsNone(self.kind.work.handed_file('heard-3'))

    def test_no_answer_and_an_answer_that_is_no_object_are_a_502(self) -> None:
        self.answer = (0, b'', 'tls', 'SSLError')
        self.assertEqual(self.hook(), (502, {'error': 'unreachable', 'cause': 'tls'}))
        self.answer = (200, b'<html>')
        self.assertEqual(self.heard(), (502, {'error': 'bad-answer'}))
        self.answer = (503, b'<html>')
        self.assertEqual(self.hook(), (503, {'error': 'bad-answer'}))

    def test_why_nothing_answered_is_logged_with_the_kind_of_ask_and_never_the_address(self) -> None:
        self.answer = (0, b'', 'refused', 'ConnectionRefusedError')
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            self.hook()
        self.assertIn('run 1: the ask for hook got no answer: refused (ConnectionRefusedError)\n', said.getvalue())
        self.assertNotIn('dashboard.example.com', said.getvalue())

    def test_an_answer_that_was_to_be_kept_and_was_not_goes_back_without_its_body(self) -> None:
        for status in (201, 202, 206, 302):
            self.answer = (status, json.dumps(WORDS).encode())
            self.assertEqual(self.heard(), (502, {'error': 'bad-answer'}), status)
        self.assertIsNone(self.kind.work.handed_file('heard-3'))

    def clock(self) -> list[float]:
        """The asking's own time, which passes as it is waited out: every wait, as it was asked for."""
        now, waits = [0.0], []

        def sleep(seconds: float) -> None:
            waits.append(seconds)
            now[0] += seconds

        for name, stand in (('time', SimpleNamespace(monotonic=lambda: now[0], sleep=sleep)),
                            ('random', SimpleNamespace(random=lambda: 0.0))):
            patched = mock.patch(f'uwu_media.asking.{name}', stand)
            patched.start()
            self.addCleanup(patched.stop)
        return waits

    def tries_of(self, then: list[tuple], answer: tuple | None = None) -> tuple[int, int]:
        """The status a chunk comes back with, and how often it was sent, when the gateway answers `then` in turn."""
        del self.sent[:]
        self.then, self.answer = list(then), answer or (200, json.dumps(WORDS).encode())
        status = self.heard()[0]
        return status, len(self.sent)

    def test_a_chunk_that_was_never_taken_is_asked_for_after_five_fifteen_and_thirty_seconds(self) -> None:
        waits = self.clock()
        for absent in (NOT_CONNECTED, AWAY, (503, b'<html>')):
            del waits[:]
            self.assertEqual(self.tries_of([absent] * 3), (200, 4), absent)
            self.assertEqual(waits, [5, 15, 30], absent)
        self.assertEqual(self.tries_of([NOT_CONNECTED] * 4)[1], 4)
        self.assertEqual(self.allowed[-1], 290 - 50)  # what is left of the one time

    def test_the_time_a_refusal_names_is_waited_and_none_past_the_one_time_is_asked_after(self) -> None:
        waits = self.clock()
        self.assertEqual(self.tries_of([(*AWAY, '', '', True, 60)] * 3), (200, 4))
        self.assertEqual(waits, [60, 60, 60])
        self.assertEqual(self.tries_of([(*AWAY, '', '', True, 400)]), (503, 1))

    def test_a_chunk_that_may_have_been_heard_is_asked_for_once_more_and_no_third_time(self) -> None:
        self.clock()
        for lost in (CUT, (502, b'<html>'), (504, b''), (500, b''), (502, b'{"error":"away"}')):
            self.assertEqual(self.tries_of([], answer=lost)[1], 2, lost)
        # the absence that follows a lost answer costs nothing, and is waited out all the same
        self.assertEqual(self.tries_of([CUT, AWAY, AWAY]), (200, 4))
        self.assertEqual(self.tries_of([CUT, AWAY, CUT])[1], 3)

    def test_a_knock_turned_away_waits_out_its_minute_and_a_spent_allowance_is_not_asked_again(self) -> None:
        waits = self.clock()
        self.assertEqual(self.tries_of([(429, b'{"refused":"knocks"}')]), (200, 2))
        self.assertEqual(waits, [60])
        for final in ((429, b'{"refused":"allowance"}'), (502, b'{"refused":"model"}'), (503, b'{"refused":"listener"}'),
                      (401, b'{"refused":"pass"}'), (0, b'', 'timeout', 'x'), (0, b'', 'too-long', '')):
            self.assertEqual(self.tries_of([], answer=final)[1], 1, final)

    def test_an_answer_lost_late_is_not_asked_for_again_and_only_a_chunk_ever_is(self) -> None:
        self.clock()
        del self.sent[:]
        self.answer = NOT_CONNECTED
        self.hook()
        self.assertEqual(len(self.sent), 1, 'only a chunk is worth a run to ask again for')
        with mock.patch('uwu_media.asking.HEARD_AGAIN_WITHIN', 0):
            self.assertEqual(self.tries_of([], answer=CUT)[1], 1, 'too late in the time for another hearing')

    def test_two_long_videos_all_lost_once_are_all_heard_within_the_knocks_the_gateway_takes(self) -> None:
        """72 chunks, each cut once and asked again: 144 knocks against the gateway's 120 a minute."""
        now = [0.0]
        knocks: dict[int, int] = {}
        heard: dict[str, int] = {}

        def gateway(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
            minute = int(now[0] // 60)
            knocks[minute] = knocks.get(minute, 0) + 1
            if knocks[minute] > 120:
                return Answer(429, b'{"refused":"knocks"}')
            heard[url] = heard.get(url, 0) + 1
            return Answer(*(CUT if heard[url] == 1 else (200, b'{"words":[]}')))

        self.clock()
        statuses = []
        for n in range(TWO_LONG_VIDEOS):
            now[0] = 0.0  # all of them are asked at the same moment
            sleep = lambda seconds: now.__setitem__(0, now[0] + seconds)
            with mock.patch('uwu_media.asking.time', SimpleNamespace(monotonic=lambda: now[0], sleep=sleep)):
                statuses.append(asking.send_ask(gateway, f'{GATEWAY}/{n}', (b'x', 'y'), 'run', True).status)
        self.assertEqual(statuses, [200] * TWO_LONG_VIDEOS)
        self.assertEqual(set(heard.values()), {2})

    def test_nothing_is_sent_to_an_address_in_the_clear_nor_of_a_file_that_is_not_a_lent_sound(self) -> None:
        for changed in ({'url': 'http://dashboard.example.com/api'}, {'url': 'https://user@dashboard.example.com/'},
                        {'file': 'clip-1-words.json'}, {'file': '../run.json'}, {'lines': 'clip-1-sound.ogg'},
                        {'fields': {'pa"ss': 'x'}}, {'fields': {'n': 3}}, {'keep': 'clip-1-thumb'}, {'keep': '../heard-1'},
                        {'url': 'https://dashboard.example.com/' + 'a' * 2000}, {'url': 'https://dashboard.example.com/a b'},
                        {'url': 'https://dashboard.example.com/\n'}, {'url': 'https://d\u00e4shboard.example.com/'},
                        {'url': 'https://dashboard.example.com:0/'}, {'fields': {name: 'x' for name in 'abcdefg'}},
                        {'fields': {'a' * 17: 'x'}}, {'fields': {'craft': 'x' * (16 * 1024 + 1)}}):
            self.assertEqual(self.hook(**changed), (400, {'error': 'bad-request'}), str(changed)[:80])
        self.assertEqual(self.hook(file='clip-2-sound.ogg'), (404, {'error': 'not-found'}))
        self.assertEqual(self.call('/v1/runs/9/ask', {'url': GATEWAY, 'file': 'hear-3.mp3', 'fields': {}})[0], 404)
        self.assertEqual(self.call('/v1/runs/1/ask', {}, key=None)[0], 401)
        self.assertEqual(self.sent, [])

    def paint(self, **changed: object) -> tuple[int, dict]:
        asked = {'url': GATEWAY, 'file': 'clip-1-frame.jpg', 'keep': 'clip-1-scene',
                 'fields': {'pass': 'v2.sealed', 'shape': 'scene', 'n': '1', 'seal': 's', 'craft': 'paint'}, **changed}
        return self.call('/v1/runs/1/ask', asked)

    def test_a_frame_is_sent_as_one_and_the_painted_scene_stays_with_the_run_told_by_its_size(self) -> None:
        self.answer = (200, SCENE)
        self.assertEqual(self.paint(), (200, {'kept': 'clip-1-scene', 'bytes': len(SCENE)}))
        (_, body, content_type), = self.sent
        self.assertEqual(parts(body, content_type)['frame'], ('clip-1-frame.jpg', 'image/jpeg', FRAME))
        self.assertNotIn('sound', parts(body, content_type))
        self.assertEqual(self.kind.work.handed_file('clip-1-scene').read_bytes(), SCENE)

    def test_a_scene_the_gateway_held_is_told_and_an_answer_that_is_no_picture_is_not_kept(self) -> None:
        self.answer = (422, b'{"n":1,"ok":false,"held":"likeness"}')
        self.assertEqual(self.paint(), (422, {'n': 1, 'ok': False, 'held': 'likeness'}))
        for data in (b'{"n":1}', b'GIF89a another kind'):
            self.answer = (200, data)
            self.assertEqual(self.paint(), (502, {'error': 'bad-answer'}), data[:12])
        self.assertIsNone(self.kind.work.handed_file('clip-1-scene'))

    def test_a_picture_is_never_handed_to_the_workflow(self) -> None:
        self.answer = (200, SCENE)
        self.assertEqual(self.paint(keep=None), (502, {'error': 'bad-answer'}))
        self.assertEqual(self.heard(), (502, {'error': 'bad-answer'}))  # nor kept as words
        self.assertEqual(list((self.home / 'runs' / '1').rglob('*.png')), [])

    def finish(self) -> None:
        self.kind.end.set()
        self.assertTrue(self.over.wait(10))

    def test_what_was_lent_and_what_came_back_are_gone_when_the_run_ends(self) -> None:
        self.answer = (200, SCENE)
        self.paint()
        folder = self.home / 'runs' / '1'
        self.assertTrue((folder / 'lent' / 'clip-1-frame.jpg').is_file() and (folder / 'handed' / 'clip-1-scene.png').is_file())
        self.finish()
        self.assertEqual([path for path in folder.rglob('*') if path.parent.name in ('lent', 'handed')], [])
        self.assertFalse((folder / 'lent').exists() or (folder / 'handed').exists())

    def test_a_scene_answered_as_the_run_ends_leaves_no_picture(self) -> None:
        self.answer, mkdir = (200, SCENE), Path.mkdir

        def ending_meanwhile(path: Path, *args: object, **kwargs: object) -> None:
            if path.name == 'handed':  # the run ends while the answer is being written
                self.kind.end.set()
                self.over.wait(1)
            mkdir(path, *args, **kwargs)

        with mock.patch.object(Path, 'mkdir', ending_meanwhile):
            self.paint()
        self.assertTrue(self.over.wait(10))
        self.assertFalse((self.home / 'runs' / '1' / 'handed').exists())

    def test_a_long_videos_chunks_are_all_asked_at_once_while_the_door_still_answers(self) -> None:
        self.hold.clear()
        answers: list[int] = []
        asks = [threading.Thread(target=lambda n=n: answers.append(self.heard(f'heard-{n}')[0]))
                for n in range(1, TWO_LONG_VIDEOS + 1)]
        self.answer = (200, json.dumps(WORDS).encode())
        for ask in asks:
            ask.start()
        for _ in asks:
            self.assertTrue(self.arrived.acquire(timeout=10))
        self.assertEqual(self.call('/healthz', key=None), (200, {'ok': True}))
        self.hold.set()
        for ask in asks:
            ask.join(15)
        self.assertEqual(answers, [200] * len(asks))


class SendTest(unittest.TestCase):
    """What carries the file and the pass to the address: it goes there and nowhere else."""

    def serve(self, status: int, headers: dict[str, str], body: bytes = b'', drip: float = 0,
              sealed: ssl.SSLContext | None = None) -> tuple[str, list[str]]:
        """A local server giving one answer to everything: its address, and the requests that reached it. A header
        given as `content-length` is said instead of the body's own length; `drip` waits before each byte."""
        asked: list[str] = []

        class Answering(BaseHTTPRequestHandler):
            def do_POST(handler) -> None:
                asked.append(f'{handler.command} {handler.path}')
                handler.rfile.read(int(handler.headers.get('content-length') or 0))
                handler.send_response(status)
                for name, value in {'content-length': str(len(body)), **headers}.items():
                    if value:
                        handler.send_header(name, value)
                handler.end_headers()
                with contextlib.suppress(OSError):
                    for piece in ([body] if not drip else [body[i:i + 1] for i in range(len(body))]):
                        time.sleep(drip)
                        handler.wfile.write(piece)
                        handler.wfile.flush()
                handler.close_connection = True

            do_GET = do_POST

            def log_message(handler, *args: object) -> None:
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Answering)
        if sealed:
            server.socket = sealed.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f'{"https" if sealed else "http"}://127.0.0.1:{server.server_address[1]}', asked

    def test_no_redirect_carries_the_file_or_the_pass_to_another_address(self) -> None:
        elsewhere, reached = self.serve(200, {}, b'{}')
        for status in (301, 302, 303, 307, 308):
            told, _ = self.serve(status, {'location': f'{elsewhere}/taken'})
            self.assertEqual(send_form(told, b'the file and the pass', 'multipart/form-data; boundary=b')[0], status)
        self.assertEqual(reached, [])

    def test_no_proxy_of_the_environment_is_given_the_file(self) -> None:
        proxy, reached = self.serve(200, {}, b'{}')
        address, arrived = self.serve(200, {}, b'{}')
        code = ('from uwu_media.sending import send_form; '
                f'print(send_form({address!r}, b"x", "text/plain")[0])')
        env = {**os.environ, 'http_proxy': proxy, 'HTTP_PROXY': proxy, 'no_proxy': '', 'NO_PROXY': ''}
        ran = subprocess.run([sys.executable, '-c', code], env=env, cwd=Path(__file__).parent.parent,
                             capture_output=True, text=True, timeout=30)  # the opener is built as the module loads
        self.assertEqual((ran.stdout.strip(), len(arrived), reached), ('200', 1, []))

    def test_an_answer_past_the_limit_is_no_answer(self) -> None:
        address, _ = self.serve(200, {}, b'x' * (HANDED_MAX_BYTES + 100))
        self.assertEqual(send_form(address, b'x', 'text/plain')[:3], (0, b'', 'too-long'))

    def test_an_answer_cut_before_its_stated_length_is_no_answer(self) -> None:
        for body in (b'{"words":[]}', SCENE):  # half a picture reads as a picture, so only its length tells
            address, _ = self.serve(200, {'content-length': str(len(body) * 2)}, body)
            self.assertEqual(send_form(address, b'x', 'text/plain')[:3], (0, b'', 'cut'), body[:8])
        address, _ = self.serve(200, {'content-length': ''}, SCENE)  # one that says no length cannot be told whole
        self.assertEqual(send_form(address, b'x', 'text/plain')[:3], (0, b'', 'cut'))

    def test_an_errors_body_is_read_no_further_than_the_limit(self) -> None:
        address, _ = self.serve(400, {}, b'x' * (HANDED_MAX_BYTES + 100))
        status, body, *_ = send_form(address, b'x', 'text/plain')
        self.assertEqual((status, len(body)), (400, HANDED_MAX_BYTES))

    def test_the_whole_ask_is_bounded_however_slowly_the_answer_drips(self) -> None:
        address, _ = self.serve(200, {}, b'{"a":"aaaaaaaaaaaaaaaaaaaaaaaa"}', drip=0.2)  # no wait is ever a second
        began = time.monotonic()
        self.assertEqual(send_form(address, b'x', 'text/plain', 1)[:3], (0, b'', 'timeout'))
        self.assertLess(time.monotonic() - began, 3)

    @unittest.skipUnless(shutil.which('openssl'), 'needs openssl for a certificate of its own')
    def test_over_https_too_the_whole_ask_is_bounded_and_a_whole_answer_comes_back(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            certificate, key = f'{folder}/certificate.pem', f'{folder}/key.pem'
            subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
                            '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', certificate],
                           check=True, capture_output=True)
            server = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            server.load_cert_chain(certificate, key)
            trusting = ssl.create_default_context(cafile=certificate)
        whole, _ = self.serve(200, {}, b'{}', sealed=server)
        dripping, _ = self.serve(200, {}, b'{"a":"aaaaaaaaaaaaaaaaaaaaaaaa"}', drip=0.2, sealed=server)
        with mock.patch('uwu_media.sending.checked_context', lambda: trusting):
            self.assertEqual(send_form(whole, b'x', 'text/plain')[:2], (200, b'{}'))
            began = time.monotonic()
            self.assertEqual(send_form(dripping, b'x', 'text/plain', 1)[:3], (0, b'', 'timeout'))
        self.assertLess(time.monotonic() - began, 3)

    def test_the_bound_holds_however_many_addresses_do_not_answer(self) -> None:
        silent = socket.socket()
        self.addCleanup(silent.close)
        silent.bind(('127.0.0.1', 0))
        silent.listen(0)
        first = socket.create_connection(silent.getsockname())  # fills the queue: the next are never answered
        self.addCleanup(first.close)
        one = socket.getaddrinfo('127.0.0.1', silent.getsockname()[1], type=socket.SOCK_STREAM)
        began = time.monotonic()
        with mock.patch('uwu_media.sending.socket.getaddrinfo', lambda *to, **how: one * 3):
            answer = send_form('http://gateway.example/', b'x', 'text/plain', 1)
        self.assertLess(time.monotonic() - began, 2)
        self.assertEqual((answer.cause, answer.reached), ('timeout', False))

    def test_an_address_that_does_not_answer_leaves_time_for_the_next(self) -> None:
        live, _ = self.serve(200, {}, b'{}')
        port = int(live.rsplit(':', 1)[1])
        silent = socket.socket()
        self.addCleanup(silent.close)
        silent.bind(('127.0.0.1', 0))
        silent.listen(0)
        first = socket.create_connection(silent.getsockname())
        self.addCleanup(first.close)
        addresses = [address for to in (silent.getsockname()[1], port)
                     for address in socket.getaddrinfo('127.0.0.1', to, type=socket.SOCK_STREAM)]
        with mock.patch('uwu_media.sending.socket.getaddrinfo', lambda *to, **how: addresses):
            self.assertEqual(send_form('http://gateway.example/', b'x', 'text/plain', 3)[:2], (200, b'{}'))
            began = time.monotonic()
            with mock.patch('uwu_media.sending.CONNECT_SECONDS', 0.5):  # however long the whole ask may take
                self.assertEqual(send_form('http://gateway.example/', b'x', 'text/plain', 100)[0], 200)
            self.assertLess(time.monotonic() - began, 3)

    def test_what_may_have_been_heard_is_told_from_what_never_arrived_and_the_wait_named_is_read(self) -> None:
        with socket.socket() as taken:
            taken.bind(('127.0.0.1', 0))
            closed = f'http://127.0.0.1:{taken.getsockname()[1]}/'
        plain, _ = self.serve(200, {}, b'{}')
        cut, _ = self.serve(200, {'content-length': '40'}, b'{}')
        away, _ = self.serve(503, {'retry-after': '60'}, b'{}')
        dated, _ = self.serve(503, {'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT'}, b'{}')
        for url, reached in ((closed, False), (plain.replace('http:', 'https:'), False), (cut, True)):
            self.assertEqual(send_form(url, b'x', 'text/plain', 1).reached, reached, url)
        with socket.socket() as mute:  # takes the connection and ends it with no answer: the request may have arrived
            mute.bind(('127.0.0.1', 0))
            mute.listen()

            def hang_up() -> None:
                taken = mute.accept()[0]
                taken.recv(65536)
                taken.close()

            threading.Thread(target=hang_up, daemon=True).start()
            answer = send_form(f'http://127.0.0.1:{mute.getsockname()[1]}', b'x', 'text/plain', 5)
        self.assertEqual((answer.status, answer.reached), (0, True))
        self.assertEqual(send_form(away, b'x', 'text/plain').retry_after, 60)
        self.assertEqual(send_form(dated, b'x', 'text/plain').retry_after, 0)

    def test_each_way_of_getting_nothing_is_one_word_of_a_fixed_list_and_holds_no_address(self) -> None:
        with socket.socket() as taken:
            taken.bind(('127.0.0.1', 0))
            closed = f'http://127.0.0.1:{taken.getsockname()[1]}/secret-pass'
        plain, _ = self.serve(200, {}, b'{}')
        silent = socket.create_server(('127.0.0.1', 0))
        self.addCleanup(silent.close)
        for url, cause in ((closed, 'refused'), ('http://gateway.invalid/secret-pass', 'unknown-host'),
                           (plain.replace('http:', 'https:') + '/secret-pass', 'tls'),
                           (f'https://127.0.0.1:{silent.getsockname()[1]}/secret-pass', 'timeout')):
            answer = send_form(url, b'x', 'text/plain', 1)
            self.assertEqual((answer.status, answer.cause), (0, cause), url)
            self.assertNotRegex(repr(answer), r'secret-pass|127\.0\.0\.1|invalid')
        with mock.patch('uwu_media.sending._Bound._end', lambda bound: None):  # the socket's own wait ends first
            self.assertEqual(send_form(f'https://127.0.0.1:{silent.getsockname()[1]}/', b'x', 'text/plain', 1).cause, 'timeout')


if __name__ == '__main__':
    unittest.main()
