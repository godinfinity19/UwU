"""The server check: its plan from what was measured, ffmpeg's progress read right, and one real run of it."""

import json
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from uwu_media import ffmpeg
from uwu_media.kinds import check
from uwu_media.runs import Run, Runs, Work


class ReadingTest(unittest.TestCase):
    def test_ffmpegs_progress_lines_are_read_as_seconds_and_frames(self) -> None:
        self.assertEqual(ffmpeg.reading('out_time_us=4100000\n'), ('seconds', 4.1))
        self.assertEqual(ffmpeg.reading('out_time_ms=4100000'), ('seconds', 4.1))  # misnamed in ffmpeg: microseconds too
        self.assertEqual(ffmpeg.reading('frame=123'), ('frames', 123.0))

    def test_any_other_line_is_not_a_reading(self) -> None:
        for line in ('progress=continue', 'fps=29.8', 'out_time_us=N/A', 'frame=', 'speed=1.2x', ''):
            self.assertIsNone(ffmpeg.reading(line), line)


class PlanTest(unittest.TestCase):
    def test_an_unmeasured_server_gets_the_stock_expectations(self) -> None:
        self.assertEqual([(stage.id, stage.expected) for stage in check.plan({}, {})], [('tools', 2.0), ('space', 1.0), ('encode', 40.0), ('decode', 8.0), ('save', 1.0)])

    def test_a_measured_server_is_planned_by_its_own_speed(self) -> None:
        # 1350 frames: at 45 frames a second that is 30 s, and 4.5 s at 300
        planned = {stage.id: stage.expected for stage in check.plan({}, {'encodeFps': 45, 'decodeFps': 300})}
        self.assertEqual((planned['encode'], planned['decode']), (30.0, 4.5))

    def test_a_measurement_that_is_not_a_speed_is_ignored(self) -> None:
        planned = {stage.id: stage.expected for stage in check.plan({}, {'encodeFps': 0, 'decodeFps': 'fast'})}
        self.assertEqual((planned['encode'], planned['decode']), (40.0, 8.0))


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg is not installed here')
class RealCheckTest(unittest.TestCase):
    def test_ffmpeg_is_stopped_when_the_run_stops_listening_to_it(self) -> None:
        class Stopped(Exception):
            pass

        def listener(fraction: float) -> None:
            raise Stopped

        with tempfile.TemporaryDirectory() as folder:
            began = time.monotonic()
            # ten minutes of test card: left to itself this would take far longer than the test allows
            source = ['-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30', '-t', '600', '-c:v', 'libx264', '-preset', 'medium', '-y', str(Path(folder) / 'long.mp4')]
            with self.assertRaises(Stopped):
                ffmpeg.run(source, 600, listener, Path(folder) / 'ffmpeg.log', timeout=120)
            self.assertLess(time.monotonic() - began, 30, 'ffmpeg was stopped, not waited for')

    def test_a_check_measures_this_machine_and_leaves_its_figures_for_the_next_plan(self) -> None:
        said: list[float] = []
        really_at = Work.at

        def at(work: Work, fraction: float) -> None:
            said.append(fraction)
            really_at(work, fraction)

        short = (mock.patch.object(check, 'SAMPLE_SECONDS', 2), mock.patch.object(check, 'FRAMES', 60), mock.patch.object(Work, 'at', at))
        any_room = mock.patch.object(check, 'MIN_FREE_BYTES', 0)  # how full this machine's disk is says nothing of the check
        with tempfile.TemporaryDirectory() as folder, short[0], short[1], short[2], any_room:
            home = Path(folder)
            events: list[dict[str, object]] = []
            done = threading.Event()
            ended: list[Run] = []
            runs = Runs(home, {'check': check}, lambda run: events.append(run.event()), lambda run: (ended.append(run), done.set()))
            runs.start()
            runs.accept({'kind': 'check', 'run': {'id': '1', 'workflowId': 'wf'}})
            self.assertTrue(done.wait(120), 'the check did not end')

            run = ended[0]
            self.assertEqual((run.status, run.error), ('succeeded', None))
            self.assertGreater(run.result['encodeFps'], 0)
            self.assertGreater(run.result['decodeFps'], 0)
            self.assertEqual([stage['state'] for stage in events[-1]['progress']['stages']], ['done'] * 5)
            measured = json.loads((home / 'measured.json').read_text(encoding='utf-8'))
            self.assertEqual(measured['encodeFps'], run.result['encodeFps'])
            self.assertEqual(runs.measured()['decodeFps'], run.result['decodeFps'])
            self.assertFalse((home / 'runs' / '1' / 'sample.mp4').exists(), 'the sample is not left behind')
            self.assertTrue(said, 'the stages said how far they were')
            self.assertTrue(all(0 <= fraction <= 1 for fraction in said))
            self.assertGreaterEqual(max(said), 0.9, 'a stage reached its end by its own count')


if __name__ == '__main__':
    unittest.main()
