"""Where the picture is cropped: the rectangles a presenter's face gives, the ones a picture without a presenter gives,
and the steps around the face detector that can be checked without its model."""

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from uwu_media.clips import framing, media
from uwu_media.runs import Failed

HAS_FFMPEG = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
try:
    import cv2
    import numpy
except ImportError:
    cv2 = numpy = None
HAS_MODEL = framing.MODEL.is_file()


def faces(cx: float, cy: float, height: float, count: int = 8) -> list[dict[str, float]]:
    """The same face in `count` frames, as the detector gives it: shares of the frame."""
    return [{'cx': cx, 'cy': cy, 'w': height * 0.75, 'h': height} for _ in range(count)]


def crops(shape: dict) -> dict[str, list[int]]:
    return {'follow': shape['follow'], 'tight': shape['tight'], 'top': shape['stack']['top'], 'bottom': shape['stack']['bottom']}


def card(folder: Path, picture: str = 'testsrc2=size=1920x1080:rate=30') -> Path:
    """Three seconds of a lavfi picture, as a source section."""
    source = folder / 'section.mp4'
    media.run([*media.FFMPEG, '-f', 'lavfi', '-i', picture, '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', str(source)])
    return source


class GeometryTest(unittest.TestCase):
    def test_a_centred_face_is_framed_9_16_at_full_height_around_it(self) -> None:
        shape = framing.plan_from_faces(faces(0.5, 0.35, 0.2), 8, 1920, 1080)
        self.assertEqual(shape['follow'], [656, 0, 608, 1080])
        x, _y, w, h = shape['follow']
        self.assertAlmostEqual(w / h, 9 / 16, delta=2 / h)
        self.assertAlmostEqual(x + w / 2, 960, delta=2, msg='centred on the face')
        self.assertEqual(shape['upscale']['follow'], round(1080 / 608, 2))

    def test_a_face_at_an_edge_is_framed_inside_the_picture(self) -> None:
        left = framing.plan_from_faces(faces(0.01, 0.35, 0.2), 8, 1920, 1080)
        right = framing.plan_from_faces(faces(0.99, 0.35, 0.2), 8, 1920, 1080)
        self.assertEqual(left['follow'], [0, 0, 608, 1080])
        self.assertEqual(right['follow'], [1312, 0, 608, 1080])
        for shape in (left, right):
            for name, (x, y, w, h) in crops(shape).items():
                self.assertTrue(0 <= x and x + w <= 1920 and 0 <= y and y + h <= 1080, name)

    def test_every_crop_has_even_sides_and_stays_inside_the_frame(self) -> None:
        for frame_w, frame_h in ((1920, 1080), (3840, 2160), (2560, 1440), (1280, 720), (1919, 1079), (1080, 1920)):
            for cx, cy, height in ((0.5, 0.35, 0.2), (0.03, 0.2, 0.1), (0.97, 0.6, 0.3), (0.5, 0.9, 0.35)):
                shape = framing.plan_from_faces(faces(cx, cy, height), 8, frame_w, frame_h)
                for name, (x, y, w, h) in crops(shape).items():
                    where = f'{name} of {frame_w}x{frame_h} for a face at {cx}, {cy}'
                    self.assertTrue(all(side % 2 == 0 for side in (x, y, w, h)), where)
                    self.assertTrue(w >= 2 and h >= 2, where)
                    self.assertTrue(0 <= x and x + w <= frame_w and 0 <= y and y + h <= frame_h, where)

    def test_the_follow_crop_is_9_16_at_full_height_on_any_landscape_source(self) -> None:
        for frame_w, frame_h in ((1920, 1080), (3840, 2160), (2560, 1440), (1280, 720)):
            _x, y, w, h = framing.plan_from_faces(faces(0.5, 0.35, 0.2), 8, frame_w, frame_h)['follow']
            self.assertEqual((y, h), (0, frame_h))
            self.assertAlmostEqual(w / h, 9 / 16, delta=2 / h)

    def test_the_tight_shot_is_closer_with_the_eyes_at_the_same_height(self) -> None:
        _x, y, w, h = framing.plan_from_faces(faces(0.5, 0.35, 0.2), 8, 1920, 1080)['tight']
        self.assertAlmostEqual(1080 / h, framing.TIGHT_ZOOM, delta=0.01)
        self.assertAlmostEqual(w / h, 9 / 16, delta=2 / h)
        eyes = 0.35 * 1080
        self.assertAlmostEqual((eyes - y) / h, eyes / 1080, delta=2 / h, msg='the eyes stay at the same height on screen')

    def test_where_the_face_starts_says_whether_a_line_at_the_top_would_cover_it(self) -> None:
        self.assertEqual(framing.plan_from_faces(faces(0.5, 0.35, 0.2), 8, 1920, 1080)['face_top_in_frame'], 0.25)

    def test_a_still_presenter_is_stationary_and_one_who_moves_is_not(self) -> None:
        still = framing.plan_from_faces(faces(0.5, 0.35, 0.2), 8, 1920, 1080)
        walking = [{'cx': 0.3 + 0.05 * step, 'cy': 0.35, 'w': 0.1, 'h': 0.2} for step in range(8)]
        moving = framing.plan_from_faces(walking, 8, 1920, 1080)
        self.assertEqual((still['mode'], moving['mode']), ('stationary', 'moving'))

    def test_a_face_too_low_for_a_table_panel_still_gives_every_layout_a_crop(self) -> None:
        # The table would start under the frame's bottom edge: the panel is the smallest crop, never an empty one.
        shape = framing.plan_from_faces(faces(0.5, 0.9, 0.35), 8, 1920, 1080)
        self.assertEqual(shape['stack']['bottom'][2:], [2, 2])
        self.assertGreater(shape['upscale']['stack_bottom'], 0)

    def test_the_largest_face_of_a_frame_is_kept_as_shares_of_it(self) -> None:
        boxes = [[10, 20, 30, 40, 0.9], [100, 50, 80, 100, 0.8], [400, 300, 20, 20, 0.99]]
        self.assertEqual(framing.largest_face(boxes, 960, 540), {'cx': 140 / 960, 'cy': 100 / 540, 'w': 80 / 960, 'h': 100 / 540})
        self.assertIsNone(framing.largest_face(None, 960, 540))
        self.assertIsNone(framing.largest_face([], 960, 540))


