"""A hooks run: a stories run's stories again, each with its line burned in, read and handed out as stories."""

import json
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

from uwu_media.clips import media
from uwu_media.kinds import kinds
from uwu_media.kinds import hooks
from uwu_media.runs import ENDED, OUT, RESULT, Run, Runs

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
LINE = {'n': 1, 'hook': 'ساب شغله في يوم واحد', 'destination': 'التكملة في الستوري الجاية'}


def gray(path: Path, top: int, height: int) -> bytes:
    """One frame's band at one second, as gray levels, one byte a pixel."""
    return subprocess.run(['ffmpeg', '-v', 'error', '-ss', '1', '-i', str(path), '-frames:v', '1', '-vf', f'crop=1080:{height}:0:{top}',
                           '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True, check=True).stdout


def apart(a: bytes, b: bytes) -> float:
    return sum(abs(x - y) for x, y in zip(a, b)) / max(1, len(a))


class PlanTest(unittest.TestCase):
    def test_a_hooks_run_is_one_stage_expected_by_its_stories(self) -> None:
        stages = hooks.Hooks().plan({'of': 's1', 'lines': [LINE, {**LINE, 'n': 2}]}, {})
        self.assertEqual([stage.id for stage in stages], ['burn'])
        self.assertEqual(stages[0].expected, 2 * hooks.EXPECTED_PER_STORY)

    def test_a_run_read_back_after_a_restart_is_planned_with_nothing_asked(self) -> None:
        self.assertEqual([stage.id for stage in hooks.Hooks().plan({}, {})], ['burn'])

    def test_the_service_knows_the_kind(self) -> None:
        self.assertIn('hooks', kinds())


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class HooksRunTest(unittest.TestCase):
    """Two stories of two seconds, kept by an ended stories run, and hooks runs made of them."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._cards = tempfile.TemporaryDirectory()
        cls.card = Path(cls._cards.name) / 'card.mp4'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
                   '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', str(cls.card)])
        cls.small = Path(cls._cards.name) / 'small.mp4'
        media.run([*media.FFMPEG, '-i', str(cls.card), '-vf', 'scale=540:960', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'copy', str(cls.small)])

    @classmethod
    def tearDownClass(cls) -> None:
        cls._cards.cleanup()

    def setUp(self) -> None:
        self._home = tempfile.TemporaryDirectory()
        self.home = Path(self._home.name)

    def tearDown(self) -> None:
        self._home.cleanup()

    def stories_run(self, run_id: str = 's1', made: str = 'stories', ended: bool = True) -> Path:
        """An ended run's folder as a stories run leaves it: its result, its mark, and its stories in `out`."""
        folder = self.home / 'runs' / run_id
        (folder / OUT).mkdir(parents=True)
        clips = []
        for n in (1, 2):
            shutil.copy(self.card, folder / OUT / f'clip-{n}.mp4')
            shutil.copy(self.small, folder / OUT / f'clip-{n}-preview.mp4')
            media.run([*media.FFMPEG, '-i', str(self.card), '-frames:v', '1', str(folder / OUT / f'clip-{n}.jpg')])
            clips.append({'n': n, 'file': f'clip-{n}.mp4', 'poster': f'clip-{n}.jpg', 'preview': f'clip-{n}-preview.mp4', 'seconds': 2.0,
                          'bytes': (folder / OUT / f'clip-{n}.mp4').stat().st_size, 'from': 10.0 * n, 'to': 10.0 * n + 2, 'checks': ['too-short']})
        (folder / 'run.json').write_text(json.dumps({'id': run_id, 'kind': 'clips', 'workflowId': 'wf', 'acceptedAt': 1.0}), encoding='utf-8')
        (folder / RESULT).write_text(json.dumps({'format': made, 'clips': clips, 'dropped': [{'n': 3, 'stage': 'fetch', 'why': 'no-clock'}]}),
                                     encoding='utf-8')
        if ended:
            (folder / ENDED).touch()
        return folder

    def run_hooks(self, given: dict[str, object], run_id: str = 'h1') -> tuple[Run, Runs]:
        done, ended = threading.Event(), []
        runs = Runs(self.home, {'hooks': hooks.Hooks()}, lambda run: None, lambda run: (ended.append(run), done.set()))
        runs.start()
        runs.accept({'kind': 'hooks', 'run': {'id': run_id, 'workflowId': 'wf'}, 'input': given})
        self.assertTrue(done.wait(120), 'the hooks run did not end')
        return ended[0], runs

    def test_each_story_given_a_line_is_burned_and_handed_out_under_a_stories_runs_names(self) -> None:
        source = self.stories_run()
        run, runs = self.run_hooks({'of': 's1', 'lines': [LINE]})
        self.assertEqual((run.status, run.error), ('succeeded', None))
        self.assertEqual(run.result['format'], 'stories')
        self.assertEqual([clip['n'] for clip in run.result['clips']], [1, 2], 'every story of its source, the one with no line too')
        self.assertEqual(run.result['dropped'], [{'n': 3, 'stage': 'fetch', 'why': 'no-clock'}], 'and what its source dropped')
        burned = runs.finished_file('h1', 'clip-1.mp4')
        self.assertIsNotNone(burned)
        for name in ('clip-1-preview.mp4', 'clip-1.jpg', 'clip-2.mp4', 'clip-2-preview.mp4', 'clip-2.jpg'):
            self.assertIsNotNone(runs.finished_file('h1', name), name)
        first = run.result['clips'][0]
        self.assertEqual((first['seconds'], first['checks'], first['preview'], first['bytes']), (2.0, ['too-short'], 'clip-1-preview.mp4', burned.stat().st_size))
        # the line is in the picture of the story it was given to, under the captions' band, and nowhere above it
        self.assertGreater(apart(gray(source / OUT / 'clip-1.mp4', 1250, 60), gray(burned, 1250, 60)), 20)
        self.assertLess(apart(gray(source / OUT / 'clip-1.mp4', 300, 120), gray(burned, 300, 120)), 4)

    def test_a_story_given_no_line_is_kept_as_it_was(self) -> None:
        source = self.stories_run()
        _run, runs = self.run_hooks({'of': 's1', 'lines': [LINE]})
        kept = runs.finished_file('h1', 'clip-2.mp4')
        self.assertEqual(kept.read_bytes(), (source / OUT / 'clip-2.mp4').read_bytes())

    def test_the_plain_line_alone_is_burned_too(self) -> None:
        self.stories_run()
        run, _runs = self.run_hooks({'of': 's1', 'lines': [{'n': 2, 'hook': '', 'destination': 'الحلقة كاملة على القناة'}]})
        self.assertEqual(run.status, 'succeeded')

    def test_the_words_asked_are_not_kept_once_the_run_is_over(self) -> None:
        self.stories_run()
        run, _runs = self.run_hooks({'of': 's1', 'lines': [LINE]})
        self.assertEqual(run.given, {})
        kept = (self.home / 'runs' / 'h1' / RESULT).read_text(encoding='utf-8')
        self.assertNotIn(LINE['hook'], kept)
        self.assertNotIn(LINE['destination'], kept)

    def test_a_run_that_made_clips_is_never_burned(self) -> None:
        self.stories_run(made='clips')
        run, _runs = self.run_hooks({'of': 's1', 'lines': [LINE]})
        self.assertEqual((run.status, run.error), ('failed', 'burn: not-stories'))

    def test_a_run_this_server_no_longer_holds_or_has_not_ended_is_not_burned(self) -> None:
        run, _runs = self.run_hooks({'of': 'gone', 'lines': [LINE]})
        self.assertEqual(run.error, 'burn: source-gone')
        self.stories_run('s2', ended=False)
        run, _runs = self.run_hooks({'of': 's2', 'lines': [LINE]}, 'h2')
        self.assertEqual(run.error, 'burn: source-gone')

    def test_lines_that_cannot_be_read_burn_nothing(self) -> None:
        self.stories_run()
        for index, lines in enumerate(([{'n': 0, 'hook': 'x', 'destination': 'y'}], 'all', [{'n': 1, 'hook': 7, 'destination': 'y'}],
                                       [LINE, LINE], [{'n': 1, 'hook': 'x' * 500, 'destination': 'y'}])):
            run, _runs = self.run_hooks({'of': 's1', 'lines': lines}, f'bad{index}')
            self.assertEqual(run.error, 'burn: bad-lines', lines)
        run, _runs = self.run_hooks({'of': '../s1', 'lines': [LINE]}, 'bad-of')
        self.assertEqual(run.error, 'burn: bad-lines', 'a source named by a path is no source')


if __name__ == '__main__':
    unittest.main()
