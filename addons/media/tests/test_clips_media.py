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

from uwu_media.clips import media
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

    def section(self, name: str = 'section.mkv', *, seconds: float = 2, sound_from: float = 0) -> Path:
        """A moving test card with a tone, picture and sound as a section download carries them. `sound_from`
        starts the sound that many seconds after the picture."""
        late = ['-itsoffset', str(sound_from)] if sound_from else []
        return self.make(name, '-f', 'lavfi', '-i', PICTURE, *late, '-f', 'lavfi', '-i', TONE, '-t', str(seconds),
                         '-c:v', 'mpeg4', '-c:a', 'aac')


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class ProbeTest(Folder):
    def test_probe_reads_the_length_the_size_the_rate_and_where_each_stream_starts(self) -> None:
        facts = media.probe(self.section())
        self.assertAlmostEqual(facts['duration'], 2.0, delta=0.1)
        self.assertEqual((facts['width'], facts['height'], facts['fps'], facts['video_codec']), (160, 120, 25.0, 'mpeg4'))
        self.assertEqual([(stream['type'], stream['codec']) for stream in facts['streams']], [('video', 'mpeg4'), ('audio', 'aac')])
        for stream in facts['streams']:
            self.assertAlmostEqual(stream['start'], 0.0, delta=0.05)

    def test_a_sound_that_starts_late_is_seen_starting_late(self) -> None:
        facts = media.probe(self.section('late.mkv', seconds=3, sound_from=1))
        self.assertAlmostEqual(facts['streams'][1]['start'], 1.0, delta=0.05)

    def test_a_file_without_picture_is_refused(self) -> None:
        with self.assertRaises(Failed) as refused:
            media.probe(self.make('sound.wav', *tone(1)))
        self.assertEqual(refused.exception.code, 'no-picture')


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class NormaliseTest(Folder):
    def test_one_picture_and_one_sound_are_kept_on_a_clock_that_starts_at_zero(self) -> None:
        source = self.make('offset.mkv', '-f', 'lavfi', '-i', PICTURE, '-f', 'lavfi', '-i', TONE, '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
                           '-map', '0:v', '-map', '1:a', '-map', '2:a', '-t', '2', '-c:v', 'mpeg4', '-c:a', 'aac', '-output_ts_offset', '3')
        self.assertAlmostEqual(min(stream['start'] for stream in media.probe(source)['streams']), 3.0, delta=0.05)
        target = self.folder / 'normal.mkv'
        media.normalise(source, target)
        facts = media.probe(target)
        self.assertEqual([(stream['type'], stream['codec']) for stream in facts['streams']], [('video', 'mpeg4'), ('audio', 'aac')])
        self.assertAlmostEqual(min(stream['start'] for stream in facts['streams']), 0.0, delta=0.01)
        self.assertAlmostEqual(facts['duration'], 2.0, delta=0.1)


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
        answer = subprocess.CompletedProcess([], 0, stdout=json.dumps({'format': {'duration': '2.0'}, 'streams': [video]}), stderr='')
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
