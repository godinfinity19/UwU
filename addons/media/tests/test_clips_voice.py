"""A section's cleaned voice: handed to the cleaner through their shared folder, and taken back only when it is
the same sound on the same clock."""
from __future__ import annotations

import os
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path

from uwu_media import cleaner
from uwu_media.clips import voice
from uwu_media.runs import Failed

try:
    import numpy
except ImportError:  # the service's core is tested where numpy is not installed
    numpy = None

RATE = voice.RATE


def write(path: Path, sound, *, rate: int = RATE, channels: int = 1) -> Path:
    with wave.open(str(path), 'wb') as writer:
        writer.setnchannels(channels)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes((numpy.clip(sound, -1.0, 1.0) * 32767.0).round().astype(numpy.int16).tobytes())
    return path


def speech(seconds: float = 3.0):
    """Something as busy as a voice and the same every time: a filter's delay shows in it to the sample."""
    return (numpy.random.default_rng(7).standard_normal(int(seconds * RATE)) * 0.2).astype(numpy.float32)


class Folder(unittest.TestCase):
    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.folder = Path(held.name)


class WaitTest(unittest.TestCase):
    def test_sounds_left_together_are_waited_for_twice_as_long_as_the_cleaner_takes_them_one_by_one(self) -> None:
        # three sections of a minute and a half, what every run left before ADR-165: the wait every run had
        self.assertEqual(voice.wait_for(3 * 90.0), voice.WAIT_SECONDS)
        # five clips of three minutes are 900 s of sound. The cleaner takes about 0.4 s for a second of it
        # (`cleaner.py`: a 100 s section in about 40 s), one sound at a time, so the last comes back after 360 s
        self.assertEqual(voice.wait_for(5 * 180.0), 720.0)
        self.assertEqual(voice.wait_for(0.0), voice.WAIT_SECONDS, 'a run with no voice to clean waits no differently')


@unittest.skipUnless(numpy is not None, 'numpy is not installed here')
class LagTest(unittest.TestCase):
    def test_a_sound_that_runs_behind_or_ahead_is_measured_to_the_sample(self) -> None:
        sound = speech()
        self.assertEqual(voice.lag(sound, sound), 0)
        self.assertEqual(voice.lag(sound, numpy.concatenate([numpy.zeros(37, dtype=numpy.float32), sound])), 37)
        self.assertEqual(voice.lag(sound, sound[12:]), -12)

    def test_nothing_to_compare_is_refused(self) -> None:
        with self.assertRaises(Failed) as refused:
            voice.lag(numpy.zeros(1, dtype=numpy.float32), numpy.zeros(1, dtype=numpy.float32))
        self.assertEqual(refused.exception.code, 'voice-off')


@unittest.skipUnless(numpy is not None, 'numpy is not installed here')
class AcceptTest(Folder):
    def refused(self, cleaned, **how) -> str:
        noisy = write(self.folder / 'noisy.wav', speech())
        with self.assertRaises(Failed) as refused:
            voice.accept(noisy, write(self.folder / 'cleaned.wav', cleaned, **how), self.folder / 'voice.wav')
        self.assertFalse((self.folder / 'voice.wav').exists(), 'a voice that is refused is never written')
        return refused.exception.code

    def test_a_cleaned_voice_on_its_sources_clock_is_taken_at_its_sources_length(self) -> None:
        sound = speech()
        noisy = write(self.folder / 'noisy.wav', sound)
        cleaned = write(self.folder / 'cleaned.wav', sound[:-1440] * 0.5)  # the tool drops its last hundredths of a second
        voice.accept(noisy, cleaned, self.folder / 'voice.wav')
        taken = voice.samples(self.folder / 'voice.wav')
        self.assertEqual(len(taken), len(sound))
        self.assertEqual(voice.lag(sound, taken), 0)
        self.assertEqual(float(numpy.abs(taken[-1440:]).max()), 0.0, 'what the tool dropped is silence, not a shorter sound')

    def test_a_voice_one_sample_off_the_picture_is_not_used(self) -> None:
        self.assertEqual(self.refused(numpy.concatenate([numpy.zeros(1, dtype=numpy.float32), speech()[:-1]])), 'voice-off')

    def test_a_voice_longer_or_much_shorter_than_its_source_is_not_used(self) -> None:
        self.assertEqual(self.refused(numpy.concatenate([speech(), numpy.zeros(10, dtype=numpy.float32)])), 'voice-off')
        self.assertEqual(self.refused(speech()[:-(voice.MOST_MISSING + 1)]), 'voice-off')

    def test_a_file_that_is_not_one_48khz_channel_is_not_used(self) -> None:
        self.assertEqual(self.refused(speech(), rate=44100), 'voice-off')
        self.assertEqual(self.refused(numpy.repeat(speech(), 2), channels=2), 'voice-off')
        noisy = write(self.folder / 'noisy.wav', speech())
        (self.folder / 'broken.wav').write_bytes(b'not a sound at all')
        with self.assertRaises(Failed):
            voice.accept(noisy, self.folder / 'broken.wav', self.folder / 'voice.wav')


