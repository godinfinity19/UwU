"""The voice cleaner's own service: a sound left in its folder comes back cleaned, or marked failed, and
nothing else in the folder is ever run. The tool is stood in for by a small script: the real one is another's
program, and it runs only in the cleaner's container."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from uwu_media import cleaner

STAND_IN = '''
import shutil, sys
from pathlib import Path
args = sys.argv[1:]
out, job = Path(args[args.index('-o') + 1]), Path(args[-1])
(out.parent / 'asked.txt').write_text(' '.join(args[:-3]))
if job.read_bytes() == b'breaks the tool':
    sys.exit(3)
if job.read_bytes() != b'writes nothing':
    shutil.copyfile(job, out / job.name)
'''


class Folder(unittest.TestCase):
    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.folder = Path(held.name)
        script = self.folder / '.tool.py'
        script.write_text(STAND_IN, encoding='utf-8')
        self.tool = [sys.executable, str(script)]

    def leave(self, name: str, sound: bytes = b'a section of sound') -> Path:
        job = self.folder / name
        job.write_bytes(sound)
        return job


class CleanOneTest(Folder):
    def test_a_sound_comes_back_cleaned_and_its_job_is_gone(self) -> None:
        job = self.leave('41-2.wav')
        self.assertTrue(cleaner.clean_one(job, self.tool))
        self.assertEqual((self.folder / '41-2.clean.wav').read_bytes(), b'a section of sound')
        self.assertFalse(job.exists())
        self.assertFalse((self.folder / '41-2.failed').exists())
        self.assertEqual([entry.name for entry in self.folder.iterdir() if entry.is_dir()], [], 'its working folder went with it')

    def test_the_tool_is_told_to_keep_the_clock_and_how_far_to_turn_the_rest_down(self) -> None:
        cleaner.clean_one(self.leave('41-1.wav'), self.tool)
        self.assertEqual((self.folder / 'asked.txt').read_text(), f'--compensate-delay --atten-lim-db {cleaner.ATTENUATION_DB}')

    def test_a_tool_that_fails_or_writes_nothing_leaves_the_failure_marker(self) -> None:
        for sound in (b'breaks the tool', b'writes nothing'):
            with self.subTest(sound=sound):
                job = self.leave('41-3.wav', sound)
                self.assertFalse(cleaner.clean_one(job, self.tool))
                self.assertTrue((self.folder / '41-3.failed').exists())
                self.assertFalse((self.folder / '41-3.clean.wav').exists())
                self.assertFalse(job.exists())
                (self.folder / '41-3.failed').unlink()

    def test_a_tool_that_is_not_there_fails_the_job_and_nothing_else(self) -> None:
        job = self.leave('41-4.wav')
        self.assertFalse(cleaner.clean_one(job, [str(self.folder / 'no-such-tool')]))
        self.assertTrue((self.folder / '41-4.failed').exists())

    def test_a_leftover_of_an_earlier_try_does_not_stop_the_job(self) -> None:
        (self.folder / '.41-6.out').write_bytes(b'what a try that was cut short left behind')
        self.assertTrue(cleaner.clean_one(self.leave('41-6.wav'), self.tool))
        self.assertEqual((self.folder / '41-6.clean.wav').read_bytes(), b'a section of sound')

    def test_a_tool_past_its_time_is_stopped_and_the_job_fails(self) -> None:
        slow = self.folder / '.slow.py'
        slow.write_text('import time\ntime.sleep(30)\n', encoding='utf-8')
        began = time.monotonic()
        self.assertFalse(cleaner.clean_one(self.leave('41-5.wav'), [sys.executable, str(slow)], timeout=0.5))
        self.assertLess(time.monotonic() - began, 10)
        self.assertTrue((self.folder / '41-5.failed').exists())


class WaitingTest(Folder):
    def test_only_a_whole_sound_named_as_a_job_is_a_job(self) -> None:
        for name in ('41-1.wav', 'run_7-2.wav'):
            self.leave(name)
        for other in ('41-1.clean.wav', '41-2.wav.part', '.hidden.wav', '41-3.failed', 'notes.txt', '41 4.wav', 'x' * 81 + '.wav'):
            self.leave(other)
        (self.folder / 'folder.wav').mkdir()
        self.assertEqual(sorted(job.name for job in cleaner.waiting(self.folder)), ['41-1.wav', 'run_7-2.wav'])

    @unittest.skipUnless(hasattr(os, 'symlink') and os.name != 'nt', 'links are made freely only off Windows')
    def test_a_link_is_never_a_job(self) -> None:
        elsewhere = self.leave('.elsewhere')
        os.symlink(elsewhere, self.folder / '41-9.wav')
        self.assertEqual(cleaner.waiting(self.folder), [])

    def test_a_folder_that_is_not_there_holds_no_job(self) -> None:
        self.assertEqual(cleaner.waiting(self.folder / 'gone'), [])

    def test_jobs_given_up_while_the_folder_is_read_are_not_a_failure(self) -> None:
        """A run that ends takes its waiting sounds back (`voice.Jobs.forget`) whenever it ends: between the
        folder being listed and a job being looked at, too."""
        stop = threading.Event()

        def come_and_go() -> None:
            while not stop.is_set():
                jobs = [self.leave(f'77-{n}.wav', b'x') for n in range(40)]
                for job in jobs:
                    job.unlink(missing_ok=True)

        runs = threading.Thread(target=come_and_go, daemon=True)
        runs.start()
        try:
            until = time.monotonic() + 3
            while time.monotonic() < until:
                for job in cleaner.waiting(self.folder):
                    self.assertTrue(cleaner.JOB.fullmatch(job.name))
        finally:
            stop.set()
            runs.join(timeout=10)


class SweepTest(Folder):
    def test_what_nobody_collected_goes_after_its_hour_and_the_alive_mark_never_does(self) -> None:
        old, fresh, alive = self.leave('41-1.clean.wav'), self.leave('41-2.clean.wav'), self.leave(cleaner.ALIVE, b'')
        long_ago = time.time() - cleaner.STALE_SECONDS - 5
        os.utime(old, (long_ago, long_ago))
        os.utime(alive, (long_ago, long_ago))
        gone = cleaner.sweep(self.folder, time.time())
        self.assertFalse(old.exists())
        self.assertTrue(fresh.exists() and alive.exists())
        self.assertGreaterEqual(gone, 1)


MEDIA = Path(__file__).resolve().parents[1]
SERVE = 'import sys; from pathlib import Path; from uwu_media import cleaner; cleaner.serve(Path(sys.argv[1]), sys.argv[2:], 2)'


class ServeTest(Folder):
    def test_it_says_it_is_alive_and_works_the_jobs_that_arrive(self) -> None:
        # its own process, as in its container, stopped when the test ends: a thread running `serve` polled on under
        # every later test in the process, and a test that patched time.sleep heard it (ME-233)
        served = subprocess.Popen([sys.executable, '-c', SERVE, str(self.folder), *self.tool], cwd=MEDIA, stdout=subprocess.DEVNULL)
        self.addCleanup(served.wait, 10)
        self.addCleanup(served.kill)
        self.leave('41-1.wav')
        self.leave('41-2.wav')
        until = time.monotonic() + 15
        wanted = [self.folder / '41-1.clean.wav', self.folder / '41-2.clean.wav', self.folder / cleaner.ALIVE]
        while time.monotonic() < until and not all(path.exists() for path in wanted):
            time.sleep(0.05)
        self.assertTrue(all(path.exists() for path in wanted), [path.name for path in self.folder.iterdir()])


if __name__ == '__main__':
    unittest.main()
