"""A clip's section cut from the owner's file on this server (ADR-173, plan section 5.6), on files ffmpeg makes from its
own sources: the section keeps the video's clock, as a fetched one does, so every stage after it reads it unchanged."""
from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from uwu_media.clips import clock, local, media, youtube
from uwu_media.runs import Failed

TOOLS = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))


def streams_of(path: Path) -> list[dict]:
    out = media.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', str(path)]).stdout
    return json.loads(out)['streams']


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class SectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        held = tempfile.TemporaryDirectory()
        cls.addClassCleanup(held.cleanup)
        cls.folder = Path(held.name)
        cls.log = cls.folder / 'tools.log'
        # a minute of an 854x480 picture with a keyframe every ten seconds, two sounds and a subtitle, as an export may hold
        subtitle = cls.folder / 'said.srt'
        subtitle.write_text('1\n00:00:01,000 --> 00:00:02,000\nhello\n', encoding='utf-8')
        cls.file = cls.folder / 'file'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=854x480:rate=25', '-f', 'lavfi', '-i',
                   'sine=frequency=440:sample_rate=48000', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000',
                   '-i', str(subtitle), '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-t', '60',
                   '-c:v', 'libx264', '-g', '250', '-keyint_min', '250', '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
                   '-c:a', 'aac', '-c:s', 'mov_text', '-f', 'mp4', str(cls.file)])

    def test_a_section_keeps_the_videos_clock_from_a_keyframe_before_its_start_to_its_end(self) -> None:
        target = self.folder / 'clip-1' / 'section.mkv'
        local.cut_section(self.file, 24.0, 39.0, target, log=self.log)
        start, length = media.span(target)
        begins = clock.origin(start, length, 24.0, 39.0)
        self.assertLessEqual(begins, 24.0)
        self.assertGreaterEqual(begins, 24.0 - clock.LONGEST_LEAD_SECONDS)

    def test_a_section_holds_the_first_picture_and_the_first_sound_and_nothing_else(self) -> None:
        target = self.folder / 'clip-2' / 'section.mkv'
        local.cut_section(self.file, 10.0, 20.0, target, log=self.log)
        kinds = [(stream['codec_type'], stream['codec_name']) for stream in streams_of(target)]
        self.assertEqual(kinds, [('video', 'h264'), ('audio', 'aac')])

    def test_the_small_copy_is_the_picture_alone_a_few_hundred_lines_tall_on_the_same_clock(self) -> None:
        target = self.folder / 'clip-3' / 'small' / 'section.mkv'
        local.cut_small(self.file, 24.0, 39.0, target, log=self.log)
        streams = streams_of(target)
        self.assertEqual([stream['codec_type'] for stream in streams], ['video'])
        self.assertLessEqual(streams[0]['height'], local.SMALL_LINES)
        start, length = media.span(target)
        self.assertLessEqual(abs(clock.origin(start, length, 24.0, 39.0) - 24.0), clock.END_TOLERANCE_SECONDS)

    def test_the_words_heard_in_the_whole_file_fall_where_they_are_said_in_the_section(self) -> None:
        target = self.folder / 'clip-4' / 'section.mkv'
        local.cut_section(self.file, 24.0, 39.0, target, log=self.log)
        begins = clock.origin(*media.span(target), 24.0, 39.0)
        words = [{'t0': 25.0, 't1': 25.4, 'w': 'هنا'}, {'t0': 50.0, 't1': 50.3, 'w': 'بعدين'}]
        inside = youtube.words_in_section(words, begins, 39.0 - begins)
        self.assertEqual([word['w'] for word in inside], ['هنا'])
        self.assertAlmostEqual(inside[0]['t0'], 25.0 - begins, places=3)
        normalised = self.folder / 'clip-4' / 'src.mkv'
        media.normalise(target, normalised, log=self.log)
        self.assertAlmostEqual(media.span(normalised)[0], 0.0, delta=0.05)

    def test_a_file_whose_clock_does_not_start_at_zero_is_cut_on_the_clock_counted_from_its_start(self) -> None:
        # the words are heard on the file's time from zero. A camcorder's .mts and a recorded stream's .ts start at
        # their own number, .mpg too and some with packets that carry no time: kept as they were, captions and cuts
        # came that much early, or the clip was dropped as no-clock after the whole hearing
        for name, said in (('camera.mts', ['-f', 'mpegts', '-mpegts_m2ts_mode', '1']), ('later.ts', ['-output_ts_offset', '10', '-f', 'mpegts']),
                           ('later.mkv', ['-output_ts_offset', '1']), ('film.mpg', ['-c:v', 'mpeg2video', '-c:a', 'mp2', '-f', 'mpeg'])):
            with self.subTest(name):
                file = self.folder / name
                # a tone from the sixteenth to the seventeenth second of the file
                media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=40', '-f', 'lavfi', '-i',
                           "aevalsrc='0.5*sin(2*PI*440*t)*between(t,16,17)':s=48000:d=40", '-c:v', 'libx264', '-preset', 'ultrafast',
                           '-g', '60', '-c:a', 'aac', *said, str(file)])
                section, source = self.folder / f'{name}-section.mkv', self.folder / f'{name}-src.mkv'
                local.cut_section(file, 10.0, 30.0, section, log=self.log)
                begins = clock.origin(*media.span(section), 10.0, 30.0)
                media.normalise(section, source, log=self.log)
                heard_at = next(quiet['end'] for quiet in media.silences(source) if quiet['end'] > 1)
                self.assertAlmostEqual(begins + heard_at, 16.0, delta=0.1)

    def test_a_file_with_no_sound_is_not_cut(self) -> None:
        silent = self.folder / 'silent'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-t', '5', '-c:v', 'libx264',
                   '-pix_fmt', 'yuv420p', '-f', 'mp4', str(silent)])
        with self.assertRaises(Failed):
            local.cut_section(silent, 1.0, 3.0, self.folder / 'clip-5' / 'section.mkv', log=self.log)

    def test_a_section_that_runs_backwards_or_into_another_kind_of_file_is_refused(self) -> None:
        for start, end, name in ((5.0, 5.0, 'section.mkv'), (-1.0, 5.0, 'section.mkv'), (1.0, float('nan'), 'section.mkv'),
                                 (1.0, 5.0, 'section.mp4')):
            with self.subTest(start=start, end=end, name=name), self.assertRaises(ValueError):
                local.cut_section(self.file, start, end, self.folder / 'clip-6' / name, log=self.log)


if __name__ == '__main__':
    unittest.main()
