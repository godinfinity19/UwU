"""A copy that cannot be written, or is stopped, leaves neither the key nor a half copy: as test_engine_copies.py (as root)."""
import fcntl
import os
import pathlib
import signal
import subprocess
import sys
import tempfile
import time
import unittest

COPIES = pathlib.Path(__file__).resolve().parent.parent / 'copies.py'
RUN = pathlib.Path('/run')
DOCKER = r'''#!/bin/sh
case "$1 $2" in
  "exec test-db-1") eval "$THE_DATABASE" ;;
  "volume inspect") echo "$FAKE/volume" ;;
  *) exit 1 ;;
esac
'''
# more than the pipes between the commands hold, so that one whose reader has gone has to be told
A_LOT = 'exec head -c 20000000 /dev/urandom'
FULL_DISK = '#!/bin/sh\necho "gpg: writing failed: No space left on device" >&2\nexit 2\n'


def rooms():
    """The folders in memory a run keeps its key in."""
    return {one.name for one in RUN.glob('uwu-copies.*') if one.is_dir()}


class StoppedCopies(unittest.TestCase):
    def setUp(self):
        kept = tempfile.TemporaryDirectory()
        self.addCleanup(kept.cleanup)
        self.at = pathlib.Path(kept.name)
        self.copies = self.at / 'copies'
        (self.at / 'volume').mkdir()
        self.program('docker', DOCKER)
        self.before = rooms()

    def program(self, name, text):
        (self.at / 'bin').mkdir(exist_ok=True)
        (self.at / 'bin' / name).write_text(text, encoding='utf-8')
        (self.at / 'bin' / name).chmod(0o755)

    def start(self, *asked, database='printf the-database'):
        running = subprocess.Popen([sys.executable, '-I', str(COPIES), *asked], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env={
            'PATH': f"{self.at / 'bin'}:{os.environ['PATH']}", 'FAKE': str(self.at), 'THE_DATABASE': database, 'UWU_STACK': 'test',
            'UWU_COPIES': str(self.copies), 'BACKUP_KEY': 'made-up', 'COPIED_ENGINES': ''})
        self.addCleanup(running.kill)
        return running

    def ended(self, running):
        out, err = running.communicate(timeout=30)
        return running.returncode, out + err

    def nothing_is_left(self):
        self.assertEqual(rooms() - self.before, set())
        self.assertEqual(list(self.copies.iterdir()), [])

    def test_one_that_cannot_be_written_ends_at_once_with_the_reason_of_the_one_that_writes(self):
        self.program('gpg', FULL_DISK)
        code, said = self.ended(self.start('take', database=A_LOT))
        self.assertEqual(code, 1, said)
        self.assertIn('gpg failed: gpg: writing failed: No space left on device', said)
        self.nothing_is_left()

    def test_no_command_is_left_waiting_on_one_that_stopped_reading(self):
        self.program('gpg', '#!/bin/sh\nexit 0\n')
        code, said = self.ended(self.start('take', database=A_LOT))
        self.assertEqual(code, 1, said)
        self.nothing_is_left()

    def test_one_stopped_half_way_takes_its_key_and_its_half_away(self):
        running = self.start('take', database='printf half; echo $$ > "$FAKE/source"; exec sleep 30')
        deadline = time.monotonic() + 20
        while not (self.at / 'source').exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        time.sleep(0.5)
        running.send_signal(signal.SIGTERM)
        code, said = self.ended(running)
        self.assertNotEqual(code, 0, said)
        self.nothing_is_left()
        # and nothing it started goes on writing into what was taken away
        source = (self.at / 'source').read_text(encoding='ascii').strip()
        time.sleep(0.5)
        self.assertFalse(pathlib.Path('/proc', source).exists())

    def test_what_a_killed_run_left_is_cleared_by_the_next_and_no_copy_with_it(self):
        room = pathlib.Path(tempfile.mkdtemp(prefix='uwu-copies.', dir=RUN))
        (room / 'key').write_text('made-up', encoding='ascii')
        whole, half = self.copies / '20200101T000000Z', self.copies / '20200102T000000Z'
        for one in (whole, half, self.copies / 'uwu-engines.old', self.copies / 'uwu-return.old', self.copies / 'kept-by-hand'):
            one.mkdir(parents=True)
            (one / 'database.tar.gz.gpg').write_bytes(b'x')
        (whole / 'SHA256SUMS').write_text('', encoding='ascii')
        code, said = self.ended(self.start('take'))
        self.assertEqual(code, 0, said)
        self.assertFalse(room.exists())
        left = sorted(one.name for one in self.copies.iterdir())
        self.assertEqual(left[0], whole.name)
        self.assertEqual(left[2:], ['kept-by-hand'])
        self.assertNotIn(half.name, left)

    def test_one_that_waits_its_turn_holds_no_key_yet_for_the_run_at_work_to_clear(self):
        with open(RUN / 'uwu-copies.lock', 'w', encoding='ascii') as at_work:
            fcntl.flock(at_work, fcntl.LOCK_EX)
            running = self.start('take')
            time.sleep(1)
            self.assertEqual(rooms() - self.before, set())
        code, said = self.ended(running)
        self.assertEqual(code, 0, said)


if __name__ == '__main__':
    unittest.main()
