"""Tests for qa.py. Run from the repository root:

    python -m unittest discover -s app/scripts/eco-factory -p "test_qa.py" -v
"""

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))

import qa  # noqa: E402

WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
DARK = (0x11, 0x15, 0x1B)


def run_qa(*argv: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = qa.main(list(argv))
    return code, out.getvalue(), err.getvalue()


def write_rgba(path: Path, pixels: np.ndarray) -> None:
    Image.fromarray(pixels).save(path)


def ramp_frame(size: int) -> np.ndarray:
    """An opaque colour ramp, so that a shift shows up in every pixel."""
    ys, xs = np.mgrid[0:size, 0:size]
    frame = np.zeros((size, size, 4), dtype=np.uint8)
    frame[..., 0] = (xs * 7) % 256
    frame[..., 1] = (ys * 5) % 256
    frame[..., 2] = ((xs + ys) * 3) % 256
    frame[..., 3] = 255
    return frame


def antialiased_disc(
    size: int, radius: float, inside: tuple[int, int, int], rim: tuple[int, int, int]
) -> np.ndarray:
    """A disc with a one-pixel anti-aliased rim; the rest is transparent black."""
    centre = (size - 1) / 2
    ys, xs = np.mgrid[0:size, 0:size]
    coverage = np.clip(radius - np.hypot(xs - centre, ys - centre) + 0.5, 0.0, 1.0)
    frame = np.zeros((size, size, 4), dtype=np.uint8)
    frame[coverage > 0] = (*rim, 0)
    frame[coverage == 1] = (*inside, 255)
    frame[..., 3] = np.rint(coverage * 255).astype(np.uint8)
    return frame


class TempFolderTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()


class CountTests(TempFolderTestCase):
    def setUp(self) -> None:
        super().setUp()
        for index in range(6):
            write_rgba(self.folder / f"frame_{index:04d}.png", ramp_frame(16))

    def count(self) -> tuple[int, str, str]:
        return run_qa("count", str(self.folder), "--first", "0", "--last", "4", "--validation", "5")

    def test_passes_on_a_clean_sequence(self) -> None:
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_PASS, out)
        self.assertIn("PASS  count: 5 frames 0000–0004, validation 0005 present, 16×16 RGBA 8-bit", out)

    def test_fails_when_a_frame_is_missing(self) -> None:
        (self.folder / "frame_0002.png").unlink()
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("missing frame_0002.png", out)

    def test_fails_on_a_size_mismatch(self) -> None:
        write_rgba(self.folder / "frame_0003.png", ramp_frame(8))
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("frame_0003.png is 8×8, expected 16×16", out)

    def test_fails_on_an_rgb_frame(self) -> None:
        Image.fromarray(ramp_frame(16)[..., :3]).save(self.folder / "frame_0001.png")
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("frame_0001.png is RGB, not RGBA", out)

    def test_fails_on_a_stray_frame(self) -> None:
        write_rgba(self.folder / "frame_0099.png", ramp_frame(16))
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("unexpected frame_0099.png", out)

    def test_fails_on_a_rectangular_frame(self) -> None:
        write_rgba(self.folder / "frame_0004.png", np.zeros((16, 8, 4), dtype=np.uint8))
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("frame_0004.png is 8×16, not square", out)

    def test_fails_on_sixteen_bit_frames(self) -> None:
        cv2.imwrite(str(self.folder / "frame_0001.png"), np.zeros((16, 16, 4), dtype=np.uint16))
        code, out, _ = self.count()
        self.assertEqual(code, qa.EXIT_FAIL)
        self.assertIn("frame_0001.png", out)

    def test_missing_folder_is_bad_input(self) -> None:
        code, _, err = run_qa("count", str(self.folder / "nope"), "--last", "4")
        self.assertEqual(code, qa.EXIT_BAD_INPUT)
        self.assertIn("not a folder", err)


class SeamTests(TempFolderTestCase):
    def write_pair(self, validation: np.ndarray) -> None:
        write_rgba(self.folder / "frame_0000.png", ramp_frame(32))
        write_rgba(self.folder / "frame_0005.png", validation)

    def seam(self) -> tuple[int, str, str]:
        return run_qa("seam", str(self.folder), "--first", "0", "--validation", "5")

    def test_passes_when_the_validation_frame_equals_the_first(self) -> None:
        self.write_pair(ramp_frame(32))
        code, out, _ = self.seam()
        self.assertEqual(code, qa.EXIT_PASS, out)
        self.assertIn("PASS  seam", out)

    def test_fails_when_the_validation_frame_is_shifted_by_three_pixels(self) -> None:
        self.write_pair(np.roll(ramp_frame(32), 3, axis=1))
        code, out, _ = self.seam()
        self.assertEqual(code, qa.EXIT_FAIL, out)
        self.assertIn("FAIL  seam", out)

    def test_missing_validation_frame_is_bad_input(self) -> None:
        write_rgba(self.folder / "frame_0000.png", ramp_frame(32))
        code, _, err = self.seam()
        self.assertEqual(code, qa.EXIT_BAD_INPUT)
        self.assertIn("frame_0005.png is missing", err)

    def test_seam_stats_reports_the_percentile_and_the_share_of_pixels(self) -> None:
        diff = np.zeros((4, 4, 4), dtype=np.int16)
        diff[0, 0, 1] = 9
        diff[1, 1, 3] = 2
        stats = qa.seam_stats(diff)
        self.assertEqual(stats.max_abs, 9)
        self.assertAlmostEqual(stats.mean_abs, 11 / 64)
        self.assertAlmostEqual(stats.pct_over_threshold, 100 / 16)


