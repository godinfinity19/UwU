"""A run's owner file as it comes in (ADR-173, YT-4): in stretches, each once, kept apart from the run queue."""

import contextlib
import io
import json
import os
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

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
        self.assertEqual(self.woken.calls, [(WAIT, {'runId': RUN, 'step': 'file', 'outcome': 'done', 'ended': False,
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


IDLE, TOTAL = 1800.0, 7200.0
"""Half an hour with no new byte, two hours in all: the limits a run waits for its file under, said here in numbers."""


class PatienceTest(IntakeTest):
    """How long a run waits for its file, on a clock the test sets: no test here sleeps."""

    def setUp(self) -> None:
        super().setUp()
        self.now = 0.0
        self.intake = Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: work(), clock=lambda: self.now)

    def kept(self) -> dict:
        return json.loads((self.home / 'intake' / RUN / 'about.json').read_text(encoding='utf-8'))

    def keep(self, **about: object) -> None:
        folder = self.home / 'intake' / RUN
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'about.json').write_text(json.dumps(about), encoding='utf-8')

    def test_the_limits_are_half_an_hour_without_a_byte_and_two_hours_in_all(self) -> None:
        self.assertEqual((intake_module.FILE_IDLE_SECONDS, intake_module.FILE_TOTAL_SECONDS), (IDLE, TOTAL))

    def test_a_file_nobody_waits_for_has_no_time_of_its_own(self) -> None:
        self.assertIsNone(self.intake.patience(RUN))
        self.assertIsNone(self.intake.patience('../etc'))
        self.send(0, FILE[:4096])
        self.assertIsNone(self.intake.patience(RUN), 'bytes alone are not a workflow waiting')
        self.send(4096, FILE[4096:])
        self.assertIsNone(self.intake.patience(RUN), 'nor is a whole file')
        with self.assertRaises(Refused):
            self.intake.wait(RUN, 'https://elsewhere.example/hook')
        self.assertIsNone(self.intake.patience(RUN), 'nor an address that was refused')

    def test_the_first_wait_starts_the_time_even_at_clock_zero_and_a_later_one_never_moves_it(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.kept()['waitedAt'], 0.0)
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE))
        self.now = 600.0
        self.intake.wait(RUN, f'{WAIT}-again')
        self.assertEqual((self.kept()['waitedAt'], self.kept()['resumeUrl']), (0.0, f'{WAIT}-again'))
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE - 600.0))

    def test_the_time_left_is_told_for_the_moment_asked_about_zero_included(self) -> None:
        self.now = 100.0
        self.intake.wait(RUN, WAIT)
        self.now = 9999.0
        for at, left in ((0.0, IDLE + 100.0), (100.0, IDLE), (99.0 + IDLE, 1.0), (100.0 + IDLE, 0.0), (101.0 + IDLE, -1.0)):
            self.assertEqual(self.intake.patience(RUN, at), ('pending', left), at)
        self.assertEqual(self.intake.patience(RUN), ('pending', 100.0 + IDLE - 9999.0))

    def test_each_new_stretch_gives_the_idle_time_again_and_never_moves_the_whole_time(self) -> None:
        self.intake.wait(RUN, WAIT)
        for n in range(1, 5):
            self.now = n * 1700.0
            self.send((n - 1) * 1000, FILE[(n - 1) * 1000:n * 1000])
            self.assertEqual(self.intake.patience(RUN), ('pending', min(IDLE, TOTAL - self.now)), n)
        self.assertEqual(self.intake.patience(RUN, TOTAL), ('pending', 0.0), 'a file still coming in runs out of time all the same')

    def test_bytes_that_came_before_the_wait_take_none_of_its_time_and_retention_still_counts_from_them(self) -> None:
        self.now = 10.0
        self.send(0, FILE[:4096])
        self.now = 50_000.0
        self.intake.wait(RUN, WAIT)
        self.assertEqual((self.kept()['startedAt'], self.kept()['lastByteAt'], self.kept()['waitedAt']), (10.0, 10.0, 50_000.0))
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE))

    def test_what_writes_nothing_new_gives_no_time(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.now = 100.0
        self.send(0, FILE[:4096])
        before = self.kept()
        self.now = 1000.0
        self.assertEqual(self.send(0, FILE[:4096]).received, 4096)
        refused = [
            ('conflict', lambda: self.send(0, b'\0' * 4096)),
            ('conflict', lambda: self.send(4096, FILE[4096:8192], total=len(FILE) + 1)),
            ('out-of-order', lambda: self.send(8192, FILE[8192:])),
            ('out-of-order', lambda: self.send(4000, FILE[4000:8192])),
            ('bad-request', lambda: self.send(4096, b'')),
            ('cut-short', lambda: self.intake.receive(RUN, 4096, len(FILE), io.BytesIO(FILE[4096:5000]).read, 4096)),
        ]
        for code, send in refused:
            with self.assertRaises(Refused) as caught:
                send()
            self.assertEqual(caught.exception.code, code)
        for read in (self.intake.state, self.intake.file, self.intake.patience):
            read(RUN)
        self.assertEqual(self.kept(), before)
        self.assertEqual(self.intake.patience(RUN), ('pending', 100.0 + IDLE - 1000.0))

    def test_bytes_that_did_not_reach_the_disk_give_no_time(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.now = 1000.0
        with mock.patch.object(intake_module.os, 'fsync', side_effect=OSError('the disk is gone')), self.assertRaises(OSError):
            self.send(0, FILE[:4096])
        self.assertNotIn('lastByteAt', self.kept())
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE - 1000.0))

    def test_a_whole_file_says_how_long_ago_its_last_byte_came(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.now = 300.0
        self.send(0, FILE[:4096])
        self.now = 400.0
        self.send(4096, FILE[4096:])
        self.assertEqual(self.intake.patience(RUN), ('whole', 0.0))
        self.now = 50_000.0
        self.send(4096, FILE[4096:])  # sent again: the file was whole at 400
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.intake.patience(RUN), ('whole', 49_600.0), 'and it is late no more, whatever the hour')
        self.assertEqual(self.intake.patience(RUN, 350.0), ('whole', 0.0), 'never less than none')

    def test_what_an_older_service_kept_is_counted_from_when_the_file_was_first_heard_of(self) -> None:
        self.keep(resumeUrl=WAIT, woken=False, startedAt=0.0, total=len(FILE), received=4096)
        self.assertEqual(self.intake.patience(RUN, 60.0), ('pending', IDLE - 60.0))
        self.now = 600.0
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE - 600.0), 'a wait asked again starts no new time for it either')
        self.keep(resumeUrl=WAIT, woken=True, startedAt=0.0, total=len(FILE), received=len(FILE))
        self.assertEqual(self.intake.patience(RUN, 60.0), ('whole', 60.0))
        self.keep(startedAt=0.0, total=len(FILE), received=4096)
        self.assertIsNone(self.intake.patience(RUN), 'and with no wait there is none')

    def test_an_about_that_says_no_moment_leaves_the_run_its_ordinary_gate(self) -> None:
        for kept in ({'resumeUrl': WAIT}, {'resumeUrl': WAIT, 'startedAt': 'noon'}, {'resumeUrl': WAIT, 'startedAt': True}):
            self.keep(**kept)
            self.assertIsNone(self.intake.patience(RUN), kept)


