"""Picture sources that are composited, not just read: light arriving through the channels,
a glass pane carrying the real product screen, and the god's-eye pull-out through nested plates.

Every source answers frame(i) with float32 RGB, display-referred, at the output size.
"""
import cv2
import numpy as np
from scipy import ndimage

EASES = {
    "linear": lambda t: t,
    "inOutSine": lambda t: 0.5 - 0.5 * np.cos(np.pi * t),
    "outCubic": lambda t: 1 - (1 - t) ** 3,
    "inCubic": lambda t: t ** 3,
}


def brand_ease(t):
    """cubic-bezier(.32,.72,0,1), the brand's one easing, solved for y at x = t."""
    t = float(np.clip(t, 0, 1))
    lo, hi = 0.0, 1.0
    for _ in range(40):
        s = (lo + hi) / 2
        x = 3 * (1 - s) ** 2 * s * 0.32 + 3 * (1 - s) * s ** 2 * 0.0 + s ** 3
        lo, hi = (s, hi) if x < t else (lo, s)
    s = (lo + hi) / 2
    return 3 * (1 - s) ** 2 * s * 0.72 + 3 * (1 - s) * s ** 2 * 1.0 + s ** 3


EASES["brand"] = brand_ease


def read(path):
    img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(path)
    if img.ndim == 3 and img.shape[2] == 4:
        img = img[:, :, :3]
    scale = {np.dtype(np.uint8): 255.0, np.dtype(np.uint16): 65535.0}.get(img.dtype, 1.0)
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32) / scale


def read_exr(path):
    """Float RGB from an EXR through OpenImageIO (OpenCV's pip wheels are built without EXR)."""
    import OpenImageIO as oiio
    inp = oiio.ImageInput.open(str(path))
    if inp is None:
        raise FileNotFoundError(path)
    spec = inp.spec()
    px = np.asarray(inp.read_image(oiio.FLOAT)).reshape(spec.height, spec.width, spec.nchannels)
    inp.close()
    return px[:, :, :3].astype(np.float32)


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


class Move:
    """A camera move on a plate: scale and centre eased between two states, warped with Lanczos
    at a sub-pixel position. The plate is area-downscaled once so the warp never aliases."""

    def __init__(self, move, plate_size, out_size, frames):
        self.a = {"scale": 1.0, "cx": 0.5, "cy": 0.5, **move.get("from", {})}
        self.b = {**self.a, **move.get("to", {})}
        self.ease = EASES[move.get("ease", "inOutSine")]
        self.frames, self.out = frames, out_size
        pw, ph = plate_size
        ow, oh = out_size
        self.prescale = min(1.0, (ow * 1.25) / pw)

    def prepare(self, plate):
        if self.prescale < 0.999:
            h, w = plate.shape[:2]
            plate = cv2.resize(plate, (int(w * self.prescale), int(h * self.prescale)), interpolation=cv2.INTER_AREA)
        return plate

    def warp(self, plate, i, interp=cv2.INTER_LANCZOS4):
        t = self.ease(min(max(i / max(self.frames - 1, 1), 0.0), 1.0))
        s = self.a["scale"] + (self.b["scale"] - self.a["scale"]) * t
        cx = self.a["cx"] + (self.b["cx"] - self.a["cx"]) * t
        cy = self.a["cy"] + (self.b["cy"] - self.a["cy"]) * t
        ph, pw = plate.shape[:2]
        ow, oh = self.out
        k = (ow / pw) * s
        m = np.array([[k, 0, ow / 2 - k * cx * pw], [0, k, oh / 2 - k * cy * ph]], np.float32)
        return cv2.warpAffine(plate, m, (ow, oh), flags=interp, borderMode=cv2.BORDER_REFLECT)


def flicker_gain(i, spec):
    """A fire's breathing at frame i: three incommensurate sines (1.3, 2.9 and 4.7 Hz, each at
    least five frames a cycle at 24 fps, so it breathes instead of strobing); 1 +/- spec["amount"]."""
    s = i / spec.get("fps", 24)
    wave = (0.5 * np.sin(2 * np.pi * 1.3 * s + 0.7) + 0.3 * np.sin(2 * np.pi * 2.9 * s + 2.1)
            + 0.2 * np.sin(2 * np.pi * 4.7 * s + 4.4))
    return 1.0 + spec.get("amount", 0.08) * wave


