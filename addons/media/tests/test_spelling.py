"""The spelling of a run's caption lines, asked of the model's gateway beside the run's own work: what goes out, what is
taken of the answer, and that nothing which goes wrong there costs a run more than its correction."""

import contextlib
import io
import json
import threading
import time
import unittest
from unittest import mock

from tests.test_asking import parts
from uwu_media import spelling
from uwu_media.sending import Answer

GATEWAY = 'https://dashboard.example.com/api/engine-model'
SPELL = {'spell': {'url': GATEWAY, 'pass': 'a-sealed-pass'}}
SOUND = b'OggS the sound of a clip'
SAID = {'n': 1, 'seconds': 68.4, 'lines': [
    {'i': 1, 'from': 0.0, 'to': 1.4, 'text': 'يا جماعه الخير'}, {'i': 2, 'from': 1.4, 'to': 3.0, 'text': 'ده كلام مزبوط'}]}


def answered(n: object = 1, lines: object = ({'i': 2, 'text': 'ده كلام مظبوط'},), status: int = 200, **more: object) -> Answer:
    return Answer(status, json.dumps({'n': n, 'lines': lines, 'corrected': 1, 'refused': 2, **more}).encode('utf-8'))


class GatewayOfTest(unittest.TestCase):
    def test_a_stage_handed_an_address_and_a_pass_has_its_spelling_asked_for(self) -> None:
        self.assertEqual(spelling.gateway_of(SPELL), spelling.Gateway(GATEWAY, 'a-sealed-pass'))

    def test_the_pass_is_never_in_what_the_gateway_prints_as(self) -> None:
        self.assertNotIn('a-sealed-pass', repr(spelling.gateway_of(SPELL)))

    def test_anything_else_asks_for_nothing_and_never_fails_the_run(self) -> None:
        for handed in ({}, {'spell': None}, {'spell': 'yes'}, {'spell': {}}, {'spell': {'url': GATEWAY}},
                       {'spell': {'url': GATEWAY, 'pass': ''}}, {'spell': {'url': GATEWAY, 'pass': 7}},
                       {'spell': {'url': GATEWAY, 'pass': 'x' * 2001}}, {'spell': {'url': 7, 'pass': 'x'}},
                       {'spell': {'url': 'http://dashboard.example.com/api', 'pass': 'x'}}):
            self.assertIsNone(spelling.gateway_of(handed), str(handed)[:80])


class CorrectionsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.sent: list[tuple[str, bytes, str, float]] = []
        self.printed = io.StringIO()
        quiet = contextlib.redirect_stdout(self.printed)
        quiet.__enter__()
        self.addCleanup(quiet.__exit__, None, None, None)

    def asked(self, *answers: Answer, said: dict = SAID) -> spelling.Corrected | None:
        """What clip 1's correction comes to when the gateway gives `answers` in turn."""
        given = list(answers)

        def send(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
            self.sent.append((url, body, content_type, seconds))
            return given.pop(0)

        corrections = spelling.Corrections('r1', send)
        self.addCleanup(corrections.close)
        with mock.patch('uwu_media.asking.AGAIN_AFTER', (0, 0, 0)):
            corrections.ask(1, spelling.Gateway(GATEWAY, 'a-sealed-pass'), SOUND, said)
            return corrections.of(1)

    def test_a_clips_sound_and_lines_go_to_the_gateway_with_the_runs_pass(self) -> None:
        self.asked(answered())
        url, body, content_type, seconds = self.sent[0]
        form = parts(body, content_type)
        self.assertEqual(url, GATEWAY)
        self.assertAlmostEqual(seconds, spelling.ASK_SECONDS, delta=1)
        self.assertEqual({name: form[name][2] for name in ('pass', 'shape')}, {'pass': b'a-sealed-pass', 'shape': b'spelling'})
        self.assertEqual(json.loads(form['lines'][2]), SAID)
        self.assertEqual(form['sound'], ('clip-1-sound.ogg', 'audio/ogg', SOUND))

    def test_the_lines_put_right_come_back_by_their_numbers_with_how_many_words_were(self) -> None:
        self.assertEqual(self.asked(answered()), spelling.Corrected({2: 'ده كلام مظبوط'}, 1, 2))

    def test_a_clip_nothing_was_asked_for_has_no_correction(self) -> None:
        corrections = spelling.Corrections('r1', lambda *_: answered())
        self.addCleanup(corrections.close)
        self.assertIsNone(corrections.of(3))

    def test_an_answer_that_is_not_this_clips_corrects_nothing(self) -> None:
        for answer in (answered(n=2), answered(status=400), Answer(200, b'[]'), Answer(200, b'not json'), answered(lines='two'),
                       Answer(400, b'{"refused":"shape"}'), Answer(503, b'{"refused":"seat"}'), Answer(0, b'', 'timeout')):
            self.assertIsNone(self.asked(answer), str(answer)[:80])

    def test_a_line_that_could_not_stand_where_it_was_heard_is_left_as_heard(self) -> None:
        for line in ({'i': 3, 'text': 'سطر مش موجود'}, {'i': 0, 'text': 'ده كلام مظبوط'}, {'i': True, 'text': 'يا جماعة الخير'},
                     {'i': '2', 'text': 'ده كلام مظبوط'}, {'i': 2, 'text': ''}, {'i': 2, 'text': '  '}, {'i': 2},
                     {'i': 2, 'text': 'ده كلام\nمظبوط'}, {'i': 2, 'text': 'ده كلام ' + 'م' * 400}, 'ده كلام مظبوط'):
            corrected = self.asked(answered(lines=[line, {'i': 1, 'text': 'يا جماعة الخير'}]))
            assert corrected is not None
            self.assertEqual(corrected.texts, {1: 'يا جماعة الخير'}, str(line)[:80])

    def test_a_true_is_not_the_first_line(self) -> None:
        corrected = self.asked(answered(lines=[{'i': True, 'text': 'يا جماعة الخير'}]))
        assert corrected is not None
        self.assertEqual(corrected.texts, {})

    def test_a_gateway_away_for_a_moment_is_asked_again(self) -> None:
        self.assertIsNotNone(self.asked(Answer(503, b'{"error":"away"}'), answered()))
        self.assertEqual(len(self.sent), 2)

    def test_an_answer_that_comes_too_late_is_not_waited_for(self) -> None:
        answering = threading.Event()
        self.addCleanup(answering.set)

        def send(*_: object) -> Answer:
            answering.wait(20)
            return answered()

        corrections = spelling.Corrections('r1', send)
        self.addCleanup(corrections.close)
        with mock.patch.object(spelling, 'ASK_SECONDS', 0.2):
            corrections.ask(1, spelling.Gateway(GATEWAY, 'a-sealed-pass'), SOUND, SAID)
        began = time.monotonic()
        self.assertIsNone(corrections.of(1))
        self.assertLess(time.monotonic() - began, 5)

    def test_an_ask_that_breaks_costs_the_correction_alone_and_says_what_broke(self) -> None:
        def send(*_: object) -> Answer:
            raise RuntimeError('a word of the clip')

        corrections = spelling.Corrections('r1', send)
        self.addCleanup(corrections.close)
        corrections.ask(1, spelling.Gateway(GATEWAY, 'a-sealed-pass'), SOUND, SAID)
        self.assertIsNone(corrections.of(1))
        self.assertIn('RuntimeError', self.printed.getvalue())
        self.assertNotIn('a word of the clip', self.printed.getvalue())

    def test_nothing_is_sent_again_for_a_run_that_has_ended(self) -> None:
        first = threading.Event()

        def send(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
            self.sent.append((url, body, content_type, seconds))
            first.set()
            return Answer(503, b'{"error":"away"}')

        corrections = spelling.Corrections('r1', send)
        corrections.ask(1, spelling.Gateway(GATEWAY, 'a-sealed-pass'), SOUND, SAID)
        self.assertTrue(first.wait(10))
        began = time.monotonic()
        corrections.close()
        self.assertIsNone(corrections.of(1))
        self.assertLess(time.monotonic() - began, 3, 'the wait before the next try ends with the run')
        self.assertEqual(len(self.sent), 1)

    def held(self) -> tuple[threading.Event, threading.Semaphore, spelling.Corrections]:
        """Corrections whose every ask waits at the gateway until the event is set, and counts itself as it gets there."""
        answering, arrived = threading.Event(), threading.Semaphore(0)

        def send(url: str, body: bytes, content_type: str, seconds: float) -> Answer:
            self.sent.append((url, body, content_type, seconds))
            arrived.release()
            answering.wait(20)
            return answered()

        self.addCleanup(answering.set)
        return answering, arrived, spelling.Corrections('r1', send)

    def ask_past_the_lanes(self, corrections: spelling.Corrections, arrived: threading.Semaphore) -> int:
        """Ask for one clip more than are asked for at once, and give its number once every lane is taken."""
        last = spelling.AT_ONCE + 1
        for n in range(1, last + 1):
            corrections.ask(n, spelling.Gateway(GATEWAY, 'a-sealed-pass'), SOUND, SAID)
        for _ in range(spelling.AT_ONCE):
            self.assertTrue(arrived.acquire(timeout=10))
        return last

    def test_a_clip_still_in_line_when_the_run_ends_is_never_asked_about(self) -> None:
        answering, arrived, corrections = self.held()
        last = self.ask_past_the_lanes(corrections, arrived)
        corrections.close()
        answering.set()
        self.assertIsNone(corrections.of(last))
        self.assertFalse(arrived.acquire(timeout=0.5), 'its sound never left')

    def test_a_clip_whose_time_ran_out_in_line_is_never_asked_about(self) -> None:
        answering, arrived, corrections = self.held()
        self.addCleanup(corrections.close)
        with mock.patch.object(spelling, 'ASK_SECONDS', 0.2):
            last = self.ask_past_the_lanes(corrections, arrived)
        self.assertIsNone(corrections.of(last))
        answering.set()
        self.assertFalse(arrived.acquire(timeout=0.5), 'its sound never left')

    def test_the_log_counts_the_words_and_holds_none_nor_the_address_nor_the_pass(self) -> None:
        self.asked(answered())
        self.asked(Answer(0, b'', 'timeout', 'TimeoutError'))
        printed = self.printed.getvalue()
        self.assertIn('run r1: clip 1: 1 put right, 2 left as heard', printed)
        for secret in ('مظبوط', 'dashboard.example.com', 'a-sealed-pass'):
            self.assertNotIn(secret, printed)


if __name__ == '__main__':
    unittest.main()