class HeldBody:
    """A stretch's bytes as a slow line brings them: the first half, then nothing until the test lets the rest come."""

    def __init__(self, data: bytes) -> None:
        self._bytes, self._half = io.BytesIO(data), max(1, len(data) // 2)
        self.half_in, self.go_on = threading.Event(), threading.Event()

    def read(self, size: int) -> bytes:
        if self._bytes.tell() == 0:
            return self._bytes.read(min(size, self._half))
        self.half_in.set()
        if not self.go_on.wait(5):
            raise AssertionError('the test never let the rest of the body come')
        return self._bytes.read(size)


def never_read(size: int) -> bytes:
    raise AssertionError('a stretch that cannot be taken is not read at all')


def in_turn(*answers: bool):
    """Whether the run has ended, as each look at it finds: one answer a look, and the last from then on. A stretch
    is looked at before it is read, once it is, and when its own bytes are gone."""
    left = list(answers)
    return lambda: left.pop(0) if len(left) > 1 else left[0]


class EndedTest(IntakeTest):
    """A stretch of a file whose run has ended, or whose time is over: refused as `ended` before it is read, and again
    once it is, when either came true while its bytes were on their way."""

    def setUp(self) -> None:
        super().setUp()
        self.now, self.over = 0.0, False
        self.folder = self.home / 'intake' / RUN
        self.intake = Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: work(), clock=lambda: self.now)

    def ended(self) -> bool:
        return self.over

    def stretch(self, offset: int, data: bytes, read=None, ended=None):
        return self.intake.receive(RUN, offset, len(FILE), read or io.BytesIO(data).read, len(data), ended=ended or self.ended)

    def refused(self, *args, **kwargs) -> str:
        with self.assertRaises(Refused) as caught:
            self.stretch(*args, **kwargs)
        return caught.exception.code

    def kept(self) -> dict[str, bytes]:
        """Everything the intake holds, by its place: what a refusal must leave as it was."""
        return {str(path.relative_to(self.home)): path.read_bytes() for path in self.home.rglob('*') if path.is_file()}

    def meanwhile(self, offset: int, data: bytes, change, senders: int = 1) -> list[object]:
        """What `senders` of one stretch are answered when `change` comes with half of the bytes of each read."""
        bodies, answers = [HeldBody(data) for _ in range(senders)], []

        def send(body: HeldBody) -> None:
            try:
                answers.append(self.stretch(offset, data, body.read).received)
            except Refused as refusal:
                answers.append(refusal.code)
            except BaseException as error:  # noqa: BLE001 - told to the test, which expects an answer
                answers.append(repr(error))

        threads = [threading.Thread(target=send, args=(body,), daemon=True) for body in bodies]
        for thread in threads:
            thread.start()
        for body in bodies:
            self.assertTrue(body.half_in.wait(5), 'the stretch passed its first check and is being read')
        change()
        for body in bodies:
            body.go_on.set()
        for thread in threads:
            thread.join(5)
        self.assertEqual(len(answers), senders, 'every sender is answered')
        return answers

    def end(self) -> None:
        """The run ends as its kind ends it: its file is let go, and it is over."""
        self.over = True
        self.intake.let_go(RUN)

    def test_a_stretch_of_a_run_that_has_ended_is_refused_before_a_byte_of_it_is_read(self) -> None:
        self.over = True
        for offset in (0, 4096):
            self.assertEqual(self.refused(offset, FILE[offset:offset + 4096], never_read), 'ended', offset)
        self.assertFalse(self.folder.exists(), 'and nothing is made for it')
        self.assertEqual(self.woken.calls, [])

    def test_what_is_not_a_stretch_is_still_said_to_be_none_of_a_run_that_has_ended(self) -> None:
        self.over = True
        with self.assertRaises(Refused) as caught:
            self.intake.receive(RUN, 0, 0, never_read, 0, ended=self.ended)
        self.assertEqual(caught.exception.code, 'bad-request')

    def test_a_run_that_ends_while_a_stretch_is_read_keeps_none_of_it(self) -> None:
        for name, before in (('the first stretch', 0), ('one in the middle', 4096), ('the last one', 8192)):
            with self.subTest(name):
                self.over = False
                self.intake.wait(RUN, WAIT)
                for offset in range(0, before, 4096):
                    self.stretch(offset, FILE[offset:offset + 4096])
                self.assertEqual(self.meanwhile(before, FILE[before:before + 4096], self.end), ['ended'])
                self.assertFalse(self.folder.exists(), 'the file that was let go is not made again')
                self.assertEqual((self.kept(), self.woken.calls), ({}, []))

    def test_every_sender_of_a_stretch_hears_that_the_run_ended_meanwhile(self) -> None:
        self.assertEqual(self.meanwhile(0, FILE[:4096], self.end, senders=3), ['ended'] * 3)
        self.assertFalse(self.folder.exists())

    def test_a_run_over_whose_file_has_not_gone_yet_keeps_what_it_had_and_takes_no_more(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.stretch(0, FILE[:4096])
        before = self.kept()

        def over() -> None:
            self.over = True

        self.assertEqual(self.meanwhile(4096, FILE[4096:], over), ['ended'])
        self.assertEqual((self.kept(), self.woken.calls), (before, []))

    def test_time_that_runs_out_while_a_stretch_is_read_keeps_none_of_it(self) -> None:
        for name, came, deadline in (('no new byte for too long', 10.0, 10.0 + IDLE), ('too long in all', TOTAL - 100.0, TOTAL)):
            with self.subTest(name):
                self.now = 0.0
                self.intake.wait(RUN, WAIT)
                for at in range(1000, int(came), 1000):  # the sender never goes quiet for the idle time before then
                    self.now = float(at)
                    self.stretch(at // 1000 - 1, FILE[at // 1000 - 1:at // 1000])
                self.now, sent = came, self.intake.state(RUN)
                offset = sent.received if sent else 0
                self.stretch(offset, FILE[offset:4096])
                before = self.kept()

                def run_out() -> None:
                    self.now = deadline

                self.assertEqual(self.meanwhile(4096, FILE[4096:], run_out), ['ended'])
                self.assertEqual((self.kept(), self.woken.calls), (before, []), 'what had come is the run\'s to let go as it ends')
                self.intake.let_go(RUN)

    def test_new_bytes_are_taken_up_to_the_limit_and_refused_at_it(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.now = IDLE - 1 / 1024
        self.assertEqual(self.stretch(0, FILE[:4096]).received, 4096)
        self.assertEqual(self.intake.patience(RUN), ('pending', IDLE), 'and they give the idle time again')
        self.now += IDLE
        before = self.kept()
        for offset in (4096, 0, 8192):  # the next one, one sent again and one too far on: the time is over for them all
            self.assertEqual(self.refused(offset, FILE[offset:offset + 2048], never_read), 'ended', offset)
        self.assertEqual(self.kept(), before)

    def test_the_whole_time_ends_at_its_own_instant_however_lately_a_byte_came(self) -> None:
        self.intake.wait(RUN, WAIT)
        for at in range(1, 5):
            self.now = at * 1700.0
            self.stretch(at - 1, FILE[at - 1:at])
        self.now = TOTAL - 1 / 1024
        self.assertEqual(self.stretch(4, FILE[4:5]).received, 5)
        self.now = TOTAL
        self.assertEqual(self.refused(5, FILE[5:6], never_read), 'ended')

    def test_a_file_in_time_is_answered_as_it_always_was(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.stretch(0, FILE[:4096]).received, 4096)
        self.assertEqual(self.stretch(0, FILE[:4096]).received, 4096, 'one sent again')
        self.assertEqual(self.refused(0, b'\0' * 4096), 'conflict')
        self.assertEqual(self.refused(8192, FILE[8192:], never_read), 'out-of-order')
        for self.now in (0.0, 0.0, 10 * TOTAL):  # a whole file is late no more: its last stretch may be sent again, at any hour
            self.assertTrue(self.stretch(4096, FILE[4096:]).complete, self.now)
        self.assertEqual(len(self.woken.calls), 1)

    def test_a_file_nobody_waits_for_has_no_time_to_run_out_of(self) -> None:
        self.stretch(0, FILE[:4096])
        self.now = 10 * TOTAL
        self.assertTrue(self.stretch(4096, FILE[4096:]).complete)

    def test_a_stretch_whose_bytes_went_with_the_file_is_refused_only_when_the_run_has_ended(self) -> None:
        # where an open file can be removed (Linux), the bytes of a stretch go with the file they were for
        really = Intake._read_stretch

        def gone_after(intake, *args) -> None:
            really(intake, *args)
            for scratch in self.home.rglob('*.stretch'):
                scratch.unlink()

        with mock.patch.object(Intake, '_read_stretch', gone_after):
            self.assertEqual(self.refused(0, FILE[:4096], ended=in_turn(False, False, True)), 'ended')
            with self.assertRaises(FileNotFoundError):
                self.stretch(0, FILE[:4096], ended=in_turn(False))
        self.assertEqual(self.kept(), {})

    def test_a_folder_that_went_before_the_bytes_had_a_place_is_no_fault_of_a_run_that_has_ended(self) -> None:
        really = Path.mkdir

        def gone_at_once(path: Path, *args, **kwargs) -> None:
            really(path, *args, **kwargs)
            if path == self.folder:
                self.end()

        with mock.patch.object(Path, 'mkdir', gone_at_once):
            self.assertEqual(self.refused(0, FILE[:4096]), 'ended')
        self.assertFalse(self.folder.exists())

    def test_a_disk_that_fails_is_never_said_to_be_a_run_that_ended(self) -> None:
        with mock.patch.object(intake_module.os, 'fsync', side_effect=OSError('the disk is gone')), self.assertRaises(OSError):
            self.stretch(0, FILE[:4096], ended=in_turn(False, False, True))
        self.intake.let_go(RUN)
        self.stretch(0, FILE[:4096])
        (self.folder / 'file.part').unlink()
        with self.assertRaises(FileNotFoundError):  # what was kept is missing, not what was sent
            self.stretch(0, FILE[:4096], ended=in_turn(False, False, True))
        self.assertEqual(list(self.home.rglob('*.stretch')), [])


class FaultTest(IntakeTest):
    """A disk that fails while a stretch is kept, and the same stretch sent again: the file is the one that was sent,
    each byte of it once, wherever the fault fell between the bytes, the file's own name and the record of both."""

    def setUp(self) -> None:
        super().setUp()
        self.now = 0.0
        self.folder = self.home / 'intake' / RUN
        self.intake = Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: work(), clock=lambda: self.now)

    def fails_once(self, owner: object, name: str, offset: int, data: bytes) -> None:
        """One stretch sent while `owner.name` fails, as on a disk that is full for that moment alone."""
        with mock.patch.object(owner, name, side_effect=OSError('the disk is full')), self.assertRaises(OSError):
            self.send(offset, data)

    def test_a_stretch_whose_bytes_were_not_known_to_be_on_disk_is_written_over_and_never_after_itself(self) -> None:
        for failing in (0, 4096, 8192):
            with self.subTest(failing=failing):
                self.intake.let_go(RUN)
                for offset in range(0, len(FILE), 4096):
                    if offset == failing:
                        self.fails_once(intake_module.os, 'fsync', offset, FILE[offset:offset + 4096])
                    self.assertEqual(self.send(offset, FILE[offset:offset + 4096]).received, min(offset + 4096, len(FILE)))
                self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_a_shorter_stretch_after_one_that_failed_leaves_none_of_the_longer_one_behind_it(self) -> None:
        self.send(0, FILE[:4096])
        self.fails_once(intake_module.os, 'fsync', 4096, FILE[4096:8192])
        self.assertEqual(self.send(4096, FILE[4096:5000]).received, 5000)
        self.assertEqual((self.folder / 'file.part').read_bytes(), FILE[:5000])
        self.send(5000, FILE[5000:])
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_a_stretch_whose_record_was_not_kept_is_written_once_when_it_comes_again(self) -> None:
        for failing in (0, 4096):
            with self.subTest(failing=failing):
                self.intake.let_go(RUN)
                for offset in range(0, len(FILE), 4096):
                    if offset == failing:
                        self.fails_once(Intake, '_keep', offset, FILE[offset:offset + 4096])
                    self.send(offset, FILE[offset:offset + 4096])
                self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def whole_with_no_record_of_it(self) -> None:
        """The last stretch placed, the file given its own name, and the record of it lost."""
        self.intake.wait(RUN, WAIT)
        self.send(0, FILE[:4096])
        self.send(4096, FILE[4096:8192])
        self.fails_once(Intake, '_keep', 8192, FILE[8192:])
        self.assertEqual((self.intake.state(RUN).received, self.woken.calls), (8192, []))

    def test_the_last_stretch_sent_again_after_its_record_was_lost_makes_the_file_whole_and_says_so(self) -> None:
        self.whole_with_no_record_of_it()
        self.now = 60.0
        self.assertTrue(self.send(8192, FILE[8192:]).complete)
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)
        self.assertTrue(self.intake.state(RUN).complete)
        self.assertFalse((self.folder / 'file.part').exists())
        self.assertEqual(self.intake.patience(RUN), ('whole', 0.0), 'whole from the moment it could be said')
        self.assertEqual(len(self.woken.calls), 1)
        self.send(8192, FILE[8192:])
        self.assertEqual((self.intake.file(RUN).read_bytes(), len(self.woken.calls)), (FILE, 1))

    def test_that_stretch_may_come_again_in_smaller_ones(self) -> None:
        self.whole_with_no_record_of_it()
        self.assertFalse(self.send(8192, FILE[8192:9000]).complete)
        self.assertEqual(self.woken.calls, [])
        self.assertTrue(self.send(9000, FILE[9000:]).complete)
        self.assertEqual((self.intake.file(RUN).read_bytes(), len(self.woken.calls)), (FILE, 1))

    def test_other_bytes_in_its_place_are_refused_and_nothing_is_written(self) -> None:
        self.whole_with_no_record_of_it()
        before = (self.folder / 'about.json').read_bytes()
        with self.assertRaises(Refused) as caught:
            self.send(8192, b'\0' * (len(FILE) - 8192))
        self.assertEqual(caught.exception.code, 'conflict')
        self.assertEqual((self.intake.file(RUN).read_bytes(), (self.folder / 'about.json').read_bytes()), (FILE, before))
        self.assertEqual(sorted(path.name for path in self.folder.iterdir()), ['about.json', 'file'])
        self.assertEqual(self.woken.calls, [])

    def test_a_file_of_one_stretch_whose_record_was_lost_is_taken_when_it_comes_again(self) -> None:
        self.fails_once(Intake, '_keep', 0, FILE)
        self.assertIsNone(self.intake.state(RUN))
        self.assertTrue(self.send(0, FILE).complete)
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_a_restart_wakes_the_wait_of_a_whole_file_whose_record_was_lost(self) -> None:
        self.intake.wait(RUN, WAIT)
        self.fails_once(Intake, '_keep', 0, FILE)
        self.assertEqual(self.intake.recover(), 1)
        self.assertEqual([body['findings'] for _, body in self.woken.calls], [{'bytes': len(FILE)}])

    def test_bytes_the_record_names_and_the_disk_no_longer_holds_are_never_made_up(self) -> None:
        self.send(0, FILE[:4096])
        part = self.folder / 'file.part'
        part.write_bytes(FILE[:1000])
        with self.assertRaises(OSError):
            self.send(4096, FILE[4096:])
        part.unlink()
        with self.assertRaises(FileNotFoundError):
            self.send(4096, FILE[4096:])
        self.assertIsNone(self.intake.file(RUN), 'a file with a hole in it is not a whole one')
        self.assertEqual(self.intake.state(RUN).received, 4096)


VIDEO = 'NCpd1aaZvQ0'


class ReadyTest(IntakeTest):
    """A sample kept on the server, given to a run as its file: at once, with no byte of it copied, and never lost to it."""

    def setUp(self) -> None:
        super().setUp()
        self.now = 500.0
        self.folder = self.home / 'intake' / RUN
        self.intake = self.service()
        self.sample = self.home / 'ready' / VIDEO / 'file'
        self.sample.parent.mkdir(parents=True)
        self.sample.write_bytes(FILE)

    def service(self) -> Intake:
        return Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: work(), clock=lambda: self.now)

    def refused(self, run_id: object, video_id: object) -> str:
        with self.assertRaises(Refused) as caught:
            self.intake.take_ready(run_id, video_id)
        return caught.exception.code

    def test_the_sample_is_the_runs_whole_file_at_once_and_the_same_bytes_on_the_disk(self) -> None:
        self.assertIs(self.intake.take_ready(RUN, VIDEO), True)
        self.assertTrue(os.path.samefile(self.intake.file(RUN), self.sample), 'one file under two names, never a copy')
        state = self.intake.state(RUN)
        self.assertEqual((state.received, state.total, state.complete), (len(FILE), len(FILE), True))
        self.assertEqual(self.woken.calls, [], 'nobody waits for it yet')
        self.intake.wait(RUN, WAIT)
        self.assertEqual(self.woken.calls, [(WAIT, {'runId': RUN, 'step': 'file', 'outcome': 'done', 'ended': False,
                                                    'findings': {'bytes': len(FILE)}})])
        self.assertEqual(self.intake.patience(RUN), ('whole', 0.0))

    def test_a_disk_with_no_room_for_a_copy_still_gives_it(self) -> None:
        self.free = 0
        self.assertIs(self.intake.take_ready(RUN, VIDEO), True)

    def test_an_id_that_is_no_run_is_refused_and_so_is_a_sample_that_is_not_here(self) -> None:
        for run_id in ('../x', '', 'a' * 65, None, 42):
            self.assertEqual(self.refused(run_id, VIDEO), 'bad-request', run_id)
        (self.home / 'ready' / 'aaaaaaaaaaa').mkdir()
        (self.home / 'ready' / 'bbbbbbbbbbb' / 'file').mkdir(parents=True)
        for video_id in ('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', f'{VIDEO}/../{VIDEO}', '../intake/x', '', VIDEO + '\n', VIDEO + 'x', None, 42,
                         [VIDEO], {}):
            self.assertEqual(self.refused(RUN, video_id), 'no-sample', video_id)
        self.assertFalse((self.home / 'intake').exists(), 'and nothing is made for either')

    def test_a_run_that_has_its_whole_file_keeps_it(self) -> None:
        sent = bytes(reversed(FILE))
        self.send(0, sent)
        before = (self.folder / 'about.json').read_bytes()
        self.assertIs(self.intake.take_ready(RUN, VIDEO), False)
        self.assertEqual((self.intake.file(RUN).read_bytes(), (self.folder / 'about.json').read_bytes()), (sent, before))

    def test_a_link_the_system_refuses_is_said_as_no_sample_and_leaves_no_file(self) -> None:
        with mock.patch.object(intake_module.os, 'link', side_effect=PermissionError('protected_hardlinks')):
            self.assertEqual(self.refused(RUN, VIDEO), 'no-sample')
        self.assertEqual((self.intake.file(RUN), self.intake.state(RUN)), (None, None))
        self.assertIs(self.intake.take_ready(RUN, VIDEO), True, 'and it is given once the system allows it')

    def test_one_whose_record_was_not_kept_is_told_whole_when_it_is_asked_for_again(self) -> None:
        with mock.patch.object(Intake, '_keep', side_effect=OSError('the disk is full')), self.assertRaises(OSError):
            self.intake.take_ready(RUN, VIDEO)
        self.intake.take_ready(RUN, VIDEO)
        self.assertTrue(self.intake.state(RUN).complete)
        self.intake.wait(RUN, WAIT)
        self.assertEqual(len(self.woken.calls), 1)

    def test_it_takes_the_place_of_a_file_begun_and_never_finished(self) -> None:
        self.send(0, b'x' * 100, total=50_000)
        self.now = 900.0
        self.assertIs(self.intake.take_ready(RUN, VIDEO), True)
        kept = json.loads((self.folder / 'about.json').read_text(encoding='utf-8'))
        self.assertEqual({name: kept[name] for name in ('received', 'total', 'startedAt', 'lastByteAt')},
                         {'received': len(FILE), 'total': len(FILE), 'startedAt': 500.0, 'lastByteAt': 900.0})
        self.assertEqual(self.intake.file(RUN).read_bytes(), FILE)

    def test_asked_for_twice_at_once_it_is_given_once(self) -> None:
        start, answers = threading.Barrier(2), []

        def take() -> None:
            start.wait(5)
            answers.append(self.intake.take_ready(RUN, VIDEO))

        threads = [threading.Thread(target=take) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
        self.assertEqual(sorted(answers), [False, True])
        self.assertTrue(self.intake.state(RUN).complete)

    def test_a_stretch_sent_to_a_run_that_has_it_changes_nothing_of_the_sample(self) -> None:
        self.intake.take_ready(RUN, VIDEO)
        with self.assertRaises(Refused) as caught:
            self.send(0, b'\0' * 4096)
        self.assertEqual(caught.exception.code, 'conflict')
        self.assertEqual(self.sample.read_bytes(), FILE)

    def test_the_sample_outlives_the_run_the_cleaning_and_a_restart(self) -> None:
        self.intake.take_ready(RUN, VIDEO)
        self.intake.let_go(RUN)
        self.assertFalse(self.folder.exists())
        self.assertEqual(self.sample.read_bytes(), FILE, 'a run that ends, however it ends, lets go of its own name for it')
        self.intake.take_ready(RUN, VIDEO)
        self.now += 10 * intake_module.UNFINISHED_SECONDS
        self.assertEqual(self.intake.forget_old(), 0)
        self.assertEqual(self.sample.read_bytes(), FILE)
        self.assertEqual(self.service().recover(ended=lambda run_id: True), 0)
        self.assertFalse(self.folder.exists())
        self.assertEqual(self.sample.read_bytes(), FILE)


class RecoverTest(IntakeTest):
    """A restart with whole files whose waits were never woken, and with those of runs it cut short."""

    def whole(self, *run_ids: str) -> None:
        silent = Intake(self.home, self.woken, room=lambda _path: self.free, wake_later=lambda work: None)
        for run in run_ids:
            silent.wait(run, f'https://engine.example/webhook-waiting/{run}?signature=abc')
            for offset in range(0, len(FILE), 4096):
                data = FILE[offset:offset + 4096]
                silent.receive(run, offset, len(FILE), io.BytesIO(data).read, len(data))
            about = self.home / 'intake' / run / 'about.json'
            about.write_text(json.dumps({**json.loads(about.read_text(encoding='utf-8')), 'woken': False}), encoding='utf-8')

    def woken_runs(self) -> list[str]:
        return sorted(body['runId'] for _, body in self.woken.calls)

    def test_the_file_of_a_run_known_to_have_ended_wakes_nobody_and_the_others_do(self) -> None:
        self.whole('1385', '1386', '1387')
        asked: list[str] = []

        def ended(run_id: str) -> bool:
            asked.append(run_id)
            return run_id == '1386'

        self.assertEqual(self.intake.recover(ended=ended), 2)
        self.assertEqual((sorted(asked), self.woken_runs()), (['1385', '1386', '1387'], ['1385', '1387']))
        self.assertEqual(self.intake.recover(ended=ended), 0, 'and it is not kept for the next restart to wake')

    def test_the_whole_file_of_a_run_that_has_ended_goes_and_that_of_one_that_has_not_stays(self) -> None:
        self.whole('1385', '1386', '1387', '1388')
        for run, change in (('1385', {'woken': True}), ('1388', {'resumeUrl': None})):  # cut short at work, and never waited for
            about = self.home / 'intake' / run / 'about.json'
            about.write_text(json.dumps({**json.loads(about.read_text(encoding='utf-8')), **change}), encoding='utf-8')
        self.send(0, FILE[:4096], run='1389')
        self.assertEqual(self.intake.recover(ended=lambda run_id: run_id != '1387'), 1)
        self.assertEqual(sorted(folder.name for folder in (self.home / 'intake').iterdir()), ['1387', '1389'])
        self.assertEqual((self.intake.file('1387').read_bytes(), self.woken_runs()), (FILE, ['1387']))

    def test_with_nothing_said_of_any_run_no_file_goes(self) -> None:
        self.whole('1385')
        self.intake.recover()
        self.assertIsNotNone(self.intake.file('1385'))

    def test_with_nothing_said_of_any_run_every_whole_file_wakes_its_wait(self) -> None:
        self.whole('1385', '1386')
        self.assertEqual(self.intake.recover(), 2)
        self.assertEqual(self.woken_runs(), ['1385', '1386'])

    def test_only_the_wakes_made_are_counted(self) -> None:
        self.whole('1385', '1386')
        self.intake.wait('1387', WAIT)  # nothing of its file has come

        def ended(run_id: str) -> bool:
            if run_id == '1385':
                self.intake.let_go('1385')  # it went between being found and being woken
            return False

        self.assertEqual(self.intake.recover(ended=ended), 1)
        self.assertEqual(self.woken_runs(), ['1386'])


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