class HaloTests(TempFolderTestCase):
    def halo(self, rgba: np.ndarray, *extra: str) -> tuple[int, str, str]:
        path = self.folder / "disc.png"
        write_rgba(path, rgba)
        return run_qa("halo", str(path), *extra)

    def test_passes_on_a_white_disc_with_white_edges(self) -> None:
        code, out, _ = self.halo(antialiased_disc(64, 20, WHITE, WHITE))
        self.assertEqual(code, qa.EXIT_PASS, out)
        self.assertIn("PASS  halo", out)

    def test_fails_on_a_white_disc_with_black_edges(self) -> None:
        code, out, _ = self.halo(antialiased_disc(64, 20, WHITE, BLACK))
        self.assertEqual(code, qa.EXIT_FAIL, out)
        self.assertIn("FAIL  halo", out)

    def test_fails_on_a_dark_disc_with_white_edges(self) -> None:
        code, out, _ = self.halo(antialiased_disc(64, 20, DARK, WHITE))
        self.assertEqual(code, qa.EXIT_FAIL, out)
        self.assertIn("FAIL  halo", out)

    def test_hard_edges_have_nothing_to_judge(self) -> None:
        hard = antialiased_disc(64, 20, WHITE, BLACK)
        hard[..., 3] = np.where(hard[..., 3] >= 128, 255, 0)
        code, out, _ = self.halo(hard)
        self.assertEqual(code, qa.EXIT_PASS, out)
        self.assertIn("no anti-aliased edge pixels", out)

    def test_without_an_opaque_pixel_there_is_nothing_to_compare(self) -> None:
        semi = np.full((16, 16, 4), 100, dtype=np.uint8)
        code, _, err = self.halo(semi)
        self.assertEqual(code, qa.EXIT_BAD_INPUT)
        self.assertIn("no fully opaque pixels", err)

    def test_writes_both_views_for_inspection(self) -> None:
        views = self.folder / "views"
        code, out, _ = self.halo(antialiased_disc(64, 20, WHITE, WHITE), "--out-dir", str(views))
        self.assertEqual(code, qa.EXIT_PASS, out)
        dark = np.array(Image.open(views / "disc_on_dark.png"))
        white = np.array(Image.open(views / "disc_on_white.png"))
        self.assertEqual(tuple(dark[0, 0, :3]), DARK)
        self.assertEqual(tuple(white[0, 0, :3]), WHITE)

    def test_nearest_opaque_pixel_is_the_closest_one(self) -> None:
        opaque = np.zeros((3, 12), dtype=bool)
        opaque[0, 0] = opaque[0, 9] = True
        ys, xs = qa.nearest_opaque(opaque, np.array([0, 0]), np.array([4, 7]))
        self.assertEqual(list(zip(ys.tolist(), xs.tolist())), [(0, 0), (0, 9)])


class CompositeTests(unittest.TestCase):
    def test_half_transparent_white_over_black_is_mid_grey(self) -> None:
        pixel = np.array([[[255, 255, 255, 128]]], dtype=np.uint8)
        self.assertLessEqual(abs(int(qa.composite_over(pixel, BLACK)[0, 0, 0]) - 128), 1)

    def test_transparent_pixel_shows_the_background(self) -> None:
        pixel = np.array([[[0, 0, 0, 0]]], dtype=np.uint8)
        self.assertEqual(tuple(qa.composite_over(pixel, DARK)[0, 0]), DARK)


class SheetTests(TempFolderTestCase):
    def sheet(self, frames: str, *extra: str) -> tuple[int, str, str]:
        return run_qa("sheet", str(self.folder), "--frames", frames, "--out", str(self.folder / "sheet.png"), *extra)

    def test_grid_is_rows_by_thumbnails_wide(self) -> None:
        for index in range(5):
            write_rgba(self.folder / f"frame_{index:04d}.png", ramp_frame(16))
        code, out, _ = self.sheet("0,1,2,3,4", "--cols", "4", "--thumb", "50")
        self.assertEqual(code, qa.EXIT_PASS, out)
        with Image.open(self.folder / "sheet.png") as sheet:
            self.assertEqual(sheet.size, (4 * 50, 2 * 50))

    def test_transparent_pixels_show_the_background(self) -> None:
        write_rgba(self.folder / "frame_0000.png", np.zeros((16, 16, 4), dtype=np.uint8))
        code, out, _ = self.sheet("0", "--cols", "1", "--thumb", "40", "--bg", "#102030")
        self.assertEqual(code, qa.EXIT_PASS, out)
        with Image.open(self.folder / "sheet.png") as sheet:
            self.assertEqual(sheet.getpixel((39, 39)), (0x10, 0x20, 0x30))

    def test_missing_frame_is_bad_input(self) -> None:
        code, _, err = self.sheet("7")
        self.assertEqual(code, qa.EXIT_BAD_INPUT)
        self.assertIn("frame_0007.png is missing", err)

    def test_background_must_be_a_hex_colour(self) -> None:
        write_rgba(self.folder / "frame_0000.png", ramp_frame(16))
        code, _, err = self.sheet("0", "--bg", "red")
        self.assertEqual(code, qa.EXIT_BAD_INPUT)
        self.assertIn("#RRGGBB", err)


if __name__ == "__main__":
    unittest.main()
