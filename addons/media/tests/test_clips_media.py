"""ffprobe and ffmpeg for a clip's material, on files ffmpeg makes from its own test sources in a few frames."""
from __future__ import annotations

import array
import json
import shutil
import subprocess
import tempfile
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

from uwu_media.clips import clock, media
from uwu_media.runs import Failed

TOOLS = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
PICTURE = 'testsrc2=size=160x120:rate=25'
TONE = 'sine=frequency=440:sample_rate=48000'
WAV_RATE = 16000


def tone(seconds: float) -> list[str]:
    return ['-f', 'lavfi', '-i', f'{TONE}:duration={seconds}']


def hush(seconds: float) -> list[str]:
    return ['-f', 'lavfi', '-i', f'anullsrc=channel_layout=mono:sample_rate=48000:duration={seconds}']


class Folder(unittest.TestCase):
    """A test with a folder of its own, removed after it."""

    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.folder = Path(held.name)

    def make(self, name: str, *args: str) -> Path:
        """A small file made by ffmpeg from its own sources."""
        target = self.folder / name
        media.run([*media.FFMPEG, *args, str(target)])
        return target

    def section(self, name: str = 'section.mkv', *, seconds: float = 2, sound_from: float = 0, picture_from: float = 0) -> Path:
        """A moving test card with a tone, picture and sound as a section download carries them. `sound_from`
        starts the sound that many seconds after the picture, `picture_from` the picture after the sound."""
        late_sound = ['-itsoffset', str(sound_from)] if sound_from else []
        late_picture = ['-itsoffset', str(picture_from)] if picture_from else []
        return self.make(name, *late_picture, '-f', 'lavfi', '-i', PICTURE, *late_sound, '-f', 'lavfi', '-i', TONE, '-t', str(seconds),
                         '-c:v', 'mpeg4', '-c:a', 'aac')

    def offset(self, name: str = 'offset.mkv', *, by: float = 3, seconds: float = 2) -> Path:
        """A file whose clock does not start at zero, as a section that kept its video's clock."""
        return self.make(name, '-f', 'lavfi', '-i', PICTURE, '-f', 'lavfi', '-i', TONE, '-t', str(seconds),
                         '-c:v', 'mpeg4', '-c:a', 'aac', '-output_ts_offset', str(by))


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class ProbeTest(Folder):
    def test_probe_reads_the_length_the_size_the_rate_and_where_the_file_and_its_picture_start(self) -> None:
        facts = media.probe(self.section())
        self.assertAlmostEqual(facts['duration'], 2.0, delta=0.1)
        self.assertEqual((facts['width'], facts['height'], facts['fps'], facts['video_codec']), (160, 120, 25.0, 'mpeg4'))
        self.assertAlmostEqual(facts['start'], 0.0, delta=0.05)
        self.assertAlmostEqual(facts['picture_start'], 0.0, delta=0.05)

    def test_a_picture_stored_turned_is_as_wide_and_as_tall_as_it_is_shown(self) -> None:
        # a phone writes its sensor's picture as it is, with a note of how far to turn it, and ffmpeg turns it as it
        # decodes. Read as stored, an upright video was cropped as a wide one and each clip showed a quarter of it
        plain = self.section('plain.mp4')
        for degrees, shown in ((90, (120, 160)), (-90, (120, 160)), (270, (120, 160)), (180, (160, 120))):
            with self.subTest(degrees=degrees):
                turned = self.make(f'turned{degrees}.mp4', '-display_rotation', str(degrees), '-i', str(plain), '-c', 'copy')
                facts = media.probe(turned)
                self.assertEqual((facts['width'], facts['height']), shown)

    def test_a_picture_of_wide_pixels_is_as_wide_as_it_is_shown(self) -> None:
        # an older camcorder writes 1440x1080 and says each pixel is a third wider than tall: it is shown 1920 wide
        for name, pixel, turn, shown in (('wide.mp4', '4/3', 0, (212, 120)), ('tall-pixels.mp4', '3/4', 0, (120, 120)),
                                         ('turned-wide.mp4', '4/3', 90, (90, 160)), ('unknown.mp4', '0', 0, (160, 120))):
            with self.subTest(name):
                made = self.make(f'as-{name}', '-f', 'lavfi', '-i', PICTURE, '-t', '1', '-vf', f'setsar={pixel}', '-c:v', 'mpeg4')
                turned = self.make(name, *(['-display_rotation', str(turn)] if turn else []), '-i', str(made), '-c', 'copy')
                facts = media.probe(turned)
                self.assertEqual((facts['width'], facts['height']), shown)

    def test_a_picture_that_starts_seconds_after_the_sound_is_seen_where_it_starts(self) -> None:
        # YouTube's sound can begin up to ten seconds before the picture's keyframe. ffprobe's own start for a
        # stream is no help that far in: it reads five seconds of the file, then repeats the file's start
        facts = media.probe(self.section('late.mkv', seconds=9, picture_from=7))
        self.assertAlmostEqual(facts['start'], 0.0, delta=0.05)
        self.assertAlmostEqual(facts['picture_start'], 7.0, delta=0.05)

    def test_a_file_without_picture_is_refused(self) -> None:
        with self.assertRaises(Failed) as refused:
            media.probe(self.make('sound.wav', *tone(1)))
        self.assertEqual(refused.exception.code, 'no-picture')


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class SpanTest(Folder):
    def test_a_file_that_kept_its_videos_clock_says_where_it_begins(self) -> None:
        start, length = media.span(self.offset(by=321.5, seconds=2))
        self.assertAlmostEqual(start, 321.5, delta=0.05)
        # whichever way this build of ffprobe gives the length, the file is seen ending where it was asked to
        self.assertAlmostEqual(clock.origin(start, length, asked_start=323.0, asked_end=323.5), 321.5, delta=0.05)

    def test_a_file_whose_clock_starts_at_zero_says_so(self) -> None:
        start, length = media.span(self.section())
        self.assertAlmostEqual(start, 0.0, delta=0.05)
        self.assertAlmostEqual(length, 2.0, delta=0.1)

    def test_a_file_that_is_not_there_is_the_tools_failure(self) -> None:
        with self.assertRaises(Failed) as refused:
            media.span(self.folder / 'nothing-here.mkv')
        self.assertEqual(refused.exception.code, 'ffmpeg-stopped')


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class NormaliseTest(Folder):
    def test_one_picture_and_one_sound_are_kept_on_a_clock_that_starts_at_zero(self) -> None:
        source = self.make('offset.mkv', '-f', 'lavfi', '-i', PICTURE, '-f', 'lavfi', '-i', TONE, '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
                           '-map', '0:v', '-map', '1:a', '-map', '2:a', '-t', '2', '-c:v', 'mpeg4', '-c:a', 'aac', '-output_ts_offset', '3')
        self.assertAlmostEqual(media.probe(source)['start'], 3.0, delta=0.05)
        target = self.folder / 'normal.mkv'
        media.normalise(source, target)
        facts = media.probe(target)
        self.assertAlmostEqual(facts['start'], 0.0, delta=0.01)
        self.assertAlmostEqual(facts['picture_start'], 0.0, delta=0.05)
        self.assertAlmostEqual(facts['duration'], 2.0, delta=0.1)
        streams = json.loads(media.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', str(target)]).stdout)['streams']
        self.assertEqual([(stream['codec_type'], stream['codec_name']) for stream in streams], [('video', 'mpeg4'), ('audio', 'aac')])


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class ExtractWavTest(Folder):
    def read(self, wav: Path) -> tuple[int, int, array.array]:
        with wave.open(str(wav), 'rb') as sound:
            return sound.getframerate(), sound.getnchannels(), array.array('h', sound.readframes(sound.getnframes()))

    def test_the_recogniser_hears_16khz_on_one_channel(self) -> None:
        wav = self.folder / 'audio.wav'
        media.extract_wav(self.section(), wav)
        rate, channels, samples = self.read(wav)
        self.assertEqual((rate, channels), (WAV_RATE, 1))
        self.assertAlmostEqual(len(samples) / rate, 2.0, delta=0.1)

    def test_a_sound_that_starts_late_is_padded_so_its_clock_is_the_containers(self) -> None:
        wav = self.folder / 'late.wav'
        media.extract_wav(self.section('late.mkv', seconds=3, sound_from=1), wav)
        rate, _, samples = self.read(wav)
        self.assertAlmostEqual(len(samples) / rate, 3.0, delta=0.1)
        self.assertLess(max(map(abs, samples[:int(0.9 * rate)])), 100, 'the first second is the padding')
        self.assertGreater(max(map(abs, samples[int(1.2 * rate):int(2.5 * rate)])), 1000, 'the tone is heard where it plays')


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class SilencesTest(Folder):
    def test_a_pause_in_a_tone_is_found_and_a_short_one_is_not(self) -> None:
        sound = self.make('gaps.wav', *tone(1), *hush(0.3), *tone(1), *hush(1), *tone(1),
                          '-filter_complex', '[0:a][1:a][2:a][3:a][4:a]concat=n=5:v=0:a=1[a]', '-map', '[a]')
        found = media.silences(sound)
        self.assertEqual(len(found), 1, 'the 0.3 s gap is shorter than a pause')
        self.assertAlmostEqual(found[0]['start'], 2.3, delta=0.05)
        self.assertAlmostEqual(found[0]['end'], 3.3, delta=0.05)

    def test_pauses_are_timed_on_the_containers_clock(self) -> None:
        found = media.silences(self.section('late.mkv', seconds=3, sound_from=1))
        self.assertEqual(len(found), 1)
        self.assertAlmostEqual(found[0]['start'], 0.0, delta=0.05)
        self.assertAlmostEqual(found[0]['end'], 1.0, delta=0.05)


class RunTest(Folder):
    def test_a_longer_section_is_given_the_same_room_for_each_of_its_seconds(self) -> None:
        # the limits were set on sections of a minute and a half; a run may ask for clips of four minutes (ADR-165)
        self.assertEqual(media.limit(60.0), media.TIMEOUT_SECONDS)
        self.assertEqual(media.limit(media.MEASURED_SECONDS), media.TIMEOUT_SECONDS)
        self.assertEqual(media.limit(3 * media.MEASURED_SECONDS), 3 * media.TIMEOUT_SECONDS)
        self.assertEqual(media.limit(180.0, 1000.0), 2000.0, 'of whichever limit the call was given')

    def test_a_missing_tool_is_said_in_a_plain_word(self) -> None:
        with self.assertRaises(Failed) as refused:
            media.run(['uwu-media-no-such-tool', '-version'])
        self.assertEqual(refused.exception.code, 'ffmpeg-missing')

    @unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
    def test_a_tool_that_fails_leaves_its_words_in_the_log_and_says_a_plain_word(self) -> None:
        log = self.folder / 'tools.log'
        with self.assertRaises(Failed) as refused:
            media.probe(self.folder / 'nothing-here.mkv', log=log)
        self.assertEqual(refused.exception.code, 'ffmpeg-stopped')
        self.assertNotIn('nothing-here', str(refused.exception))
        said = log.read_text(encoding='utf-8')
        self.assertIn('--- ffprobe failed', said)
        self.assertIn('nothing-here', said, 'what the tool said is kept for whoever reads the server')

    @unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
    def test_a_tool_past_its_limit_is_stopped(self) -> None:
        began = time.monotonic()
        with self.assertRaises(Failed) as refused:
            media.run([*media.FFMPEG, '-re', '-f', 'lavfi', '-i', PICTURE, '-t', '600', '-f', 'null', '-'], timeout=1.0)
        self.assertEqual(refused.exception.code, 'ffmpeg-timeout')
        self.assertLess(time.monotonic() - began, 30, 'the tool was stopped, not waited for')


class FrameRateTest(unittest.TestCase):
    """ffprobe writes `0/0` for a rate it does not know; its answer is stood in for here."""

    def probe(self, rates: dict[str, str]) -> dict:
        video = {'codec_type': 'video', 'codec_name': 'h264', 'width': 160, 'height': 120, **rates}
        said = {'format': {'duration': '2.0'}, 'streams': [video], 'packets': [{'pts_time': '0.000000'}]}  # both of probe's questions
        answer = subprocess.CompletedProcess([], 0, stdout=json.dumps(said), stderr='')
        with mock.patch('uwu_media.clips.media.subprocess.run', return_value=answer):
            return media.probe(Path('section.mkv'))

    def test_an_unknown_rate_falls_back_to_the_average_one(self) -> None:
        self.assertAlmostEqual(self.probe({'r_frame_rate': '0/0', 'avg_frame_rate': '30000/1001'})['fps'], 29.97, places=2)

    def test_a_file_with_no_known_rate_is_refused(self) -> None:
        with self.assertRaises(Failed) as refused:
            self.probe({'r_frame_rate': '0/0', 'avg_frame_rate': '0/0'})
        self.assertEqual(refused.exception.code, 'no-frame-rate')


if __name__ == '__main__':
    unittest.main()
