"""A run's owner file as it comes in (ADR-173, YT-4): in stretches, each once, kept apart from the run queue."""

import contextlib
import io
import json
import shutil
import tempfile
import threading
import unittest
from pathlib import Path

from uwu_media import intake as intake_module
from uwu_media.intake import STRETCH_MAX_BYTES, Intake
from uwu_media.runs import Refused

RUN = '1385'
WAIT = 'https://engine.example/webhook-waiting/1385?signature=abc'
FILE = bytes(range(256)) * 40  # 10 240 bytes, every stretch of it different from the next


class Woken:
    """The engine's waits, as the intake wakes them: each call kept, in order."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.done = threading.Event()

    def __call__(self, address: str, body: dict) -> None:
        self.calls.append((address, body))
        self.done.set()


class IntakeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home, True)
        self.woken = Woken()
        self.free = 10 * 1024 ** 3
        self.intake = Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: work())

    def send(self, offset: int, data: bytes, total: int = len(FILE), run: str = RUN):
        return self.intake.receive(run, offset, total, io.BytesIO(data).read, len(data))

    def send_all(self, size: int = 4096) -> None:
        for offset in range(0, len(FILE), size):
            self.send(offset, FILE[offset:offset + size])


class StretchesTest(IntakeTest):
    def test_a_file_sent_in_order_is_kept_whole_and_says_it_is(self) -> None:
        first = self.send(0, FILE[:4096])
        self.assertEqual((first.received, first.total, first.complete), (4096, len(FILE), False))
        self.send(4096, FILE[4096:8192])
        last = self.send(8192, FILE[8192:])
        self.assertTrue(last.complete)
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)
        self.assertEqual(self.intake.state(RUN), last)

    def test_the_same_stretch_twice_is_written_once(self) -> None:
        self.send(0, FILE[:4096])
        again = self.send(0, FILE[:4096])
        self.assertEqual(again.received, 4096)
        self.send(4096, FILE[4096:])
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_a_stretch_sent_again_with_other_bytes_is_refused(self) -> None:
        self.send(0, FILE[:4096])
        with self.assertRaises(Refused) as caught:
            self.send(0, b'\0' * 4096)
        self.assertEqual(caught.exception.code, 'conflict')

    def test_a_stretch_past_what_was_received_is_refused_and_nothing_is_written(self) -> None:
        self.send(0, FILE[:4096])
        with self.assertRaises(Refused) as caught:
            self.send(8192, FILE[8192:])
        self.assertEqual(caught.exception.code, 'out-of-order')
        self.assertEqual(self.intake.state(RUN).received, 4096)

    def test_a_stretch_past_what_was_received_is_refused_before_its_bytes_are_read(self) -> None:
        self.send(0, FILE[:4096])
        unread = io.BytesIO(FILE[8192:])
        with self.assertRaises(Refused):
            self.intake.receive(RUN, 8192, len(FILE), unread.read, len(FILE) - 8192)
        self.assertEqual(unread.tell(), 0)

    def test_a_file_whose_size_changes_is_refused(self) -> None:
        self.send(0, FILE[:4096])
        with self.assertRaises(Refused) as caught:
            self.send(4096, FILE[4096:8192], total=len(FILE) + 1)
        self.assertEqual(caught.exception.code, 'conflict')

    def test_a_stretch_cut_short_writes_nothing_and_the_next_try_goes_on(self) -> None:
        with self.assertRaises(Refused) as caught:
            self.intake.receive(RUN, 0, len(FILE), io.BytesIO(FILE[:1000]).read, 4096)
        self.assertEqual(caught.exception.code, 'cut-short')
        self.assertIsNone(self.intake.state(RUN))
        self.assertEqual(self.send(0, FILE[:4096]).received, 4096)
        self.assertEqual(list((self.home / 'intake' / RUN).glob('*.stretch')), [])

    def test_a_file_the_server_has_no_room_for_is_refused_before_its_bytes_are_read(self) -> None:
        self.free = len(FILE) + intake_module.ROOM_MARGIN_BYTES - 1
        unread = io.BytesIO(FILE[:4096])
        with self.assertRaises(Refused) as caught:
            self.intake.receive(RUN, 0, len(FILE), unread.read, 4096)
        self.assertEqual(caught.exception.code, 'no-room')
        self.assertEqual(unread.tell(), 0)

    def test_what_is_not_a_stretch_is_refused(self) -> None:
        cases = [
            ('../x', 0, len(FILE), 10),
            (RUN, -1, len(FILE), 10),
            (RUN, 0, 0, 0),
            (RUN, 0, len(FILE), 0),
            (RUN, 0, len(FILE), len(FILE) + 1),
            (RUN, 0, STRETCH_MAX_BYTES * 4, STRETCH_MAX_BYTES + 1),
            (RUN, 0, True, 10),
        ]
        for run, offset, total, length in cases:
            with self.subTest(run=run, offset=offset, total=total, length=length):
                with self.assertRaises(Refused) as caught:
                    self.intake.receive(run, offset, total, io.BytesIO(b'x' * max(length, 0)).read, length)
                self.assertEqual(caught.exception.code, 'bad-request')

    def test_a_received_file_takes_no_more(self) -> None:
        self.send_all()
        with self.assertRaises(Refused) as caught:
            self.send(len(FILE) - 10, b'x' * 20, total=len(FILE) + 10)
        self.assertEqual(caught.exception.code, 'conflict')
        self.assertEqual(self.send(0, FILE[:4096]).received, len(FILE))

    def test_the_same_stretch_sent_twice_at_once_is_written_once(self) -> None:
        start = threading.Barrier(2)
        answers: list[object] = []

        def send() -> None:
            start.wait()
            try:
                answers.append(self.send(0, FILE[:4096]).received)
            except Refused as refusal:
                answers.append(refusal.code)

        threads = [threading.Thread(target=send) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
        self.assertEqual(answers, [4096, 4096])
        self.send(4096, FILE[4096:])
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_nothing_is_answered_for_a_run_that_sent_nothing(self) -> None:
        self.assertIsNone(self.intake.state(RUN))
        self.assertIsNone(self.intake.file(RUN))
        self.assertIsNone(self.intake.state('../etc'))


class WaitTest(IntakeTest):
    def test_the_workflow_waiting_for_the_file_is_woken_once_it_is_whole(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.send(0, FILE[:4096])
        self.assertEqual(self.woken.calls, [])
        self.send(4096, FILE[4096:])
        self.assertEqual(self.woken.calls, [(WAIT, {'runId': RUN, 'step': 'receive', 'outcome': 'done', 'ended': False,
                                                    'findings': {'bytes': len(FILE)}})])
        self.send(4096, FILE[4096:])
        self.assertEqual(len(self.woken.calls), 1)

    def test_a_wait_asked_for_once_the_file_is_whole_is_woken_at_once(self) -> None:
        self.send_all()
        self.intake.wait(RUN, WAIT)
        self.assertEqual(len(self.woken.calls), 1)

    def test_a_wait_asked_for_before_any_stretch_is_kept_for_the_file(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.intake.state(RUN), None)
        self.send_all()
        self.assertEqual(len(self.woken.calls), 1)

    def test_an_address_that_is_not_the_engines_waiting_one_is_refused(self) -> None:
        for address in ['https://elsewhere.example/hook', 'https://engine.example/webhook-waiting/1385/x', 42]:
            with self.subTest(address=address):
                with self.assertRaises(Refused) as caught:
                    self.intake.wait(RUN, address)
                self.assertEqual(caught.exception.code, 'bad-request')

    def test_a_restart_wakes_a_whole_file_whose_wait_was_not_woken(self) -> None:
        self.intake.wait(RUN, WAIT)
        broken = Intake(self.home, lambda _a, _b: (_ for _ in ()).throw(OSError('down')), room=lambda _p: self.free,
                        wake_later=lambda work: work())
        with contextlib.redirect_stderr(io.StringIO()):
            for offset in range(0, len(FILE), 4096):
                broken.receive(RUN, offset, len(FILE), io.BytesIO(FILE[offset:offset + 4096]).read, len(FILE[offset:offset + 4096]))
        restarted = Intake(self.home, self.woken, room=lambda _p: self.free, wake_later=lambda work: work())
        self.assertEqual(restarted.recover(), 1)
        self.assertEqual(len(self.woken.calls), 1)
        self.assertEqual(restarted.recover(), 0)


class ForgetTest(IntakeTest):
    def test_a_file_left_unfinished_is_removed_once_it_is_old_and_a_fresh_one_stays(self) -> None:
        self.send(0, FILE[:4096])
        self.send(0, FILE[:4096], run='1386')
        old = self.home / 'intake' / RUN / 'about.json'
        about = json.loads(old.read_text())
        about['startedAt'] -= intake_module.UNFINISHED_SECONDS + 1
        old.write_text(json.dumps(about))
        self.assertEqual(self.intake.forget_old(), 1)
        self.assertIsNone(self.intake.state(RUN))
        self.assertIsNotNone(self.intake.state('1386'))

    def test_a_run_lets_its_file_go(self) -> None:
        self.send_all()
        self.intake.let_go(RUN)
        self.assertIsNone(self.intake.file(RUN))
        self.assertFalse((self.home / 'intake' / RUN).exists())


if __name__ == '__main__':
    unittest.main()