class JobsTest(Folder):
    def alive(self, seconds_ago: float = 0.0) -> None:
        mark = self.folder / cleaner.ALIVE
        mark.touch()
        said = time.time() - seconds_ago
        os.utime(mark, (said, said))

    def test_a_folder_with_no_cleaner_behind_it_is_not_open(self) -> None:
        jobs = voice.Jobs(self.folder)
        self.assertFalse(jobs.open(), 'no cleaner ever said it was alive here')
        self.alive(seconds_ago=cleaner.ALIVE_FOR_SECONDS + 5)
        self.assertFalse(jobs.open(), 'the cleaner said so too long ago: it has stopped')
        self.alive()
        self.assertTrue(jobs.open())
        self.assertFalse(voice.Jobs(self.folder / 'gone').open())

    def section_sound(self, sound: bytes) -> Path:
        """A clip's sound in its own working folder: the shared folder holds nothing but what is left for the cleaner."""
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        noisy = Path(held.name) / 'noisy.wav'
        noisy.write_bytes(sound)
        return noisy

    def test_a_sound_is_left_whole_under_its_name_and_only_when_a_cleaner_is_there(self) -> None:
        noisy = self.section_sound(b'the section sound')
        jobs = voice.Jobs(self.folder)
        self.assertFalse(jobs.ask('41-1', noisy))
        self.assertEqual(cleaner.waiting(self.folder), [])
        self.alive()
        self.assertTrue(jobs.ask('41-1', noisy))
        self.assertEqual([job.name for job in cleaner.waiting(self.folder)], ['41-1.wav'])
        self.assertEqual((self.folder / '41-1.wav').read_bytes(), b'the section sound')
        self.assertFalse((self.folder / '41-1.wav.part').exists())

    def test_a_name_that_is_not_a_run_and_a_clip_is_never_left(self) -> None:
        noisy = self.section_sound(b'x')
        self.alive()
        jobs = voice.Jobs(self.folder)
        for name in ('../41-1', '41 1', '', 'a.b', 'x' * 81):
            self.assertFalse(jobs.ask(name, noisy), name)
        self.assertEqual(cleaner.waiting(self.folder), [])

    def asked(self, *names: str, sound: bytes = b'the section sound') -> voice.Jobs:
        """A cleaner that is there, and these sounds left with it."""
        self.alive()
        jobs, noisy = voice.Jobs(self.folder), self.section_sound(sound)
        for name in names:
            self.assertTrue(jobs.ask(name, noisy))
        return jobs

    def test_the_cleaned_sound_is_collected_when_it_arrives(self) -> None:
        jobs, target = self.asked('41-1'), self.folder / 'collected.wav'

        def answer() -> None:
            time.sleep(0.3)
            (self.folder / '41-1.clean.wav').write_bytes(b'cleaned')

        threading.Thread(target=answer, daemon=True).start()
        self.assertTrue(jobs.collect('41-1', target, timeout=10))
        self.assertEqual(target.read_bytes(), b'cleaned')

    def test_a_failed_job_a_late_one_and_a_cleaner_that_went_away_are_not_waited_for(self) -> None:
        jobs, target = self.asked('41-1', '41-2', '41-3'), self.folder / 'collected.wav'
        (self.folder / '41-1.failed').touch()
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-1', target, timeout=30))
        self.assertFalse(jobs.collect('41-2', target, timeout=0.6), 'no answer in time')
        self.alive(seconds_ago=cleaner.ALIVE_FOR_SECONDS + 5)
        self.assertFalse(jobs.collect('41-3', target, timeout=30), 'the cleaner stopped saying it was alive')
        self.assertLess(time.monotonic() - began, 10)
        self.assertFalse(target.exists())

    def test_a_wait_is_given_up_the_moment_it_is_told_the_run_has_ended(self) -> None:
        jobs, target, ended = self.asked('41-1', '41-2'), self.folder / 'collected.wav', threading.Event()
        threading.Timer(0.3, ended.set).start()
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-1', target, timeout=60, stop=ended))
        self.assertLess(time.monotonic() - began, 5)
        # a voice that is already there is still taken: being told to stop ends the waiting, not the collecting
        (self.folder / '41-2.clean.wav').write_bytes(b'cleaned')
        self.assertTrue(jobs.collect('41-2', target, timeout=60, stop=ended))

    def test_an_answer_is_waited_for_from_when_its_sound_was_left_not_from_when_it_is_asked_after(self) -> None:
        """Three clips' sounds are left together and collected one after another: a cleaner that answers none
        of them costs the run one wait, not three."""
        jobs, target = self.asked('41-1', '41-2'), self.folder / 'collected.wav'
        self.assertFalse(jobs.collect('41-1', target, timeout=1.0))
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-2', target, timeout=1.0))
        self.assertLess(time.monotonic() - began, 0.5, 'its second had already passed while the first was waited for')

    def test_nothing_is_taken_under_a_name_no_sound_was_left_under(self) -> None:
        jobs, target = self.asked('41-1'), self.folder / 'collected.wav'
        (self.folder / '41-7.clean.wav').write_bytes(b'an answer to nothing this service asked')
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-7', target, timeout=30))
        self.assertLess(time.monotonic() - began, 5)
        self.assertFalse(target.exists())
        jobs.forget('41-1')
        (self.folder / '41-1.clean.wav').write_bytes(b'cleaned')
        self.assertFalse(jobs.collect('41-1', target, timeout=30), 'a job that was forgotten is no longer waited for')

    def test_an_answer_is_taken_only_when_it_is_no_larger_than_the_sound_it_answers(self) -> None:
        """The cleaner runs another's program. Its answer is a sound the length of the one it was given, so that
        is the most this service reads from it: never more, whatever was left in the folder."""
        sound = b's' * 1000
        jobs, target = self.asked('41-1', '41-2', '41-3', sound=sound), self.folder / 'collected.wav'
        (self.folder / '41-1.clean.wav').write_bytes(b'c' * (len(sound) + voice.HEADER_ROOM))
        self.assertTrue(jobs.collect('41-1', target, timeout=5), 'a header of its own is room it is given')
        self.assertEqual(target.stat().st_size, len(sound) + voice.HEADER_ROOM)
        target.unlink()
        (self.folder / '41-2.clean.wav').write_bytes(b'c' * (len(sound) + voice.HEADER_ROOM + 1))
        (self.folder / '41-3.clean.wav').write_bytes(b'')
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-2', target, timeout=30), 'one byte over')
        self.assertFalse(jobs.collect('41-3', target, timeout=30), 'nothing at all')
        self.assertLess(time.monotonic() - began, 5, 'an answer that is there and cannot be taken is not waited on')
        self.assertFalse(target.exists(), 'nothing of a refused answer is kept')

    def test_an_answer_that_is_a_folder_is_not_taken(self) -> None:
        jobs, target = self.asked('41-1'), self.folder / 'collected.wav'
        (self.folder / '41-1.clean.wav').mkdir()
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-1', target, timeout=30))
        self.assertLess(time.monotonic() - began, 5)
        self.assertFalse(target.exists())

    @unittest.skipUnless(hasattr(os, 'symlink') and os.name != 'nt', 'links are made freely only off Windows')
    def test_an_answer_that_is_a_link_to_another_file_is_not_taken(self) -> None:
        jobs, target = self.asked('41-1', '41-2'), self.folder / 'collected.wav'
        elsewhere = self.section_sound(b'a file of the service that is no sound of the cleaner')
        os.symlink(elsewhere, self.folder / '41-1.clean.wav')
        os.symlink(self.folder / 'nowhere', self.folder / '41-2.clean.wav')
        began = time.monotonic()
        self.assertFalse(jobs.collect('41-1', target, timeout=30))
        self.assertFalse(jobs.collect('41-2', target, timeout=30), 'a link to nothing is an answer that cannot be taken')
        self.assertLess(time.monotonic() - began, 5)
        self.assertFalse(target.exists())

    def test_forgetting_a_job_leaves_nothing_of_it(self) -> None:
        for suffix in ('.wav', '.wav.part', '.clean.wav', '.failed'):
            (self.folder / f'41-1{suffix}').write_bytes(b'x')
        (self.folder / '41-2.wav').write_bytes(b'another clip')
        voice.Jobs(self.folder).forget('41-1')
        self.assertEqual(sorted(entry.name for entry in self.folder.iterdir()), ['41-2.wav'])


if __name__ == '__main__':
    unittest.main()
