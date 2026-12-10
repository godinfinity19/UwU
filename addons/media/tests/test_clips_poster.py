"""A clip's poster: how a face is scored against the clip's own, how a lasting moment wins over a frame between two
blinks, where a clip whose moment cannot be chosen takes its poster, and the frame itself taken from the clip."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from uwu_media.clips import framing, media, poster
from uwu_media.runs import Failed

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
try:
    import cv2
    import numpy
except ImportError:
    cv2 = numpy = None


def face(**terms: float) -> dict[str, float]:
    """A face as `poster.quality` gives one: every term at the clip's median unless told otherwise."""
    return {'det': 0.9, 'sharp': 100.0, 'eyes': 20.0, 'smile': 0.85, 'drop': 0.45, 'frontal': 1.0, 'level': 1.0,
            'size': 200.0, **terms}


MEDIAN = poster.medians([face()])


class ScoreTest(unittest.TestCase):
    def test_a_face_at_the_clips_median_scores_how_sure_the_detector_is(self) -> None:
        self.assertAlmostEqual(poster.score(face(), MEDIAN), 0.9)

    def test_open_eyes_a_sharp_face_and_a_smile_each_score_higher(self) -> None:
        for better in ({'eyes': 26.0}, {'sharp': 150.0}, {'smile': 0.95}, {'size': 220.0}):
            with self.subTest(better):
                self.assertGreater(poster.score(face(**better), MEDIAN), poster.score(face(), MEDIAN))

    def test_a_mouth_caught_open_mid_word_scores_lower_and_a_closed_one_higher(self) -> None:
        self.assertLess(poster.score(face(drop=0.6), MEDIAN), poster.score(face(), MEDIAN))
        self.assertGreater(poster.score(face(drop=0.4), MEDIAN), poster.score(face(), MEDIAN))
        self.assertLess(poster.score(face(drop=-0.1), MEDIAN), poster.score(face(), MEDIAN), 'a mouth over the nose is no pose')

    def test_turning_away_and_tilting_cost_what_the_module_says(self) -> None:
        self.assertAlmostEqual(poster.score(face(frontal=0.5), MEDIAN) / 0.9, 0.5 ** 1.5)
        self.assertAlmostEqual(poster.score(face(frontal=0.5), MEDIAN) / 0.9, 0.354, places=3)
        self.assertAlmostEqual(poster.score(face(level=0.9), MEDIAN) / 0.9, 0.949, places=3)

    def test_no_term_counts_past_its_range(self) -> None:
        # a frame ten times sharper than the clip's median is a cut or a flash, not ten times the poster
        self.assertAlmostEqual(poster.score(face(sharp=1000.0), MEDIAN), poster.score(face(sharp=200.0), MEDIAN))
        self.assertAlmostEqual(poster.score(face(eyes=0.0), MEDIAN), 0.9 * 0.5 ** 1.5)

    def test_a_median_that_is_not_above_zero_reads_as_no_difference(self) -> None:
        flat = {**MEDIAN, 'sharp': 0.0, 'drop': -0.2}
        self.assertAlmostEqual(poster.score(face(sharp=50.0, drop=0.9), flat), 0.9)


class SteadyTest(unittest.TestCase):
    def test_a_frame_counts_only_as_much_as_its_neighbours_allow(self) -> None:
        self.assertEqual(poster.steady([1.0, 3.0, 1.0]), [1.0, 1.0, 1.0])

    def test_a_neighbour_without_a_face_counts_at_half_the_frames_own(self) -> None:
        self.assertEqual(poster.steady([None, 2.0, 2.0]), [None, 1.0, 2.0])

    def test_past_either_end_there_is_no_neighbour(self) -> None:
        self.assertEqual(poster.steady([2.0]), [2.0])
        self.assertEqual(poster.steady([]), [])


