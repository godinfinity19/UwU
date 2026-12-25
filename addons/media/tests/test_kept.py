"""What ended runs may keep on the disk: a ceiling in bytes beside the count, a least age no size rule breaks,
and no new work once the disk is under its floor."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from collections import namedtuple
from pathlib import Path
from unittest import mock

from uwu_media import kept
from uwu_media import runs as runs_module
from uwu_media.kept import MIN_FREE_BYTES, Keeping
from uwu_media.reporting import EventLog
from uwu_media.runs import ENDED, OUT, Refused, Run, Runs
from tests.test_runs import Steps, ask

DAY = 86400.0
MB = 1024 * 1024
Disk = namedtuple('Disk', 'total used free')
PLENTY = Disk(1000 * 1024**3, 0, 500 * 1024**3)


class Home(unittest.TestCase):
    """A home with ended runs' folders in it."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.disk = PLENTY

    def service(self, ceiling: int | None = 25 * MB, min_days: float = 30) -> Runs:
        keeping = Keeping(ceiling, min_days * DAY)
        self.ended = threading.Semaphore(0)
        return Runs(self.home, {'steps': Steps()}, lambda run: EventLog(self.home).write(run.id, run.event()),
                    lambda run: self.ended.release(), keeping=keeping, disk=lambda home: self.disk)

    def folder(self, run_id: str, accepted_at: float, days_old: float = 60, mb: int = 10, ended: bool = True,
               key: str | None = None) -> Path:
        """A run's folder as an earlier service left it, `mb` of clips in its `out`, ended `days_old` days ago."""
        folder = self.home / 'runs' / run_id
        (folder / OUT).mkdir(parents=True)
        about = {'id': run_id, 'kind': 'steps', 'workflowId': 'wf-9', 'acceptedAt': accepted_at, **({'start': key} if key else {})}
        (folder / 'run.json').write_text(json.dumps(about), encoding='utf-8')
        with open(folder / OUT / 'clip-1.mp4', 'wb') as clip:
            clip.truncate(mb * MB)
        if ended:
            (folder / ENDED).touch()
            moment = time.time() - days_old * DAY
            os.utime(folder / ENDED, (moment, moment))
        return folder

    def kept(self) -> list[str]:
        return sorted(path.name for path in (self.home / 'runs').iterdir())

    def pruned(self, runs: Runs) -> str:
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            runs._prune()
        return said.getvalue()

