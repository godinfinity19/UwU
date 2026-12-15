"""A clip's thumbnail (ADR-167): the words the room passed, set on the scene the workflow's painter made, inside the
middle square a feed crops a vertical picture to, and kept as one JPEG every platform takes as a cover."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from uwu_media.clips import thumb
from uwu_media.clips.captions import FRAME_H, FRAME_W

FEED_SQUARE = (420, 1500)
"""The rows of a 1920-row cover Instagram's grid keeps (`ig-user/media`: the middle 1:1 square, read 2026-12-15)."""


class WordsTest(unittest.TestCase):
    def test_reads_each_clips_words_by_itself_and_refuses_what_is_not_words(self) -> None:
        self.assertEqual(thumb.words_of({'n': 2, 'words': ' هياخد   خطوة؟ ', 'band': 'top', 'lettering': 'gold'}),
                         thumb.Words(2, 'هياخد خطوة؟', 'top', 'gold'))
        for asked in (None, [], 'words', {'n': 0, 'words': 'x', 'band': 'top', 'lettering': 'gold'},
                      {'n': True, 'words': 'x', 'band': 'top', 'lettering': 'gold'},
                      {'n': 10, 'words': 'x', 'band': 'top', 'lettering': 'gold'},
                      {'n': 1, 'words': '', 'band': 'top', 'lettering': 'gold'},
                      {'n': 1, 'words': 'x' * 65, 'band': 'top', 'lettering': 'gold'},
                      {'n': 1, 'words': 'x', 'band': 'middle', 'lettering': 'gold'},
                      {'n': 1, 'words': 'x', 'band': 'top', 'lettering': 'neon'}):
            self.assertIsNone(thumb.words_of(asked), asked)

    def test_a_word_cannot_open_an_override_block(self) -> None:
        words = thumb.words_of({'n': 1, 'words': r'{\pos(0,0)}x', 'band': 'lower', 'lettering': 'brush'})
        self.assertNotIn('{', words.text)
        self.assertNotIn('\\', words.text)


class PlaceTest(unittest.TestCase):
    """No word is set over a face it can avoid (ADR-167): the painter is told to keep the face off the words' band,
    and when it did not, the words move to the other band."""
    WORDS = 'هياخد خطوة؟'  # one line at 163: the top band's block is rows 461 to 648, the lower band's 1272 to 1459

    def test_keeps_the_band_asked_for_when_no_face_was_found_or_the_face_is_clear_of_it(self) -> None:
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'top', 'gold'), None), 'top')
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'top', 'gold'), (900.0, 1300.0)), 'top')
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'lower', 'gold'), (300.0, 900.0)), 'lower')

    def test_moves_the_words_to_the_other_band_when_they_would_cover_the_face(self) -> None:
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'top', 'gold'), (250.0, 560.0)), 'lower')
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'lower', 'cream'), (1100.0, 1400.0)), 'top')

    def test_keeps_a_little_room_between_the_words_and_the_face(self) -> None:
        # the face's top a few rows under the top block: close enough to touch, so the words go below
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'top', 'gold'), (660.0, 1000.0)), 'lower')

    def test_keeps_the_band_asked_for_when_the_face_fills_both(self) -> None:
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'lower', 'brush'), (300.0, 1600.0)), 'lower')
        self.assertEqual(thumb.band_for(thumb.Words(1, self.WORDS, 'top', 'brush'), (300.0, 1600.0)), 'top')

    def test_reads_a_faces_rows_as_the_scene_is_filled_to_the_thumbnail(self) -> None:
        face = {'cx': 0.5, 'cy': 0.5, 'w': 0.2, 'h': 0.25}
        self.assertEqual(thumb.filled_rows(face, 1080, 1920), (720.0, 1200.0))  # the thumbnail's own size: as found
        self.assertEqual(thumb.filled_rows(face, 2160, 1920), (720.0, 1200.0))  # a wide scene loses its sides, not rows
        self.assertEqual(thumb.filled_rows(face, 1080, 2160), (690.0, 1230.0))  # a tall one loses 120 rows top and bottom
        self.assertEqual(thumb.filled_rows(face, 540, 960), (720.0, 1200.0))  # a small one is scaled up whole

    def test_finds_no_face_where_none_can_be_looked_for(self) -> None:
        # no face model on this machine, or no picture there: the words are set where the idea asked
        self.assertIsNone(thumb.face_on(Path(tempfile.gettempdir()) / 'no-such-scene.png'))


