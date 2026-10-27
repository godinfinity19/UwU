"""The look: a colourist's fixed node tree in code.

Order (as in a Resolve tree): input transfer -> exposure/balance -> CDL and contrast in a log
space (ACEScct curve) -> saturation and density -> split toning -> halation and bloom in linear
light -> output transfer. Vignette and grain belong to the finished frame, so `finish` runs once
after compositing (a dissolve between two grained frames would halve the grain).

Look file (JSON, every key optional):
{
  "transfer": "srgb" | "bt1886",
  "exposure": 0.0, "white_balance": [1.0, 1.0, 1.0],
  "slope": [1,1,1], "offset": [0,0,0], "power": [1,1,1],
  "contrast": 1.0, "pivot": 0.4135,
  "saturation": 1.0, "density": 0.0,
  "shadow_tint": [0,0,0], "highlight_tint": [0,0,0],
  "halation": {"threshold": 0.75, "sigma": 9, "strength": 0.06, "tint": [1.0, 0.4, 0.2]},
  "bloom": {"threshold": 0.9, "sigma": 36, "strength": 0.04},
  "vignette": 0.12,
  "grain": {"amount": 0.016, "size": 1.2, "chroma": 0.25, "seed": 7}
}
"""
import json
from pathlib import Path

import cv2
import numpy as np

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
CCT_BREAK_LIN, CCT_BREAK_LOG = 0.0078125, 0.155251141552511
CCT_A, CCT_B = 10.5402377416545, 0.0729055341958355


def to_cct(lin):
    lin = np.maximum(lin, 1e-10)
    return np.where(lin <= CCT_BREAK_LIN, CCT_A * lin + CCT_B, (np.log2(lin) + 9.72) / 17.52)


def from_cct(cct):
    return np.where(cct <= CCT_BREAK_LOG, (cct - CCT_B) / CCT_A, np.exp2(cct * 17.52 - 9.72))


def decode(v, transfer):
    if transfer == "bt1886":
        return np.power(np.maximum(v, 0.0), 2.4)
    return np.where(v <= 0.04045, v / 12.92, np.power((np.maximum(v, 0.0) + 0.055) / 1.055, 2.4))


def encode(lin, transfer):
    lin = np.maximum(lin, 0.0)
    if transfer == "bt1886":
        return np.power(lin, 1 / 2.4)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def shoulder(lin, start=0.8):
    """Rolls values above `start` smoothly toward 1.0 so a pushed highlight never clips hard."""
    over = np.maximum(lin - start, 0.0)
    span = 1.0 - start
    return np.where(lin > start, start + span * (1 - np.exp(-over / span)), lin)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


LUT_SIZE = 65536
LOG_LO, LOG_HI = -0.2, 1.6
LIN_MAX = 4.0