class KeptTest(Home):
    def test_the_oldest_ended_runs_go_until_the_kept_bytes_are_under_the_ceiling(self) -> None:
        for n in range(1, 5):
            self.folder(str(n), float(n))
        said = self.pruned(self.service())
        self.assertEqual(self.kept(), ['3', '4'])
        self.assertEqual(said, '', 'the ceiling was met: nothing for an operator to do')

    def test_a_run_that_waits_or_works_is_neither_counted_nor_removed(self) -> None:
        self.folder('1', 1.0, mb=100, ended=False)
        self.folder('2', 2.0)
        self.folder('3', 3.0)
        self.pruned(self.service())
        self.assertEqual(self.kept(), ['1', '2', '3'])

    def test_the_newest_ended_run_stays_even_when_it_alone_is_over_the_ceiling(self) -> None:
        self.folder('1', 1.0)
        self.folder('2', 2.0, mb=100)
        self.pruned(self.service())
        self.assertEqual(self.kept(), ['2'])

    def test_a_run_younger_than_the_least_age_is_never_removed_for_size(self) -> None:
        self.folder('1', 1.0, days_old=29, mb=20)
        self.folder('2', 2.0, days_old=31, mb=20)
        self.folder('3', 3.0, days_old=1, mb=20)
        self.pruned(self.service())
        self.assertEqual(self.kept(), ['1', '3'], 'the young run stays, and the next one old enough goes')

    def test_a_ceiling_that_cannot_be_met_is_said_once_until_it_has_been_met_again(self) -> None:
        young = [self.folder(str(n), float(n), days_old=1, mb=20) for n in (1, 2)]
        runs = self.service()
        first, second = self.pruned(runs), self.pruned(runs)
        self.assertIn('UWU_KEPT_RUNS_MAX_GB', first)
        self.assertIn('UWU_KEPT_RUNS_MIN_DAYS', first)
        self.assertEqual((first.count('\n'), second), (1, ''))
        shutil.rmtree(young[0])
        self.assertEqual(self.pruned(runs), '')
        self.folder('3', 3.0, days_old=1, mb=20)
        self.assertNotEqual(self.pruned(runs), '', 'over again, so said again')

    def test_a_file_two_runs_share_is_counted_once(self) -> None:
        source = self.folder('1', 1.0, mb=20)
        burn = self.folder('2', 2.0, mb=0)
        os.unlink(burn / OUT / 'clip-1.mp4')
        os.link(source / OUT / 'clip-1.mp4', burn / OUT / 'clip-1.mp4')
        self.pruned(self.service())
        self.assertEqual(self.kept(), ['1', '2'])

    def test_removing_one_of_two_runs_that_share_a_file_frees_nothing_of_it(self) -> None:
        source = self.folder('1', 1.0, mb=20)
        burn = self.folder('2', 2.0, mb=0)
        os.unlink(burn / OUT / 'clip-1.mp4')
        os.link(source / OUT / 'clip-1.mp4', burn / OUT / 'clip-1.mp4')
        self.folder('3', 3.0, mb=10)
        self.pruned(self.service())
        self.assertEqual(self.kept(), ['3'], 'the shared 20 MB go only with the second of the two')

    def test_no_ceiling_of_its_own_means_a_quarter_of_the_disk(self) -> None:
        for n in range(1, 4):
            self.folder(str(n), float(n))
        self.disk = Disk(100 * MB, 0, 500 * 1024**3)
        self.pruned(self.service(ceiling=None))
        self.assertEqual(self.kept(), ['2', '3'])

    def test_a_key_and_the_memory_of_a_run_go_with_the_folder_its_size_removed(self) -> None:
        key = 'start-' + '7b0d' * 8
        self.folder('1', 1.0, key=key)
        self.folder('2', 2.0, mb=20)
        runs = self.service(ceiling=200 * MB)
        runs.recover()
        self.assertEqual(runs._starts.run_of(key), '1')
        runs._keeping = Keeping(25 * MB, 30 * DAY)
        runs._runs['1'] = Run('1', 'steps', 'wf-9', None, None, {}, None, 1.0, status='succeeded')  # type: ignore[arg-type]
        self.pruned(runs)
        self.assertEqual((self.kept(), runs._starts.run_of(key), runs.knows('1')), (['2'], key, False))

    def test_a_disk_under_its_floor_takes_no_new_run_and_says_no_room(self) -> None:
        self.disk = Disk(100 * 1024**3, 0, MIN_FREE_BYTES - 1)
        with self.assertRaises(Refused) as refused:
            self.service().accept(ask('41'))
        self.assertEqual((refused.exception.code, self.kept() if (self.home / 'runs').exists() else []), ('no-room', []))

    def test_a_disk_at_its_floor_takes_the_run_and_one_already_taken_is_still_answered_under_it(self) -> None:
        runs = self.service()
        self.disk = Disk(100 * 1024**3, 0, MIN_FREE_BYTES)
        self.assertTrue(runs.accept(ask('41'))[1])
        self.disk = Disk(100 * 1024**3, 0, 0)
        self.assertFalse(runs.accept(ask('41'))[1])

    def test_what_has_aged_out_is_removed_before_a_new_run_is_refused(self) -> None:
        self.folder('1', 1.0, mb=20)
        self.folder('2', 2.0, mb=20)
        runs = self.service()
        short, fine = Disk(100 * 1024**3, 0, 0), PLENTY
        runs._disk = lambda home: short if (self.home / 'runs' / '1').exists() else fine
        self.assertTrue(runs.accept(ask('41'))[1])
        self.assertEqual(self.kept(), ['2', '41'])

    def test_the_ceiling_holds_at_the_end_of_each_run(self) -> None:
        for n in range(1, 4):
            self.folder(str(n), float(n))
        runs = self.service()
        runs.start()
        runs.accept(ask('41'))
        self.assertTrue(self.ended.acquire(timeout=5))
        self.assertEqual(self.kept(), ['2', '3', '41'])