class LayoutTest(unittest.TestCase):
    def test_sets_short_words_on_one_line_as_large_as_the_ceiling_allows(self) -> None:
        self.assertEqual(thumb.layout('هياخد خطوة؟'), (163, ['هياخد خطوة؟']))

    def test_breaks_long_words_into_two_lines_when_that_sets_them_larger(self) -> None:
        size, lines = thumb.layout('ما القادم لك في العمل كله')
        self.assertEqual(len(lines), 2)
        self.assertGreaterEqual(size, round(FRAME_H * thumb.SIZE_FLOOR))

    def test_refuses_words_too_long_to_be_read_rather_than_shrinking_them(self) -> None:
        self.assertIsNone(thumb.layout('كلمة_طويلة_جدا_بلا_مسافات_ولا_تنكسر_أبدا_على_سطرين_ولا_تتقرا_أبدا_يا_معلم'))
        self.assertIsNone(thumb.layout('   '))

    def test_keeps_every_line_inside_the_middle_square_and_clear_of_the_top_and_bottom_fifths(self) -> None:
        for band in thumb.BANDS:
            for text in ('هياخد خطوة؟', 'ما القادم لك في العمل كله', 'WHY DID HE QUIT'):
                size, lines = thumb.layout(text)
                rows = thumb.centres(size, len(lines), band)
                top, bottom = rows[0] - size * thumb.LEADING / 2, rows[-1] + size * thumb.LEADING / 2
                self.assertGreaterEqual(top, max(FEED_SQUARE[0], FRAME_H / 5), (band, text))
                self.assertLessEqual(bottom, min(FEED_SQUARE[1], FRAME_H * 4 / 5), (band, text))

    def test_draws_each_line_centred_in_its_lettering_with_the_captions_faces(self) -> None:
        drawn = thumb.thumb_ass(thumb.Words(1, 'هياخد خطوة؟', 'top', 'gold'))
        self.assertIn(f'PlayResX: {FRAME_W}', drawn)
        self.assertIn('Style: AR,Cairo', drawn)
        line = [row for row in drawn.splitlines() if row.startswith('Dialogue:')]
        self.assertEqual(len(line), 1)
        self.assertIn(r'\an5\pos(540,', line[0])
        self.assertIn(r'\fs163', line[0])
        self.assertIn(r'\1c&H0048C9F7&', line[0])
        self.assertTrue(line[0].endswith('هياخد خطوة؟'))
        self.assertIn(',EN,', thumb.thumb_ass(thumb.Words(1, 'WHY DID HE QUIT', 'lower', 'brush')))
        with self.assertRaises(ValueError):
            thumb.thumb_ass(thumb.Words(1, 'x' * 64, 'top', 'gold'))


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg is not on this machine')
class DressFaceTest(unittest.TestCase):
    def test_sets_the_words_in_the_other_band_when_the_scene_face_is_under_the_one_asked(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            scene, target, log = work / 'scene.png', work / 'clip-1-thumb.jpg', work / 'run.log'
            subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x334455:s=768x1376',
                            '-frames:v', '1', str(scene)], check=True)
            with mock.patch.object(thumb, 'face_on', lambda picture, **_: (250.0, 560.0)):
                thumb.dress(scene, target, thumb.Words(1, 'هياخد خطوة؟', 'top', 'gold'), folder=work, log=log)
            drawn = (work / 'thumb-1.ass').read_text(encoding='utf-8')
            self.assertIn(rf'\pos({FRAME_W // 2},{round(thumb.centres(163, 1, "lower")[0])})', drawn)
            self.assertIn('set in the lower band, clear of the face', log.read_text(encoding='utf-8'))
            self.assertTrue(target.is_file())


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg is not on this machine')
class DressTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def scene(self, name: str, size: str) -> Path:
        """A busy painted scene, as Google paints at 1K: noise is what a JPEG spends the most bytes on."""
        path = self.folder / name
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f'testsrc2=size={size}',
                        '-vf', 'noise=alls=60:allf=t', '-frames:v', '1', str(path)], check=True)
        return path

    def test_sets_the_words_on_a_painted_scene_filled_to_the_clips_frame_under_the_covers_size(self) -> None:
        for name in ('scene.png', 'scene.jpg'):
            target = self.folder / f'thumb-{name}.jpg'
            thumb.dress(self.scene(name, '768x1376'), target, thumb.Words(1, 'هياخد خطوة؟', 'top', 'gold'), folder=self.folder)
            probed = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                                'stream=width,height,codec_name', '-of', 'json', str(target)],
                                               check=True, capture_output=True).stdout)['streams'][0]
            self.assertEqual((probed['width'], probed['height'], probed['codec_name']), (FRAME_W, FRAME_H, 'mjpeg'))
            self.assertLessEqual(target.stat().st_size, thumb.THUMB_MAX_BYTES)
            self.assertEqual(list(self.folder.glob('*.part.jpg')), [], 'nothing half-made is left beside it')

    def test_words_too_long_leave_no_thumbnail(self) -> None:
        target = self.folder / 'thumb.jpg'
        with self.assertRaises(ValueError):
            thumb.dress(self.scene('scene.png', '768x1376'), target, thumb.Words(1, 'x' * 64, 'top', 'gold'), folder=self.folder)
        self.assertFalse(target.exists())


if __name__ == '__main__':
    unittest.main()