class Look:
    """Every per-channel step is baked once into 16-bit lookup tables (one gather per channel
    instead of a dozen transcendental passes over 1.5 million pixels); cross-channel steps
    (split tone, saturation, density, glows) run per frame. `reference` keeps the slow exact
    path for testing the tables against."""

    def __init__(self, params, width, height):
        self.p, self.size = params, (width, height)
        self._bake()
        yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
        r = np.hypot((xx - width / 2) / (width / 2), (yy - height / 2) / (height / 2)) / np.sqrt(2)
        linear_falloff = 1.0 - params.get("vignette", 0.0) * smoothstep(0.35, 1.0, r)
        # Applied to display-encoded pixels: a linear-light gain g is a display gain of g^(1/2.4).
        self.vignette = np.power(linear_falloff, 1 / 2.4)[:, :, None].astype(np.float32)

    @classmethod
    def load(cls, path_or_dict, width, height):
        if path_or_dict is None:
            return cls({}, width, height)
        params = path_or_dict if isinstance(path_or_dict, dict) else json.loads(Path(path_or_dict).read_text())
        return cls(params, width, height)

    def _primary(self, img):
        """Input transfer, exposure, balance, CDL and contrast: all per channel."""
        p = self.p
        lin = decode(img, p.get("transfer", "srgb")) * (2.0 ** p.get("exposure", 0.0)) * np.array(p.get("white_balance", [1, 1, 1]), np.float32)
        log = to_cct(lin)
        log = log * np.array(p.get("slope", [1, 1, 1]), np.float32) + np.array(p.get("offset", [0, 0, 0]), np.float32)
        log = np.power(np.clip(log, 1e-6, None), np.array(p.get("power", [1, 1, 1]), np.float32))
        pivot = p.get("pivot", 0.4135)
        return (log - pivot) * p.get("contrast", 1.0) + pivot

    def _bake(self):
        tf = self.p.get("transfer", "srgb")
        codes = np.linspace(0.0, 1.0, LUT_SIZE, dtype=np.float32)
        self.pre = np.ascontiguousarray(self._primary(np.repeat(codes[:, None, None], 3, axis=2))[:, 0, :].T)
        self.from_log = from_cct(np.linspace(LOG_LO, LOG_HI, LUT_SIZE, dtype=np.float32)).astype(np.float32)
        self.post = encode(shoulder(LIN_MAX * codes ** 2), tf).astype(np.float32)

    def apply(self, img, frame_no=0):
        """Colour only; call `finish` on the composited frame."""
        idx = (np.clip(img, 0.0, 1.0) * (LUT_SIZE - 1) + 0.5).astype(np.uint16)
        log = np.stack([self.pre[c][idx[:, :, c]] for c in range(3)], axis=2)
        return self._cross_channel(log, tables=True)

    def reference(self, img):
        return self._cross_channel(self._primary(img), tables=False)

    def _cross_channel(self, log, tables):
        p, tf = self.p, self.p.get("transfer", "srgb")
        luma_log = (log * LUMA).sum(axis=2, keepdims=True)
        log = log + np.array(p.get("shadow_tint", [0, 0, 0]), np.float32) * (1 - smoothstep(0.2, 0.45, luma_log))
        log = log + np.array(p.get("highlight_tint", [0, 0, 0]), np.float32) * smoothstep(0.45, 0.7, luma_log)
        if tables:
            k = ((np.clip(log, LOG_LO, LOG_HI) - LOG_LO) * ((LUT_SIZE - 1) / (LOG_HI - LOG_LO)) + 0.5).astype(np.uint16)
            lin = self.from_log[k]
        else:
            lin = from_cct(log)
        y = (lin * LUMA).sum(axis=2, keepdims=True)
        lin = y + p.get("saturation", 1.0) * (lin - y)
        if p.get("density"):
            chroma = np.clip(lin.max(axis=2, keepdims=True) - lin.min(axis=2, keepdims=True), 0, 1)
            lin = lin * (1 - p["density"] * chroma)
        for key, neutral in (("halation", False), ("bloom", True)):
            fx = p.get(key)
            if fx:
                bright = np.maximum((lin * LUMA).sum(axis=2, keepdims=True) - fx.get("threshold", 0.8), 0.0)
                glow = self._glow((lin * bright).astype(np.float32), fx.get("sigma", 10))
                tint = np.ones(3, np.float32) if neutral else np.array(fx.get("tint", [1, 0.4, 0.2]), np.float32)
                lin = lin + glow * tint * fx.get("strength", 0.05)
        if tables:
            # Square-root spacing puts most table entries in the shadows, where banding would show.
            k = (np.sqrt(np.clip(lin, 0.0, LIN_MAX) / LIN_MAX) * (LUT_SIZE - 1) + 0.5).astype(np.uint16)
            return self.post[k]
        return encode(shoulder(lin), tf).astype(np.float32)

    def _glow(self, light, sigma):
        """A wide blur is low-frequency by nature, so it is computed at quarter resolution
        (sixteen times fewer pixels) and scaled back; the result is indistinguishable."""
        w, h = self.size
        small = cv2.resize(light, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
        small = cv2.GaussianBlur(small, (0, 0), max(sigma / 4, 0.5))
        return cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC).reshape(h, w, -1)

    GRAIN_POOL, GRAIN_MARGIN = 12, 96

    def _grain_field(self, frame_no, g):
        """Twelve oversized grain plates are made once; each frame reads a different plate at a
        different offset, so no two neighbouring frames share a pattern and nothing visibly loops."""
        w, h = self.size
        if not hasattr(self, "_plates"):
            rng = np.random.default_rng(g.get("seed", 7))
            m = self.GRAIN_MARGIN
            self._plates = []
            for _ in range(self.GRAIN_POOL):
                mono = cv2.GaussianBlur(rng.standard_normal((h + m, w + m), dtype=np.float32), (0, 0), 0.5 * g.get("size", 1.2))
                mono /= mono.std() + 1e-6
                # Colour grain is softer than luma grain on film, so half resolution is faithful.
                colour = rng.standard_normal(((h + m) // 2, (w + m) // 2, 3), dtype=np.float32)
                colour = cv2.resize(cv2.GaussianBlur(colour, (0, 0), 0.4 * g.get("size", 1.2)), (w + m, h + m), interpolation=cv2.INTER_LINEAR)
                colour /= colour.std() + 1e-6
                self._plates.append((mono, colour))
        mono, colour = self._plates[(frame_no * 5) % self.GRAIN_POOL]
        rng = np.random.default_rng(frame_no * 7919 + 13)
        oy, ox = rng.integers(0, self.GRAIN_MARGIN, 2)
        return mono[oy:oy + h, ox:ox + w], colour[oy:oy + h, ox:ox + w]

    def finish(self, img, frame_no):
        p = self.p
        out = img * self.vignette if p.get("vignette") else img
        g = p.get("grain")
        if g:
            w, h = self.size
            mono, colour = self._grain_field(frame_no, g)
            y = (out * LUMA).sum(axis=2, keepdims=True)
            weight = 0.35 + 2.6 * y * (1 - y)
            out = out + g.get("amount", 0.015) * weight * (mono[:, :, None] + g.get("chroma", 0.25) * colour)
        return np.clip(out, 0.0, 1.0).astype(np.float32)
