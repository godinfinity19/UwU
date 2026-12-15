"""The look a clip gets before anyone sees it: what is measured, and the plain words for what is wrong."""

import json
import shutil
import tempfile
import threading
import time
import unittest
import unittest.mock
from pathlib import Path

from uwu_media.clips import inspect, media

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
FINE = {
    'width': 1080, 'height': 1920, 'fps': 30.0, 'duration': 61.27, 'megabytes': 55.2,
    'picture_seconds': 61.2, 'sound_seconds': 61.267, 'picture_minus_sound_seconds': -0.067,
    'loudness_lufs': -14.0, 'true_peak_dbfs': -1.3,
    'black_stretches': 0, 'black_seconds': 0.0, 'frozen_stretches': 0, 'frozen_seconds': 0.0,
}
"""A clip as the prototype's clips measured: about a minute, -14 LUFS, a peak of -1.3 dBFS, nothing black or frozen."""


class VerdictTest(unittest.TestCase):
    def test_a_clip_like_the_owners_has_nothing_wrong(self) -> None:
        self.assertEqual(inspect.verdict(FINE), [])

    def test_a_clip_without_sound_says_so_and_nothing_about_its_loudness(self) -> None:
        silent = {**FINE, 'sound_seconds': None, 'picture_minus_sound_seconds': None, 'loudness_lufs': None, 'true_peak_dbfs': None}
        self.assertEqual(inspect.verdict(silent), ['no-sound'])

    def test_sound_at_the_level_of_silence_is_no_sound(self) -> None:
        self.assertEqual(inspect.verdict({**FINE, 'loudness_lufs': -70.0, 'true_peak_dbfs': None}), ['no-sound'])

    def test_a_clip_under_fifteen_seconds_is_too_short(self) -> None:
        self.assertEqual(inspect.verdict({**FINE, 'duration': 14.99}), ['too-short'])
        self.assertEqual(inspect.verdict({**FINE, 'duration': 15.0}), [])

    def test_black_is_wrong_past_two_seconds_in_all(self) -> None:
        self.assertEqual(inspect.verdict({**FINE, 'black_stretches': 2, 'black_seconds': 2.1}), ['black-picture'])
        self.assertEqual(inspect.verdict({**FINE, 'black_stretches': 1, 'black_seconds': 2.0}), [])

    def test_a_frozen_picture_is_wrong_past_three_seconds(self) -> None:
        self.assertEqual(inspect.verdict({**FINE, 'frozen_stretches': 1, 'frozen_seconds': 3.4}), ['frozen-picture'])
        self.assertEqual(inspect.verdict({**FINE, 'frozen_stretches': 1, 'frozen_seconds': 3.0}), [])

    def test_loudness_more_than_two_units_from_the_target_is_off(self) -> None:
        for off in (-16.1, -11.9, -23.0, -5.0):
            self.assertEqual(inspect.verdict({**FINE, 'loudness_lufs': off}), ['loudness-off'], off)
        for near in (-16.0, -12.0, -14.6):
            self.assertEqual(inspect.verdict({**FINE, 'loudness_lufs': near}), [], near)

    def test_every_word_that_applies_is_said_in_a_fixed_order(self) -> None:
        worst = {**FINE, 'duration': 9.0, 'black_seconds': 4.0, 'frozen_seconds': 5.0, 'loudness_lufs': -30.0}
        self.assertEqual(inspect.verdict(worst), ['too-short', 'black-picture', 'frozen-picture', 'loudness-off'])
        self.assertEqual(inspect.verdict({**worst, 'loudness_lufs': None}), ['no-sound', 'too-short', 'black-picture', 'frozen-picture'])