class Flow:
    """Light arriving through the channels, from one lit plate, one unlit plate and the flow pass.

    Each pixel of water knows its arrival distance (flow pass: red = distance x coverage, green =
    coverage). Pixels that are not water take the arrival of the nearest water plus a small delay
    for distance, so the light's spill on the clay arrives with it. A soft front moves through
    those distances over the shot; ahead of it the unlit plate shows, behind it the lit one, and
    the fresh edge carries a little extra brightness, like water catching the light."""

    def __init__(self, src, width, height, frames, handle):
        self.lit, self.unlit = read(src["lit"]), read(src["unlit"])
        fl = read_exr(src["flow"])
        h, w = self.lit.shape[:2]
        if fl.shape[:2] != (h, w):
            fl = cv2.resize(fl, (w, h), interpolation=cv2.INTER_LINEAR)
        cov = np.clip(fl[:, :, 1], 0, 1)
        arrival = np.where(cov > 0.02, fl[:, :, 0] / np.maximum(cov, 1e-6), np.nan)
        water = cov > 0.5
        if water.any():
            dist, (iy, ix) = ndimage.distance_transform_edt(~water, return_indices=True)
            near = np.where(water, arrival, arrival[iy, ix])
            near = np.nan_to_num(near, nan=1.0)
            delay = src.get("spill_delay", 0.00012)  # metres of path per pixel of distance
            self.arrival = np.where(cov > 0.02, np.nan_to_num(arrival, nan=1.0), near + dist * delay).astype(np.float32)
        else:
            self.arrival = np.ones((h, w), np.float32)
        self.cov = cov.astype(np.float32)
        self.front = src["front"]
        self.soft = src.get("soft", 0.004)
        self.frames = frames
        self.move = Move(src.get("move", {}), (w, h), (width, height), frames)
        self.glow_tint = hexrgb(src.get("glow_tint", "#F6ADA9"))
        # a thin channel's glow is far dimmer than the channel; a wide lake's is as bright as the lake
        self.glow = src.get("glow", 0.55)
        self.edge = src.get("edge", 0.35)   # the fresh front's extra light; a wide lake holds it for long
        self.flicker = src.get("flicker")
        if self.flicker:   # only light that arrives after `from` breathes (a fire, not its channel)
            self.flicker_mask = np.clip((self.arrival - self.flicker["from"]) / 0.002, 0.0, 1.0)[:, :, None]

    def front_at(self, i):
        f = self.front
        start, end = f.get("start", 0), f.get("end", self.frames - 1)
        t = EASES[f.get("ease", "inOutSine")](min(max((i - start) / max(end - start, 1), 0.0), 1.0))
        return f["from"] + (f["to"] - f["from"]) * t

    def frame(self, i):
        front = self.front_at(i)
        alpha = np.clip((front - self.arrival) / self.soft, 0.0, 1.0)[:, :, None]
        light = (self.lit - self.unlit) * alpha
        if self.flicker:
            light = light * (1.0 + (flicker_gain(i, self.flicker) - 1.0) * self.flicker_mask)
        edge = np.exp(-((self.arrival - front + self.soft) / (self.soft * 1.5)) ** 2) * self.cov
        img = self.unlit + light + (self.lit * self.edge * edge[:, :, None]) * alpha
        h, w = img.shape[:2]
        small = cv2.resize(np.maximum(light, 0), (w // 4, h // 4), interpolation=cv2.INTER_AREA)
        glow = cv2.resize(cv2.GaussianBlur(small, (0, 0), 5.0), (w, h), interpolation=cv2.INTER_CUBIC)
        img = img + glow * self.glow_tint * self.glow
        return self.move.warp(self.move.prepare(np.clip(img, 0, 1.5)), i)


class Carve:
    """A new channel carved across the clay, then filled: before / carved-unlit / carved-lit plates
    revealed along the new channel's own arrival distances by two fronts, the tool's and the water's."""

    def __init__(self, src, width, height, frames, handle):
        self.before, self.cut, self.full = read(src["before"]), read(src["after_unlit"]), read(src["after_lit"])
        self.flow = Flow({"lit": src["after_lit"], "unlit": src["after_unlit"], "flow": src["flow"],
                          "front": {"from": 0, "to": 0}, "spill_delay": src.get("spill_delay", 0.00025)}, width, height, frames, handle)
        changed = np.abs(self.cut - self.before).max(axis=2)
        mask = cv2.GaussianBlur((changed > 0.02).astype(np.float32), (0, 0), 3)
        self.region = np.clip(mask * 3, 0, 1)[:, :, None]
        self.cut_front, self.water_front = src["carve"], src["water"]
        self.soft = src.get("soft", 0.006)
        self.frames = frames
        h, w = self.before.shape[:2]
        self.move = Move(src.get("move", {}), (w, h), (width, height), frames)

    def _front(self, f, i):
        t = EASES[f.get("ease", "inOutSine")](min(max((i - f["start"]) / max(f["end"] - f["start"], 1), 0.0), 1.0))
        return f["from"] + (f["to"] - f["from"]) * t

    def frame(self, i):
        arrival = self.flow.arrival
        cut = np.clip((self._front(self.cut_front, i) - arrival) / self.soft, 0, 1)[:, :, None] * self.region
        wet = np.clip((self._front(self.water_front, i) - arrival) / self.soft, 0, 1)[:, :, None]
        carved = self.cut + (self.full - self.cut) * wet
        img = self.before + (carved - self.before) * np.maximum(cut, wet * self.region)
        img = np.where(self.region > 0.01, img, self.before + (self.full - self.before) * wet)
        return self.move.warp(self.move.prepare(np.clip(img, 0, 1.5)), i)


def rounded_mask(w, h, r, ss=4):
    """An anti-aliased rounded rectangle, drawn at 4x and averaged down."""
    big = np.zeros((h * ss, w * ss), np.uint8)
    R = r * ss
    cv2.rectangle(big, (R, 0), (w * ss - R, h * ss), 255, -1)
    cv2.rectangle(big, (0, R), (w * ss, h * ss - R), 255, -1)
    for cx, cy in ((R, R), (w * ss - R - 1, R), (R, h * ss - R - 1), (w * ss - R - 1, h * ss - R - 1)):
        cv2.circle(big, (cx, cy), R, 255, -1, lineType=cv2.LINE_AA)
    return cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


class Glass:
    """The real product screen on a pane of glass over the defocused clay world: a soft shadow,
    a hairline edge, a top specular, and the brand's glint crossing the pane now and then."""

    def __init__(self, src, width, height, frames, handle):
        self.size, self.frames = (width, height), frames
        bg = read(src["bg"])
        r = src.get("bg_blur", 14)
        k = np.zeros((2 * r + 1, 2 * r + 1), np.float32)
        cv2.circle(k, (r, r), r, 1.0, -1, lineType=cv2.LINE_AA)
        bg = cv2.filter2D(bg, -1, k / k.sum())
        self.bg = bg * src.get("bg_dim", 0.85)
        self.bg_move = Move(src.get("bg_move", {"from": {"scale": 1.04}, "to": {"scale": 1.08}}), (bg.shape[1], bg.shape[0]), (width, height), frames)
        self.bg = self.bg_move.prepare(self.bg)
        ui = read(src["ui"])
        x0, y0, x1, y1 = src["crop"]
        self.ui = ui[y0:y1, x0:x1]
        self.pane_w = int(width * src.get("width", 0.42))
        self.pane_h = int(self.pane_w * self.ui.shape[0] / self.ui.shape[1])
        self.ui_scaled = cv2.resize(self.ui, (self.pane_w, self.pane_h), interpolation=cv2.INTER_AREA)
        self.radius = src.get("radius", 22)
        self.mask = rounded_mask(self.pane_w, self.pane_h, self.radius)
        self.cx, self.cy = src.get("cx", 0.5), src.get("cy", 0.5)
        self.enter = src.get("enter", 14)
        self.drift = src.get("drift", 18)
        self.glint_at = src.get("glint_at", [30])

    def frame(self, i):
        w, h = self.size
        img = self.bg_move.warp(self.bg, i)
        t_in = brand_ease(min(i / max(self.enter, 1), 1.0))
        rise = (1 - t_in) * 34
        drift = -self.drift * (i / max(self.frames - 1, 1))
        x = w * self.cx - self.pane_w / 2
        y = h * self.cy - self.pane_h / 2 + rise + drift
        scale = 0.965 + 0.035 * t_in
        m = np.array([[scale, 0, x + self.pane_w * (1 - scale) / 2], [0, scale, y + self.pane_h * (1 - scale) / 2]], np.float32)
        pane = cv2.warpAffine(self.ui_scaled, m, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_CONSTANT)
        mask = cv2.warpAffine(self.mask, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        opacity = min(1.0, i / 6.0)
        shadow = cv2.GaussianBlur(cv2.warpAffine(self.mask, m + np.array([[0, 0, 0], [0, 0, 18]], np.float32), (w, h)), (0, 0), 26)
        img = img * (1 - 0.32 * shadow[:, :, None] * opacity)
        edge = np.clip(mask - cv2.erode(mask, np.ones((3, 3), np.uint8)), 0, 1)
        yy = np.arange(h, dtype=np.float32)[:, None]
        spec = np.clip(1 - (yy - y) / (self.pane_h * 0.18), 0, 1) * 0.06
        pane = pane + spec[:, :, None]
        glint = np.zeros((h, w), np.float32)
        for g in self.glint_at:
            p = (i - g) / 22.0
            if 0 <= p <= 1:
                xx = np.arange(w, dtype=np.float32)[None, :]
                band_x = x - 120 + (self.pane_w + 240) * brand_ease(p)
                d = (xx - band_x) + (yy - y) * 0.35
                glint = glint + np.exp(-(d / 26) ** 2) * 0.10
        pane = pane + glint[:, :, None] * np.array([1.0, 0.96, 0.97], np.float32)
        a = (mask * opacity)[:, :, None]
        img = img * (1 - a) + pane * a + edge[:, :, None] * 0.35 * opacity
        return np.clip(img, 0, 1)


class Zoom:
    """The god's-eye pull-out: nested orthographic plates of the same island (perfectly aligned),
    the view widening on a logarithmic ease while its centre slides from the lake to the island.
    Each frame reads the smallest plate that covers it, cross-fading near a switch. At the end the
    island can take the logo's own gradient, the clay turning into the mark."""

    def __init__(self, src, width, height, frames, handle):
        self.size, self.frames = (width, height), frames
        self.levels = []
        for lv in src["levels"]:
            img = read(lv["file"])
            pyr = [img]
            while pyr[-1].shape[1] > width * 1.6:
                pyr.append(cv2.resize(pyr[-1], (pyr[-1].shape[1] // 2, pyr[-1].shape[0] // 2), interpolation=cv2.INTER_AREA))
            self.levels.append({"pyr": pyr, "width": lv["width_m"], "c": np.array(lv["center"], np.float64),
                                "px": img.shape[1], "py": img.shape[0]})
        self.levels.sort(key=lambda l: l["width"])
        p = src["path"]
        self.w0, self.w1 = p["w_from"], p["w_to"]
        self.c0, self.c1 = np.array(p["c_from"], np.float64), np.array(p["c_to"], np.float64)
        self.ease = EASES[p.get("ease", "inOutSine")]
        self.start, self.end = p.get("start", 0), p.get("end", frames - 1)
        self.tint = src.get("tint")
        if self.tint:
            self._prepare_tint()

    def view(self, i):
        t = self.ease(min(max((i - self.start) / max(self.end - self.start, 1), 0.0), 1.0))
        wv = self.w0 * (self.w1 / self.w0) ** t
        # the centre arrives with the width (log space), so the lake stays put early on
        c = self.c0 + (self.c1 - self.c0) * (np.log(wv / self.w0) / np.log(self.w1 / self.w0))
        return wv, c

    def sample(self, lv, wv, c):
        w, h = self.size
        mpp_out = wv / w                         # metres per output pixel
        for img in lv["pyr"]:
            mpp_img = lv["width"] / img.shape[1]
            if mpp_out / mpp_img < 1.5 or img is lv["pyr"][-1]:
                break
        ih, iw = img.shape[:2]
        mpp_img = lv["width"] / iw
        k = mpp_out / mpp_img                    # image pixels per output pixel
        cx_img = iw / 2 + (c[0] - lv["c"][0]) / mpp_img
        cy_img = ih / 2 - (c[1] - lv["c"][1]) / mpp_img
        m = np.array([[1 / k, 0, w / 2 - cx_img / k], [0, 1 / k, h / 2 - cy_img / k]], np.float32)
        return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)

    def margin(self, lv, wv, c):
        """How far the view sits inside a plate, as a fraction of the plate's half-width (negative: outside)."""
        aspect = self.size[1] / self.size[0]
        hw, hh = lv["width"] / 2, lv["width"] * (lv["py"] / lv["px"]) / 2
        return min(hw - (abs(c[0] - lv["c"][0]) + wv / 2), hh - (abs(c[1] - lv["c"][1]) + wv * aspect / 2)) / hw

    def frame(self, i):
        wv, c = self.view(i)
        margins = [self.margin(lv, wv, c) for lv in self.levels]
        k = next((n for n, m in enumerate(margins) if m >= 0), len(self.levels) - 1)
        img = self.sample(self.levels[k], wv, c)
        if margins[k] < 0.10 and k + 1 < len(self.levels):
            # hand over to the next plate before this one runs out, so the switch never pops
            blend = 1 - max(margins[k], 0) / 0.10
            img = img * (1 - blend) + self.sample(self.levels[k + 1], wv, c) * blend
        if self.tint:
            img = self._apply_tint(img, i, self.levels[k], wv, c)
        return np.clip(img, 0, 1)

    def _prepare_tint(self):
        top = self.levels[-1]
        img = top["pyr"][0]
        # the island's exact silhouette comes from a mask render of the same camera; guessing it
        # from colour caught the warm bounce on the paper and drew a halo beside the island
        island = read(self.tint["mask"])[:, :, 0]
        if island.shape != img.shape[:2]:
            island = cv2.resize(island, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA)
        island = cv2.GaussianBlur(island.astype(np.float32), (0, 0), 1.0)
        ys, xs = np.nonzero(island > 0.5)
        x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        gx, gy = x0 + 0.55 * (x1 - x0), y0 + 0.40 * (y1 - y0)
        rad = 0.60 * (x1 - x0)
        yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]].astype(np.float32)
        r = np.clip(np.hypot(xx - gx, yy - gy) / rad, 0, 1)
        stops = [(0.0, "#FDEED2"), (0.25, "#FCEBCE"), (0.42, "#FCE2C7"), (0.58, "#FBD4BC"), (0.75, "#F9C4B3"), (0.92, "#F7B5AD"), (1.0, "#F6ADA9")]
        grad = np.zeros(img.shape, np.float32)
        for (p0, c0), (p1, c1) in zip(stops[:-1], stops[1:]):
            sel = (r >= p0) & (r <= p1)
            t = ((r - p0) / (p1 - p0))[sel][:, None]
            grad[sel] = hexrgb(c0) * (1 - t) + hexrgb(c1) * t
        self.tint_plate = {"island": island, "grad": grad, "level": top}

    def _apply_tint(self, img, i, lv, wv, c):
        f = self.tint
        k = EASES["brand"](min(max((i - f["start"]) / max(f["end"] - f["start"], 1), 0.0), 1.0)) * f.get("amount", 0.8)
        if k <= 0:
            return img
        top = self.tint_plate["level"]
        fake = {"pyr": [self.tint_plate["grad"]], "width": top["width"], "c": top["c"], "px": top["px"], "py": top["py"]}
        grad = self.sample(fake, wv, c)
        fake["pyr"] = [np.repeat(self.tint_plate["island"][:, :, None], 3, axis=2)]
        island = self.sample(fake, wv, c)[:, :, :1]
        lum = img.mean(axis=2, keepdims=True)
        shaded = grad * np.clip(lum / 0.42, 0.55, 1.25)
        return img * (1 - island * k) + shaded * island * k
