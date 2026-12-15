"""A story's hook line: the subtitle file that draws it, and real burns of a short vertical test card."""

import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from uwu_media.clips import hook, media

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
ARABIC_HOOK = 'ساب شغله في يوم واحد، ومحدش صدّق'
ARABIC_NEXT = 'التكملة في الستوري الجاية'
LONGEST = 'ساب شغله في يوم واحد ومحدش صدق اللي حصل بعدها خالص وبعدين رجع'
CAPTIONS_END = (1 - 0.38) * 1920  # the captions' lowest row ends here; the line sits under it
BOTTOM_BAR = 0.80 * 1920  # the platforms' own bottom bar starts here; nothing of the line goes into it
POS = re.compile(r'\\pos\((\d+),(\d+)\)')


def dialogue(ass: str) -> list[str]:
    return [line for line in ass.splitlines() if line.startswith('Dialogue:')]


def positions(ass: str) -> list[tuple[int, int]]:
    """Where each event that draws words is placed: the box's drawing is placed at the frame's corner."""
    return [(int(x), int(y)) for line in dialogue(ass) if '\\p1' not in line for x, y in POS.findall(line)]


def texts(ass: str) -> list[str]:
    """The words of each event that draws words, with its override block taken off."""
    return [re.sub(r'^\{[^}]*\}', '', line.split(',,', 1)[1].split(',', 4)[-1]) for line in dialogue(ass) if '\\p1' not in line]


def box_of(ass: str) -> tuple[int, int, int, int]:
    """The box's left, top, right and bottom, from the drawing's corners."""
    drawing = next(line for line in dialogue(ass) if '\\p1' in line)
    numbers = [int(n) for n in re.findall(r'-?\d+', drawing.split('}', 1)[1].split('{')[0])]
    xs, ys = numbers[0::2], numbers[1::2]
    return min(xs), min(ys), max(xs), max(ys)


class BurnEncodeTest(unittest.TestCase):
    def test_the_burn_encodes_the_clips_own_picture_finer_and_leaves_the_sound_to_be_copied(self) -> None:
        from uwu_media.clips.render import ENCODE
        picture = ENCODE[:ENCODE.index('-c:a')]
        self.assertEqual(len(hook.BURN_ENCODE), len(picture))
        given = dict(zip(hook.BURN_ENCODE[0::2], hook.BURN_ENCODE[1::2]))
        own = dict(zip(picture[0::2], picture[1::2]))
        self.assertEqual((given['-crf'], given['-maxrate'], given['-bufsize']), ('16', '16M', '32M'))
        self.assertLess(int(given['-crf']), int(own['-crf']), 'finer than the clip, never coarser')
        for kept in ('-c:v', '-preset', '-pix_fmt', '-r', '-x264-params'):
            self.assertEqual(given[kept], own[kept], kept)
        self.assertNotIn('-c:a', hook.BURN_ENCODE)

    def test_a_long_clips_burn_is_held_under_the_ceiling_its_length_allows_the_clip_itself(self) -> None:
        # the burned clip replaces the clip, so it weighs no more than a clip of its length may (`render.ceiling`)
        self.assertEqual(hook.burn_encode(68.4), hook.BURN_ENCODE)
        long = hook.burn_encode(270.6)
        given = dict(zip(long[0::2], long[1::2]))
        self.assertEqual((given['-crf'], given['-maxrate'], given['-bufsize']), ('16', '5600k', '11200k'))

    def test_a_longer_clips_burn_is_given_longer_to_encode(self) -> None:
        limits: list[float] = []
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(hook.ffmpeg, 'run', lambda args, seconds, progress, log, timeout: limits.append(timeout) or 0.0):
            for length in (68.0, 270.0):
                hook.burn(Path(folder) / 'clip.mp4', Path(folder) / 'burned.mp4', ARABIC_HOOK, '', length, folder=Path(folder),
                          progress=lambda fraction: None, log=Path(folder) / 'log')
        self.assertEqual(limits, [media.TIMEOUT_SECONDS, 3 * media.TIMEOUT_SECONDS])


