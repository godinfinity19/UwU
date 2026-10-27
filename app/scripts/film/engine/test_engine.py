"""The engine's promises, checked: the limiter holds its ceiling and never boosts, a master lands on
its loudness target, the baked grade matches the exact one, the brand ease is the brand's curve, a
fire's flicker stays within its amount, and a still with no move comes back pixel for pixel.

    python -m unittest discover -s app/scripts/film/engine -p "test_*.py"
"""
import sys
import unittest
from pathlib import Path

import numpy as np
import pyloudnorm as pyln

sys.path.insert(0, str(Path(__file__).resolve().parent))
from grade import Look  # noqa: E402
from mix import db, limit, master, true_peak_db  # noqa: E402
from sources import Move, brand_ease, flicker_gain  # noqa: E402

SR = 48000
rng = np.random.default_rng(3)


def tone(seconds, peak_db, hz=997.0):
    t = np.arange(int(seconds * SR)) / SR
    x = np.sin(2 * np.pi * hz * t) * db(peak_db)
    return np.stack([x, x * 0.8], axis=1).astype(np.float32)


class Limiter(unittest.TestCase):
    def test_holds_the_ceiling_on_hot_inter_sample_peaks(self):
        # a 0 dBFS tone near a quarter of the sample rate overshoots between samples
        x = tone(1.0, 3.0, hz=11025.5)
        y = limit(x, SR, -1.0)
        self.assertLessEqual(true_peak_db(y, SR), -0.95)

    def test_only_ever_turns_down(self):
        x = tone(1.0, -12.0)
        y = limit(x, SR, -1.0)
        np.testing.assert_allclose(y, x, atol=1e-6)


class Master(unittest.TestCase):
    def test_lands_on_the_target_under_the_peak(self):
        noise = rng.standard_normal((SR * 6, 2)).astype(np.float32) * 0.05
        mix = noise + tone(6.0, -20.0)
        out = master(mix, SR, -14.0, -1.0)
        self.assertAlmostEqual(pyln.Meter(SR).integrated_loudness(out), -14.0, delta=0.3)
        self.assertLessEqual(true_peak_db(out, SR), -1.0)


class Grade(unittest.TestCase):
    def test_baked_tables_match_the_exact_path(self):
        params = {"transfer": "srgb", "exposure": 0.12, "contrast": 1.09, "pivot": 0.42, "saturation": 1.04,
                  "density": 0.06, "shadow_tint": [-0.008, 0.002, 0.014], "highlight_tint": [0.012, 0.004, -0.008],
                  "halation": {"threshold": 0.62, "sigma": 7, "strength": 0.10, "tint": [1.0, 0.52, 0.48]},
                  "bloom": {"threshold": 0.78, "sigma": 26, "strength": 0.05}}
        look = Look(params, 64, 48)
        img = rng.random((48, 64, 3)).astype(np.float32)
        self.assertLess(float(np.abs(look.apply(img) - look.reference(img)).max()), 2e-3)


class Ease(unittest.TestCase):
    def test_is_the_brand_curve(self):
        self.assertAlmostEqual(brand_ease(0.0), 0.0, places=6)
        self.assertAlmostEqual(brand_ease(1.0), 1.0, places=6)
        values = [brand_ease(t) for t in np.linspace(0, 1, 50)]
        self.assertTrue(all(b >= a for a, b in zip(values, values[1:])))
        self.assertGreater(brand_ease(0.25), 0.6)   # fast out, long settle: cubic-bezier(.32,.72,0,1)


class Flicker(unittest.TestCase):
    def test_breathes_within_its_amount_and_repeats(self):
        spec = {"amount": 0.1}
        gains = np.array([flicker_gain(i, spec) for i in range(240)])
        self.assertTrue(((gains >= 0.9 - 1e-9) & (gains <= 1.1 + 1e-9)).all())
        self.assertGreater(gains.std(), 0.02)                     # it moves
        self.assertEqual(flicker_gain(17, spec), flicker_gain(17, spec))   # and the same frame is the same picture


class StillMove(unittest.TestCase):
    def test_no_move_returns_the_plate(self):
        plate = rng.random((60, 80, 3)).astype(np.float32)
        move = Move({}, (80, 60), (80, 60), 24)
        np.testing.assert_allclose(move.warp(move.prepare(plate), 7), plate, atol=1e-5)


if __name__ == "__main__":
    unittest.main()
