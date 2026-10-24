"""Tests for trace_logo.py. Run from the repository root:

    python -B -m unittest discover -s app/scripts/eco-factory -p "test_trace_logo.py" -v

-B stops the run from writing __pycache__ into the repository.
"""

import contextlib
import hashlib
import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))

import trace_logo  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[3]
LOGO_PNG = REPO_ROOT / "UwUMat9_Blender_Production_Pack" / "00_SOURCE" / "brand_logo_original.png"
SIZE = 400
CENTRE = 200.0
RADIUS = 150.0
HOLE_SIDE_PX = 60
PEACH = (250, 180, 160)


def to_rgba(alpha: np.ndarray) -> np.ndarray:
    """Give an alpha plane (0-255) a constant colour; the tracer reads alpha only."""
    rgba = np.zeros((*alpha.shape, 4), dtype=np.uint8)
    rgba[..., :3] = PEACH
    rgba[..., 3] = np.round(alpha).astype(np.uint8)
    return rgba


def distance_from_centre() -> np.ndarray:
    rows, cols = np.mgrid[0:SIZE, 0:SIZE]
    return np.hypot(cols - CENTRE, rows - CENTRE)


def disc_with_square_hole() -> np.ndarray:
    alpha = 255.0 * (distance_from_centre() <= RADIUS)
    alpha[170:230, 170:230] = 0
    return to_rgba(alpha)


def disc_with_noise() -> np.ndarray:
    rgba = disc_with_square_hole()
    for column in range(5, 300, 30):
        rgba[5:7, column : column + 2, 3] = 255
    rgba[100:102, 100:102, 3] = 0
    return rgba


def soft_disc() -> np.ndarray:
    alpha = 255.0 * np.clip((RADIUS + 3.0 - distance_from_centre()) / 6.0, 0.0, 1.0)
    return to_rgba(alpha)


def two_islands() -> np.ndarray:
    rows, cols = np.mgrid[0:SIZE, 0:SIZE]
    big = np.hypot(cols - 110, rows - 200) <= 90
    small = np.hypot(cols - 300, rows - 200) <= 50
    alpha = 255.0 * (big | small)
    alpha[190:210, 90:110] = 0
    return to_rgba(alpha)


def split_kinds(outline: dict) -> tuple[list[dict], list[dict]]:
    contours = outline["contours"]
    return [c for c in contours if c["kind"] == "outer"], [c for c in contours if c["kind"] == "hole"]


def px_area(contour: dict, outline: dict) -> float:
    """Area converted from output units back to pixels squared."""
    box = outline["bbox_px"]
    return contour["area"] * (box["x1"] - box["x0"]) ** 2


def ring_area(points: list[list[float]]) -> float:
    """Independent shoelace check of the winding the tracer promised."""
    xy = np.asarray(points)
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))


def assert_normalised(test: unittest.TestCase, outline: dict) -> None:
    points = np.array([point for contour in outline["contours"] for point in contour["points"]])
    test.assertAlmostEqual(points[:, 0].min(), -0.5, delta=0.01)
    test.assertAlmostEqual(points[:, 0].max(), 0.5, delta=0.01)
    test.assertAlmostEqual(points[:, 1].min(), 0.0, delta=0.01)
    test.assertAlmostEqual(outline["aspect"], points[:, 1].max() - points[:, 1].min(), delta=0.01)


def run_quietly(argv: list[str]) -> int:
    """Run the CLI with its console output captured, so the test log stays readable."""
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return trace_logo.main(argv)