class HookFileTest(unittest.TestCase):
    def test_the_line_is_drawn_for_the_whole_story_under_the_captions_and_above_the_bottom_bar(self) -> None:
        ass = hook.hook_ass(ARABIC_HOOK, ARABIC_NEXT, 29.5)
        self.assertTrue(dialogue(ass))
        self.assertTrue(all(',0:00:00.00,0:00:29.50,' in line for line in dialogue(ass)))
        for line in (ARABIC_HOOK, LONGEST, ''):
            left, top, right, bottom = box_of(hook.hook_ass(line, ARABIC_NEXT, 30))
            self.assertGreater(top, CAPTIONS_END, 'never over the captions')
            self.assertLess(bottom, BOTTOM_BAR, 'never into the bar a viewer replies from')

    def test_the_writers_words_are_white_and_the_rooms_words_under_them_in_the_captions_yellow(self) -> None:
        ass = hook.hook_ass(ARABIC_HOOK, ARABIC_NEXT, 30)
        words = dialogue(ass)
        writer = next(line for line in words if line.endswith(ARABIC_HOOK))
        room = next(line for line in words if line.endswith(ARABIC_NEXT))
        self.assertIn('\\1c&HFFFFFF&', writer)
        self.assertIn('\\1c&H0000D8FF&', room)
        self.assertLess(int(POS.search(writer).group(2)), int(POS.search(room).group(2)), 'the room\'s words come under the line')

    def test_an_arabic_line_takes_its_direction_from_its_text_and_an_english_line_its_own_face(self) -> None:
        arabic = hook.hook_ass(ARABIC_HOOK, ARABIC_NEXT, 30)
        self.assertTrue(all(',AR,' in line or '\\p1' in line for line in dialogue(arabic)))
        english = hook.hook_ass('She quit in one day. Nobody saw what came next', 'Continued in the next story', 30)
        self.assertTrue(all(',EN,' in line or '\\p1' in line for line in dialogue(english)))

    def test_a_long_line_breaks_into_two_rows_of_near_equal_length_and_a_short_one_stays_one(self) -> None:
        short = texts(hook.hook_ass('ساب شغله في يوم واحد', ARABIC_NEXT, 30))
        self.assertEqual(short, ['ساب شغله في يوم واحد', ARABIC_NEXT])
        long_line = 'ساب شغله في يوم واحد ومحدش صدق اللي حصل بعدها خالص'
        rows = texts(hook.hook_ass(long_line, ARABIC_NEXT, 30))
        self.assertEqual(len(rows), 3)
        self.assertEqual(' '.join(rows[:2]), long_line)
        self.assertLess(abs(len(rows[0]) - len(rows[1])), 8)

    def test_the_plain_line_is_the_rooms_words_alone_in_the_same_box(self) -> None:
        ass = hook.hook_ass('', 'الحلقة كاملة على القناة', 30)
        self.assertEqual(texts(ass), ['الحلقة كاملة على القناة'])
        self.assertEqual(box_of(ass)[1], box_of(hook.hook_ass(ARABIC_HOOK, ARABIC_NEXT, 30))[1], 'its box starts where a written line\'s does')

    def test_braces_and_backslashes_cannot_open_an_override_or_break_the_line(self) -> None:
        ass = hook.hook_ass('ساب {\\b1} الشغل \\N بعدها', ARABIC_NEXT, 30)
        line = next(text for text in texts(ass) if 'ساب' in text)
        self.assertNotIn('{', line)
        self.assertNotIn('\\', line)

    def test_the_box_holds_every_row_and_stays_inside_the_frame(self) -> None:
        for line in ('ساب شغله في يوم واحد', LONGEST, ''):
            ass = hook.hook_ass(line, ARABIC_NEXT, 30)
            left, top, right, bottom = box_of(ass)
            self.assertGreaterEqual(left, 0)
            self.assertLessEqual(right, 1080)
            for x, y in positions(ass):
                self.assertTrue(left < x < right and top <= y < bottom, (line, x, y, (left, top, right, bottom)))

    def test_nothing_to_draw_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            hook.hook_ass('', '  ', 30)