def make(target: Path, *args: str) -> Path:
    media.run([*media.FFMPEG, *args, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', str(target)])
    return target


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class MeasureTest(unittest.TestCase):
    def test_black_frozen_and_silent_stretches_are_measured_and_named(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            # four seconds of one grey, two and a half of black, a second and a half of moving card; silence under it
            video = make(Path(folder) / 'flawed.mp4',
                         '-f', 'lavfi', '-i', 'color=c=gray:size=320x240:rate=30:duration=4',
                         '-f', 'lavfi', '-i', 'color=c=black:size=320x240:rate=30:duration=2.5',
                         '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=1.5',
                         '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
                         '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-t', '8', '-c:a', 'aac')
            measured = inspect.measure(video)
        self.assertEqual((measured['width'], measured['height'], measured['fps']), (320, 240, 30.0))
        self.assertAlmostEqual(measured['picture_seconds'], 8.0, delta=0.05)
        self.assertEqual(measured['black_stretches'], 1)
        self.assertAlmostEqual(measured['black_seconds'], 2.5, delta=0.1)
        self.assertEqual(measured['frozen_stretches'], 1, 'the black is frozen too, but under three seconds')
        self.assertAlmostEqual(measured['frozen_seconds'], 4.0, delta=0.1)
        self.assertLessEqual(measured['loudness_lufs'], inspect.SILENCE_LUFS)
        self.assertIsNone(measured['true_peak_dbfs'])
        self.assertEqual(inspect.verdict(measured), ['no-sound', 'too-short', 'black-picture', 'frozen-picture'])

    def test_a_freeze_that_lasts_to_the_end_ends_with_the_picture(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            video = make(Path(folder) / 'stuck.mp4',
                         '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=1',
                         '-f', 'lavfi', '-i', 'color=c=gray:size=320x240:rate=30:duration=5',
                         '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]')
            measured = inspect.measure(video)
        self.assertEqual(measured['frozen_stretches'], 1)
        self.assertAlmostEqual(measured['frozen_seconds'], 5.0, delta=0.1)

    def test_a_file_without_sound_measures_no_loudness_and_no_sound_length(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            video = make(Path(folder) / 'mute.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=2')
            measured = inspect.measure(video)
        self.assertEqual((measured['sound_seconds'], measured['picture_minus_sound_seconds']), (None, None))
        self.assertEqual((measured['loudness_lufs'], measured['true_peak_dbfs']), (None, None))
        self.assertAlmostEqual(measured['picture_seconds'], 2.0, delta=0.05)
        self.assertEqual(inspect.verdict(measured), ['no-sound', 'too-short'])

    def test_the_picture_is_looked_at_in_the_small_copy_when_there_is_one_and_the_rest_in_the_clip(self) -> None:
        # the small copy is the same finished picture, written by the clip's own encode: what is black or frozen in
        # the one is so in the other, and decoding it costs a fraction of decoding the clip (21 s a clip on
        # customer zero, for a look that found nothing)
        with tempfile.TemporaryDirectory() as folder:
            clip = make(Path(folder) / 'clip.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=6',
                        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=6', '-c:a', 'aac')
            small = make(Path(folder) / 'clip-preview.mp4',
                         '-f', 'lavfi', '-i', 'testsrc2=size=270x480:rate=30:duration=3',
                         '-f', 'lavfi', '-i', 'color=c=black:size=270x480:rate=30:duration=3',
                         '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]')
            measured = inspect.measure(clip, checked=small)
            alone = inspect.measure(clip)
        self.assertEqual((measured['width'], measured['height']), (540, 960), 'the facts are the clip\'s own')
        self.assertAlmostEqual(measured['picture_seconds'], 6.0, delta=0.05)
        self.assertGreater(measured['megabytes'], 0)
        self.assertEqual(measured['loudness_lufs'], alone['loudness_lufs'], 'and so is the sound')
        self.assertIsNotNone(measured['loudness_lufs'])
        self.assertEqual((measured['black_stretches'], alone['black_stretches']), (1, 0), 'the black is the small copy\'s: that is the picture looked at')
        self.assertAlmostEqual(measured['black_seconds'], 3.0, delta=0.1)

    def test_the_sound_is_measured_without_decoding_the_picture(self) -> None:
        # a picture ffmpeg cannot decode still leaves the sound measured: the two are separate passes
        with tempfile.TemporaryDirectory() as folder:
            clip = make(Path(folder) / 'clip.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=2',
                        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:a', 'aac')
            asked: list[list[str]] = []
            real = inspect.run
            with unittest.mock.patch.object(inspect, 'run', lambda args, **kw: asked.append(args) or real(args, **kw)):
                inspect.measure(clip)
        passes = [args for args in asked if args[0] == 'ffmpeg']
        # the two run side by side, so either may be asked for first
        self.assertEqual(sorted(('-an' in args, '-vn' in args) for args in passes), [(False, True), (True, False)])

    def test_the_picture_and_the_sound_are_decoded_side_by_side(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            clip = make(Path(folder) / 'clip.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=2',
                        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:a', 'aac')
            spans: dict[str, tuple[float, float]] = {}
            lock, real = threading.Lock(), inspect.run

            def timed(args, **kw):
                began = time.monotonic()
                time.sleep(0.4)  # long enough that two passes one after the other cannot overlap
                done = real(args, **kw)
                if args[0] == 'ffmpeg':
                    with lock:
                        spans['picture' if '-an' in args else 'sound'] = (began, time.monotonic())
                return done

            with unittest.mock.patch.object(inspect, 'run', timed):
                inspect.measure(clip)
        (picture_from, picture_to), (sound_from, sound_to) = spans['picture'], spans['sound']
        self.assertLess(max(picture_from, sound_from), min(picture_to, sound_to), 'the two passes overlap in time')

    def test_the_checks_decode_also_leaves_two_frames_a_second_for_the_poster(self) -> None:
        # one decode of the small copy for both: a second one for the frames took as long as the checks
        with tempfile.TemporaryDirectory() as folder:
            clip = make(Path(folder) / 'clip.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=6',
                        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=6', '-c:a', 'aac')
            small = make(Path(folder) / 'clip-preview.mp4',
                         '-f', 'lavfi', '-i', 'testsrc2=size=270x480:rate=30:duration=3',
                         '-f', 'lavfi', '-i', 'color=c=black:size=270x480:rate=30:duration=3',
                         '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]')
            frames = Path(folder) / 'frames'
            frames.mkdir()
            (frames / '9999.jpg').write_bytes(b'a frame of an earlier look')
            measured = inspect.measure(clip, checked=small, frames=frames)
            left = sorted(frames.glob('*.jpg'))
            size = media.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                              '-of', 'csv=p=0', str(left[0])]).stdout.strip()
        self.assertIn(len(left), (12, 13), 'two a second over six seconds, and nothing left from before')
        self.assertEqual(left[0].name, '0001.jpg')
        self.assertEqual(size, '540,960', 'as wide as the poster, whatever the size of the picture decoded')
        self.assertEqual(measured['black_stretches'], 1, 'and the checks still looked at every frame')
        self.assertAlmostEqual(measured['black_seconds'], 3.0, delta=0.1)

    def test_a_contact_sheet_is_ten_frames_in_one_small_picture(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            video = make(Path(folder) / 'card.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6')
            sheet = Path(folder) / 'sheet.jpg'
            inspect.contact_sheet(video, sheet)
            answer = media.run(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(sheet)]).stdout
        picture = json.loads(answer)['streams'][0]
        self.assertEqual((picture['width'], picture['height']), (5 * 216, 2 * 384))


if __name__ == '__main__':
    unittest.main()