class TraceSyntheticTest(unittest.TestCase):
    def test_disc_with_square_hole_gives_one_outer_and_one_hole(self) -> None:
        outline = trace_logo.extract_contours(disc_with_square_hole())
        outers, holes = split_kinds(outline)
        self.assertEqual((len(outers), len(holes)), (1, 1))
        disc_area = math.pi * RADIUS**2
        self.assertAlmostEqual(px_area(outers[0], outline), disc_area, delta=0.02 * disc_area)
        hole_area = HOLE_SIDE_PX**2
        self.assertAlmostEqual(px_area(holes[0], outline), hole_area, delta=0.06 * hole_area)
        self.assertGreater(ring_area(outers[0]["points"]), 0)
        self.assertLess(ring_area(holes[0]["points"]), 0)

    def test_noise_specks_and_pinholes_are_ignored(self) -> None:
        outline = trace_logo.extract_contours(disc_with_noise())
        outers, holes = split_kinds(outline)
        self.assertEqual((len(outers), len(holes)), (1, 1))
        hole_area = HOLE_SIDE_PX**2
        self.assertAlmostEqual(px_area(holes[0], outline), hole_area, delta=0.06 * hole_area)

    def test_soft_edge_traces_at_the_fifty_percent_radius(self) -> None:
        outline = trace_logo.extract_contours(soft_disc())
        outers, holes = split_kinds(outline)
        self.assertEqual((len(outers), len(holes)), (1, 0))
        disc_area = math.pi * RADIUS**2
        self.assertAlmostEqual(px_area(outers[0], outline), disc_area, delta=0.04 * disc_area)

    def test_output_frame_is_unit_wide_centred_with_bottom_at_zero(self) -> None:
        assert_normalised(self, trace_logo.extract_contours(disc_with_square_hole()))
        assert_normalised(self, trace_logo.extract_contours(two_islands()))

    def test_no_ring_repeats_its_first_point_at_the_end(self) -> None:
        for contour in trace_logo.extract_contours(two_islands())["contours"]:
            self.assertNotEqual(contour["points"][0], contour["points"][-1])

    def test_outers_come_first_largest_first_then_holes(self) -> None:
        outline = trace_logo.extract_contours(two_islands())
        self.assertEqual([c["kind"] for c in outline["contours"]], ["outer", "outer", "hole"])
        self.assertGreater(outline["contours"][0]["area"], outline["contours"][1]["area"])

    def test_numbers_are_rounded_to_five_decimals_and_areas_to_six(self) -> None:
        outline = trace_logo.extract_contours(disc_with_square_hole())
        for contour in outline["contours"]:
            self.assertEqual(contour["area"], round(contour["area"], 6))
            for point in contour["points"]:
                self.assertEqual(point, [round(value, 5) for value in point])

    def test_same_input_gives_identical_dicts_and_bytes(self) -> None:
        rgba = disc_with_square_hole()
        self.assertEqual(trace_logo.extract_contours(rgba), trace_logo.extract_contours(rgba))
        with tempfile.TemporaryDirectory() as tmp:
            png = Path(tmp) / "disc.png"
            Image.fromarray(rgba).save(png)
            first, second = Path(tmp) / "first.json", Path(tmp) / "second.json"
            self.assertEqual(run_quietly([str(png), str(first)]), 0)
            self.assertEqual(run_quietly([str(png), str(second)]), 0)
            self.assertEqual(first.read_bytes(), second.read_bytes())

    def test_json_names_its_source_and_uses_lf_endings(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            png = Path(tmp) / "disc.png"
            Image.fromarray(disc_with_square_hole()).save(png)
            out = Path(tmp) / "outline.json"
            self.assertEqual(run_quietly([str(png), str(out)]), 0)
            raw = out.read_bytes()
            source = json.loads(raw)["source"]
            expected_sha = hashlib.sha256(png.read_bytes()).hexdigest()
        self.assertEqual(
            source,
            {"file": str(png).replace("\\", "/"), "sha256": expected_sha, "width": SIZE, "height": SIZE},
        )
        self.assertNotIn(b"\r", raw)
        self.assertTrue(raw.endswith(b"\n"))

    def test_overlay_is_written_at_source_size(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            png = Path(tmp) / "disc.png"
            Image.fromarray(disc_with_square_hole()).save(png)
            overlay = Path(tmp) / "overlay.png"
            code = run_quietly([str(png), str(Path(tmp) / "outline.json"), "--overlay", str(overlay)])
            self.assertEqual(code, 0)
            with Image.open(overlay) as image:
                self.assertEqual(image.size, (SIZE, SIZE))


class TraceFailureTest(unittest.TestCase):
    def test_missing_input_returns_two(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            absent = Path(tmp) / "absent.png"
            self.assertEqual(run_quietly([str(absent), str(Path(tmp) / "outline.json")]), 2)

    def test_image_without_an_outer_contour_returns_three_and_writes_nothing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            blank = Path(tmp) / "blank.png"
            Image.fromarray(np.zeros((64, 64, 4), dtype=np.uint8)).save(blank)
            out = Path(tmp) / "outline.json"
            self.assertEqual(run_quietly([str(blank), str(out)]), 3)
            self.assertFalse(out.exists())


@unittest.skipUnless(LOGO_PNG.is_file(), "brand logo PNG is not in this checkout")
class RealLogoTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.outline = trace_logo.extract_contours(trace_logo.decode_rgba(LOGO_PNG.read_bytes()))
        cls.outers, cls.holes = split_kinds(cls.outline)

    def test_one_outer_contour_and_at_least_one_hole(self) -> None:
        self.assertEqual(len(self.outers), 1)
        self.assertGreaterEqual(len(self.holes), 1)

    def test_largest_hole_is_the_star_in_the_lower_right(self) -> None:
        star = max(self.holes, key=lambda contour: contour["area"])
        centre_x, centre_y = np.mean(star["points"], axis=0)
        self.assertGreater(centre_x, 0)
        self.assertLess(centre_y, self.outline["aspect"] / 2)

    def test_logo_is_normalised_and_roughly_square(self) -> None:
        assert_normalised(self, self.outline)
        self.assertGreaterEqual(self.outline["aspect"], 0.80)
        self.assertLessEqual(self.outline["aspect"], 1.15)

    def test_point_counts_are_sane_and_no_speck_became_a_hole(self) -> None:
        self.assertGreaterEqual(len(self.outers[0]["points"]), 300)
        self.assertLessEqual(len(self.outers[0]["points"]), 4000)
        for hole in self.holes:
            self.assertGreaterEqual(hole["area"], 0.0005)

    def test_traced_area_matches_the_alpha_silhouette(self) -> None:
        rgba = trace_logo.decode_rgba(LOGO_PNG.read_bytes())
        silhouette = int(np.count_nonzero(rgba[:, :, 3] >= trace_logo.DEFAULT_THRESHOLD))
        box = self.outline["bbox_px"]
        net_area = sum(c["area"] if c["kind"] == "outer" else -c["area"] for c in self.outline["contours"])
        self.assertAlmostEqual(net_area * (box["x1"] - box["x0"]) ** 2 / silhouette, 1.0, delta=0.01)


if __name__ == "__main__":
    unittest.main()