def gray(path: Path, at: float, top: int, height: int) -> bytes:
    """One frame's band, as gray levels, one byte a pixel."""
    return subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{at}', '-i', str(path), '-frames:v', '1', '-vf', f'crop=1080:{height}:0:{top}',
                           '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True, check=True).stdout


def apart(a: bytes, b: bytes) -> float:
    """How far two bands are, on average, in gray levels."""
    return sum(abs(x - y) for x, y in zip(a, b)) / max(1, len(a))


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class RealBurnTest(unittest.TestCase):
    """Three seconds of a vertical test card with a tone, burned as a story's line is burned."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._home = tempfile.TemporaryDirectory()
        cls.folder = Path(cls._home.name)
        cls.story = cls.folder / 'clip-1.mp4'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
                   '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', str(cls.story)])

    @classmethod
    def tearDownClass(cls) -> None:
        cls._home.cleanup()

    def probe(self, path: Path) -> dict:
        return json.loads(media.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)]).stdout)

    def test_the_burned_story_keeps_its_frame_its_length_and_its_sound_as_they_were(self) -> None:
        said: list[float] = []
        out = self.folder / 'clip-1-hook.mp4'
        hook.burn(self.story, out, ARABIC_HOOK, ARABIC_NEXT, 3.0, folder=self.folder, progress=said.append, log=self.folder / 'ffmpeg.log')
        answer = self.probe(out)
        picture = next(one for one in answer['streams'] if one['codec_type'] == 'video')
        self.assertEqual((picture['codec_name'], picture['width'], picture['height']), ('h264', 1080, 1920))
        self.assertAlmostEqual(float(answer['format']['duration']), 3.0, delta=0.15)
        # the sound is the story's own, copied: the very same packets, not encoded a second time
        self.assertEqual(self.sound_of(out), self.sound_of(self.story))
        self.assertTrue(said and max(said) >= 0.9, said)

    def sound_of(self, path: Path) -> str:
        """A digest of a file's sound as it is stored, packet by packet."""
        return media.run(['ffmpeg', '-v', 'error', '-i', str(path), '-map', '0:a', '-c', 'copy', '-f', 'md5', '-']).stdout.strip()

    def test_the_line_is_in_the_picture_where_it_is_drawn_and_nowhere_else(self) -> None:
        out = self.folder / 'clip-1-placed.mp4'
        hook.burn(self.story, out, ARABIC_HOOK, ARABIC_NEXT, 3.0, folder=self.folder, progress=lambda fraction: None, log=self.folder / 'ffmpeg.log')
        top = box_of(hook.hook_ass(ARABIC_HOOK, ARABIC_NEXT, 3.0))[1]
        self.assertGreater(apart(gray(self.story, 1.0, top + 10, 60), gray(out, 1.0, top + 10, 60)), 20, 'the box and its words are burned in')
        self.assertLess(apart(gray(self.story, 1.0, 300, 120), gray(out, 1.0, 300, 120)), 4, 'the rest of the picture is as it was')

    def test_the_same_burn_writes_the_burned_storys_small_copy(self) -> None:
        out, small = self.folder / 'clip-1-hook-full.mp4', self.folder / 'clip-1-hook-preview.mp4'
        hook.burn(self.story, out, '', 'الحلقة كاملة على القناة', 3.0, folder=self.folder, preview=small, progress=lambda fraction: None,
                  log=self.folder / 'ffmpeg.log')
        picture = next(one for one in self.probe(small)['streams'] if one['codec_type'] == 'video')
        self.assertEqual((picture['width'], picture['height']), (540, 960))
        self.assertTrue(out.is_file(), 'and the story itself beside it')


if __name__ == '__main__':
    unittest.main()