class PresenterTest(unittest.TestCase):
    def test_a_presenter_is_a_face_in_three_frames_and_in_half_of_them(self) -> None:
        # a hand or a painted card passes for a face now and then: on the owner's table of cards, in a quarter of the
        # frames for 18 minutes in 100, in half of them for 2
        for found, frames, somebody in ((2, 2, False), (0, 0, False), (3, 7, False), (9, 20, False), (10, 20, True), (3, 3, True)):
            with self.subTest(found=found, frames=frames):
                self.assertIs(framing.has_presenter(found, frames), somebody)


class SceneTest(unittest.TestCase):
    """A picture without a presenter: the part of its width that holds what there is to see, and the crops that gives."""

    def test_a_scene_is_kept_where_nearly_all_of_its_detail_is(self) -> None:
        # a table's cards lie in columns 40 to 120 of 160: nine tenths of them are 72 columns, and a margin on each side
        left, right = framing.busiest([0.0] * 40 + [1.0] * 80 + [0.0] * 40)
        self.assertAlmostEqual(left, 40 / 160 - 0.03)
        self.assertAlmostEqual(right, 112 / 160 + 0.03)

    def test_a_little_detail_far_away_does_not_widen_it(self) -> None:
        left, right = framing.busiest([1.0] + [0.0] * 79 + [1.0] * 40 + [0.0] * 40)
        self.assertGreater(left, 0.4)
        self.assertLess(right, 0.8)

    def test_a_picture_with_nothing_to_see_in_it_is_kept_whole(self) -> None:
        self.assertEqual(framing.busiest([0.0] * 160), (0.0, 1.0))

    def test_detail_at_an_edge_keeps_the_edge(self) -> None:
        self.assertEqual(framing.busiest([1.0] * 10 + [0.0] * 150)[0], 0.0)
        self.assertEqual(framing.busiest([0.0] * 159 + [1.0])[1], 1.0)

    def test_a_scene_wider_than_a_clip_is_a_panel_of_its_width_over_the_clips_own_crop(self) -> None:
        shape = framing.plan_from_scene((0.25, 0.75), 20, 2, 1280, 720)
        self.assertEqual((shape['mode'], shape['frames'], shape['faces']), ('scene', 20, 2))
        self.assertEqual((shape['panel'], shape['follow']), ([320, 0, 640, 720], [438, 0, 404, 720]))

    def test_a_scene_no_wider_than_a_clip_fills_it(self) -> None:
        shape = framing.plan_from_scene((0.4, 0.55), 20, 0, 1280, 720)
        self.assertNotIn('panel', shape)
        self.assertEqual(shape['follow'], [406, 0, 404, 720])

    def test_a_vertical_picture_is_the_clip_whatever_it_shows(self) -> None:
        shape = framing.plan_from_scene((0.0, 1.0), 20, 0, 1080, 1920)
        self.assertNotIn('panel', shape)
        self.assertEqual(shape['follow'], [0, 0, 1080, 1920])