class ChooseTest(unittest.TestCase):
    """The choice, its faces given: `_look` is what reads frames, and is stood in for here."""

    def choose(self, scouted: dict[int, dict], whole: dict[int, dict] | None = None, length: float = 20.0,
               frames: int = 40, failure: Exception | None = None) -> tuple[poster.Choice, list[list[int]]]:
        looked: list[list[int]] = []

        def look(cv2_module, chosen, read, model, log):
            looked.append(sorted(chosen))
            if len(looked) == 1:
                return {n: scouted[n] for n in chosen if n in scouted}
            if failure is not None:
                raise failure
            return {n: (whole if whole is not None else scouted)[n] for n in chosen if n in (whole if whole is not None else scouted)}

        paths = [Path(f'{number + 1:04d}.jpg') for number in range(frames)]
        with mock.patch.object(framing, 'load_opencv', lambda model: SimpleNamespace(IMREAD_COLOR=1)), \
                mock.patch.object(poster, '_look', look):
            return poster.choose(paths, length), looked

    def test_the_best_lasting_moment_is_chosen_in_seconds_into_the_clip(self) -> None:
        scouted = {n: face() for n in range(2, 39)}
        scouted.update({20: face(eyes=26.0), 21: face(eyes=26.0, smile=0.95), 22: face(eyes=26.0)})
        choice, _ = self.choose(scouted)
        self.assertEqual(choice, poster.Choice(10.5, 'best-face'))

    def test_a_great_frame_between_two_blinks_loses_to_a_good_moment_that_lasts(self) -> None:
        scouted = {n: face() for n in range(2, 39)}
        scouted.update({10: face(eyes=10.0), 11: face(eyes=30.0, smile=1.0, sharp=180.0), 12: face(eyes=10.0)})
        scouted.update({30: face(eyes=24.0), 31: face(eyes=24.0), 32: face(eyes=24.0)})
        choice, _ = self.choose(scouted)
        self.assertEqual(choice.at, 15.5)

    def test_the_first_and_last_second_are_never_looked_at(self) -> None:
        scouted = {n: face() for n in range(0, 40)}
        scouted.update({0: face(eyes=30.0), 1: face(eyes=30.0), 39: face(eyes=30.0)})
        choice, looked = self.choose(scouted, length=20.0)
        self.assertEqual((min(looked[0]), max(looked[0])), (2, 38), 'frames 2 to 38: one second from each end')
        self.assertGreaterEqual(choice.at, poster.EDGE_SECONDS)

    def test_only_the_shortlist_is_looked_at_again_and_against_itself(self) -> None:
        scouted = {n: face(eyes=20.0 + n / 10) for n in range(2, 39)}
        whole = {n: face(eyes=40.0 if n == 30 else 20.0) for n in range(2, 39)}
        choice, looked = self.choose(scouted, whole)
        self.assertEqual(len(looked[1]), poster.SHORTLIST)
        self.assertIn(30, looked[1])
        self.assertEqual(choice.at, 15.0, 'the closer look decides between the shortlisted frames')

    def test_a_shortlist_that_loses_its_faces_on_the_closer_look_keeps_the_scouts_best(self) -> None:
        scouted = {n: face() for n in range(2, 39)}
        scouted.update({14: face(eyes=26.0), 15: face(eyes=26.0), 16: face(eyes=26.0)})
        choice, _ = self.choose(scouted, whole={})
        self.assertEqual(choice, poster.Choice(7.5, 'best-face'))

    def test_too_few_faces_choose_nothing_and_say_so(self) -> None:
        choice, looked = self.choose({5: face(), 6: face()})
        self.assertEqual(choice, poster.Choice(poster.FALLBACK_SECONDS, 'no-face'))
        self.assertEqual(len(looked), 1, 'nothing is looked at again')

    def test_a_clip_with_no_frame_inside_its_edges_takes_the_old_second_or_its_middle(self) -> None:
        self.assertEqual(self.choose({}, frames=0)[0], poster.Choice(1.0, 'no-frames'))
        self.assertEqual(self.choose({}, length=1.5, frames=3)[0], poster.Choice(0.75, 'no-frames'))

    def test_what_stops_the_detector_is_the_reason_and_the_clip_keeps_its_poster(self) -> None:
        scouted = {n: face() for n in range(2, 39)}
        choice, _ = self.choose(scouted, failure=poster.Unread('proxy-unreadable'))
        self.assertEqual(choice, poster.Choice(poster.FALLBACK_SECONDS, 'proxy-unreadable'))
        with mock.patch.object(framing, 'load_opencv', mock.Mock(side_effect=Failed('opencv-missing'))):
            missing = poster.choose([Path(f'{n:04d}.jpg') for n in range(1, 41)], 20.0)
        self.assertEqual(missing, poster.Choice(poster.FALLBACK_SECONDS, 'opencv-missing'))