class LookTest(Home):
    """The dry look an operator takes before an install: one line, and nothing changed."""

    def look(self, *args: str) -> tuple[int, str]:
        said = io.StringIO()
        with contextlib.redirect_stdout(said), mock.patch.dict(os.environ, {}, clear=True), \
                mock.patch.object(kept.shutil, 'disk_usage', lambda home: self.disk):
            status = kept.main([str(self.home), *args])
        return status, said.getvalue()

    def everything(self) -> list[tuple[str, int, int]]:
        return sorted((str(path), path.stat().st_size, path.stat().st_mtime_ns) for path in self.home.rglob('*'))

    def test_one_line_says_what_is_kept_and_what_would_go_and_changes_nothing(self) -> None:
        source = self.folder('secret-name', 1.0, days_old=90, mb=1024)
        burn = self.folder('2', 2.0, mb=0)
        os.unlink(burn / OUT / 'clip-1.mp4')
        os.link(source / OUT / 'clip-1.mp4', burn / OUT / 'clip-1.mp4')
        self.folder('3', 3.0, days_old=40, mb=2048)
        self.folder('4', 4.0, mb=9000, ended=False)
        moment = time.mktime((2026, 3, 5, 12, 0, 0, 0, 0, 0))
        os.utime(source / ENDED, (moment, moment))
        before = self.everything()
        status, line = self.look('2')
        self.assertEqual(line, 'ended runs: 3, kept 3.0 GB (shared files once), biggest 2.0 GB, oldest ended 2026-03-05, '
                               'free 500.0 GB, ceiling 2.0 GB, would go now: 2 runs, 1.0 GB\n')
        self.assertEqual((status, self.everything()), (3, before))

    def test_nothing_to_go_ends_with_zero_and_so_does_a_home_with_no_runs_yet(self) -> None:
        self.assertEqual(self.look()[0], 0)
        self.assertIn('ended runs: 0, kept 0.0 GB', self.look()[1])
        self.folder('1', 1.0)
        status, line = self.look()
        self.assertEqual(status, 0)
        self.assertIn('ceiling 250.0 GB, would go now: 0 runs, 0.0 GB', line)

    def test_the_count_of_kept_runs_is_part_of_what_would_go(self) -> None:
        for n in range(1, 4):
            self.folder(str(n), float(n), days_old=0)
        with mock.patch.object(kept, 'MAX_REMEMBERED', 2):
            status, line = self.look()
        self.assertEqual(status, 3)
        self.assertIn('would go now: 1 runs', line)

    def test_the_settings_of_the_container_count_when_none_are_given(self) -> None:
        self.folder('1', 1.0, days_old=10, mb=2048)
        self.folder('2', 2.0, days_old=10, mb=1)
        said = io.StringIO()
        with contextlib.redirect_stdout(said), mock.patch.dict(os.environ, {'UWU_KEPT_RUNS_MAX_GB': '1', 'UWU_KEPT_RUNS_MIN_DAYS': '5'}):
            status = kept.main([str(self.home), '', ''])
        self.assertEqual(status, 3, said.getvalue())

    def test_a_home_or_a_number_it_cannot_read_is_not_taken_for_nothing_kept(self) -> None:
        for args in (('1.5',), ('', 'soon')):
            self.assertEqual(self.look(*args)[0], 2, args)
        (self.home / 'a-file').write_text('', encoding='utf-8')
        with contextlib.redirect_stdout(io.StringIO()):
            for home in ([str(self.home / 'absent')], [str(self.home / 'a-file')], []):
                self.assertEqual(kept.main(home), 2, home)

    def test_the_file_alone_runs_from_standard_input_as_in_a_container_of_an_older_service(self) -> None:
        self.folder('1', 1.0)
        done = subprocess.run([sys.executable, '-I', '-', str(self.home)], input=Path(kept.__file__).read_text(encoding='utf-8'),
                              capture_output=True, text=True, timeout=60, check=False)
        self.assertEqual((done.returncode, done.stderr), (0, ''))
        self.assertIn('ended runs: 1,', done.stdout)

    def test_what_the_look_names_is_what_the_service_then_removes(self) -> None:
        for n in range(1, 5):
            self.folder(str(n), float(n), mb=1000)
        _, line = self.look('2')
        self.pruned(self.service(ceiling=2 * 1024**3))
        self.assertIn('would go now: 2 runs, 2.0 GB', line)
        self.assertEqual(self.kept(), ['3', '4'])


if __name__ == '__main__':
    unittest.main()