@unittest.skipUnless(HAS_FFMPEG and cv2 is not None, 'ffmpeg or OpenCV is not installed here')
class SceneInAVideoTest(unittest.TestCase):
    """The same, read from real frames, with a detector that finds nobody."""

    def framed(self, folder: Path, picture: str) -> dict:
        source = card(folder, picture)
        with mock.patch.object(framing, 'load_opencv', lambda model: cv2), mock.patch.object(framing, '_detect', lambda *_: []):
            return framing.plan(source, 0.0, 3.0, 1280, 720, folder)

    def test_a_table_beside_the_middle_is_framed_where_it_lies(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            shape = self.framed(Path(folder), 'color=c=gray:size=1280x720:rate=30[g];testsrc2=size=480x360:rate=30[t];[g][t]overlay=700:180')
            x, _y, width, height = shape['panel']
            self.assertEqual((shape['mode'], height), ('scene', 720))
            self.assertLess(x, 740, 'the whole of it is in the picture')
            self.assertGreater(x + width, 1140)
            self.assertGreater(x, 600, 'and the empty side is not')
            kept = json.loads((Path(folder) / framing.FACES_FILE).read_text(encoding='utf-8'))
            self.assertEqual((kept['faces'], len(kept['scene'])), ([], 2), 'what was seen is kept, so a wrong crop can be traced')
            self.assertFalse((Path(folder) / framing.PROXY_FOLDER).exists())

    def test_a_plain_picture_is_shown_whole(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(self.framed(Path(folder), 'color=c=gray:size=1280x720:rate=30')['panel'], [0, 0, 1280, 720])

    def test_a_stretch_without_a_frame_is_no_picture(self) -> None:
        # an ffmpeg that finds none may still say it succeeded
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(framing, 'extract_proxies', lambda *_, **__: []):
            with self.assertRaises(Failed) as refused:
                self.framed(Path(folder), 'color=c=gray:size=1280x720:rate=30')
        self.assertEqual(refused.exception.code, 'no-picture')


class DetectorTest(unittest.TestCase):
    def test_a_missing_model_is_said_before_anything_is_decoded(self) -> None:
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(framing, 'run') as decode:
            missing = Path(folder) / 'none.onnx'
            with self.assertRaises(Failed) as refused:
                framing.look(Path(folder) / 'section.mp4', 0.0, 10.0, Path(folder), model=missing)
            self.assertEqual(refused.exception.code, 'no-face-model')
            decode.assert_not_called()
            with self.assertRaises(Failed) as refused:
                framing.detect_faces([], model=missing)
            self.assertEqual(refused.exception.code, 'no-face-model')

    def test_without_opencv_the_detector_says_it_is_missing(self) -> None:
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(sys.modules, {'cv2': None}):
            model = Path(folder) / 'model.onnx'
            model.write_bytes(b'never read')
            with self.assertRaises(Failed) as refused:
                framing.detect_faces([], model=model)
            self.assertEqual(refused.exception.code, 'opencv-missing')

    @unittest.skipUnless(cv2 is not None, 'OpenCV is not installed here')
    def test_a_model_opencv_cannot_load_is_no_model_and_what_it_said_is_logged(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            model, frame, log = Path(folder) / 'model.onnx', Path(folder) / '0001.jpg', Path(folder) / 'tools.log'
            model.write_bytes(b'this is not an onnx model')
            cv2.imwrite(str(frame), numpy.zeros((54, 96, 3), numpy.uint8))
            with self.assertRaises(Failed) as refused:
                framing.detect_faces([frame], model=model, log=log)
            self.assertEqual(refused.exception.code, 'no-face-model')
            self.assertIn('could not load the face model', log.read_text(encoding='utf-8'))

    @unittest.skipUnless(cv2 is not None, 'OpenCV is not installed here')
    def test_a_proxy_that_cannot_be_read_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            model, frame = Path(folder) / 'model.onnx', Path(folder) / '0001.jpg'
            model.write_bytes(b'not loaded: the frame is read first')
            frame.write_bytes(b'not a picture')
            with self.assertRaises(Failed) as refused:
                framing.detect_faces([frame], model=model)
            self.assertEqual(refused.exception.code, 'proxy-unreadable')

    @unittest.skipUnless(HAS_FFMPEG and cv2 is not None, 'ffmpeg or OpenCV is not installed here')
    def test_the_proxies_are_removed_even_when_no_face_could_be_looked_for(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            source, model = card(Path(folder)), Path(folder) / 'model.onnx'
            model.write_bytes(b'not a model')
            with self.assertRaises(Failed) as refused:
                framing.look(source, 0.5, 2.5, Path(folder), model=model, log=Path(folder) / 'tools.log')
            self.assertEqual(refused.exception.code, 'no-face-model')
            self.assertFalse((Path(folder) / framing.PROXY_FOLDER).exists())


@unittest.skipUnless(HAS_FFMPEG, 'ffmpeg is not installed here')
class ProxyTest(unittest.TestCase):
    def test_proxies_are_two_frames_a_second_and_960_wide(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            frames = framing.extract_proxies(card(Path(folder)), 0.5, 2.5, Path(folder) / 'proxy')
            self.assertIn(len(frames), (4, 5))
            size = media.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                              '-of', 'csv=p=0', str(frames[0])]).stdout.strip()
            self.assertEqual(size, '960,540')


@unittest.skipUnless(HAS_FFMPEG and cv2 is not None and HAS_MODEL, 'needs ffmpeg, OpenCV and the face model')
class RealDetectorTest(unittest.TestCase):
    def test_a_picture_without_a_face_is_framed_as_a_scene_and_what_was_looked_for_is_kept(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            source = card(Path(folder), 'color=c=gray:size=1920x1080:rate=30')
            self.assertEqual(framing.plan(source, 0.0, 3.0, 1920, 1080, Path(folder))['mode'], 'scene')
            kept = json.loads((Path(folder) / framing.FACES_FILE).read_text(encoding='utf-8'))
            self.assertEqual((kept['faces'], kept['range']), ([], [0.0, 3.0]))
            self.assertGreaterEqual(kept['frames'], 5)
            self.assertFalse((Path(folder) / framing.PROXY_FOLDER).exists())


if __name__ == '__main__':
    unittest.main()