@unittest.skipUnless(cv2 is not None, 'needs OpenCV and numpy')
class QualityTest(unittest.TestCase):
    """The terms read off a drawn face: two eyes, a nose and a mouth on a textured grey oval."""

    EYES = ((230.0, 300.0), (310.0, 300.0))

    def picture(self, *, open_eyes: bool = True, blur: bool = False) -> 'numpy.ndarray':
        gray = numpy.full((600, 540), 170, dtype=numpy.uint8)
        noise = numpy.random.default_rng(7).integers(-40, 40, size=(260, 220))
        gray[200:460, 160:380] = numpy.clip(150 + noise, 0, 255).astype(numpy.uint8)
        for x, y in self.EYES:
            cv2.ellipse(gray, (int(x), int(y)), (16, 9), 0, 0, 360, 245, -1)
            if open_eyes:
                cv2.circle(gray, (int(x), int(y)), 6, 20, -1)
            else:
                cv2.ellipse(gray, (int(x), int(y)), (16, 9), 0, 0, 360, 150, -1)
        return cv2.GaussianBlur(gray, (21, 21), 8) if blur else gray

    def row(self, nose_x: float = 270.0, right_eye_y: float = 300.0) -> list[float]:
        (rx, _), (lx, ly) = self.EYES
        return [160.0, 200.0, 220.0, 260.0, rx, right_eye_y, lx, ly, nose_x, 350.0, 235.0, 400.0, 305.0, 400.0, 0.93]

    def test_open_eyes_read_as_more_contrast_than_shut_ones(self) -> None:
        opened = poster.quality(cv2, self.picture(), self.row())
        shut = poster.quality(cv2, self.picture(open_eyes=False), self.row())
        self.assertGreater(opened['eyes'], shut['eyes'] * 2)

    def test_a_smeared_face_is_less_sharp(self) -> None:
        self.assertGreater(poster.quality(cv2, self.picture(), self.row())['sharp'],
                           poster.quality(cv2, self.picture(blur=True), self.row())['sharp'] * 4)

    def test_frontal_level_smile_and_drop_come_from_the_five_points(self) -> None:
        terms = poster.quality(cv2, self.picture(), self.row())
        self.assertEqual((terms['frontal'], terms['level'], terms['det'], terms['size']), (1.0, 1.0, 0.93, 260.0))
        self.assertAlmostEqual(terms['smile'], 70 / 80)
        self.assertAlmostEqual(terms['drop'], 50 / 80)
        self.assertEqual(poster.quality(cv2, self.picture(), self.row(nose_x=230.0))['frontal'], 0.0, 'the nose on an eye')
        self.assertAlmostEqual(poster.quality(cv2, self.picture(), self.row(right_eye_y=308.0))['level'], 0.9, places=3)

    def test_a_row_without_points_or_with_eyes_too_close_is_no_face(self) -> None:
        self.assertIsNone(poster.quality(cv2, self.picture(), [160.0, 200.0, 220.0, 260.0]))
        close = self.row()
        close[6] = close[4] + 3
        self.assertIsNone(poster.quality(cv2, self.picture(), close))

    def test_the_scouting_read_is_opencvs_half_size_decode(self) -> None:
        self.assertEqual(poster.SCOUT_READ, cv2.IMREAD_REDUCED_COLOR_2)


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class TakeTest(unittest.TestCase):
    def test_the_poster_is_the_clips_frame_at_the_chosen_second_as_wide_as_the_small_copy(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            clip = Path(folder) / 'clip-1.mp4'
            media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=3', '-c:v', 'libx264',
                       '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', str(clip)])
            target = Path(folder) / 'clip-1.jpg'
            poster.take(clip, 1.5, target)
            answer = media.run(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(target)]).stdout
        picture = json.loads(answer)['streams'][0]
        self.assertEqual((picture['width'], picture['height']), (poster.WIDTH, 960))


if __name__ == '__main__':
    unittest.main()
