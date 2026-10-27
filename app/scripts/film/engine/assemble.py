"""Assemble a commercial's picture from an edit list: frame-accurate cuts, dissolves, sub-pixel
camera moves on stills, overlays, the grade, grain, QC, and the encodes.

Edit list (JSON):
{
  "fps": 24, "width": 1920, "height": 804,
  "look": "looks/warm_night.json",                  # see grade.py
  "audio": "mix/mix_web.wav",                       # optional, muxed into every output
  "shots": [
    {"id": "s01", "frames": 72, "source": {"type": "sequence", "pattern": "r/s01/%04d.png", "start": 1}},
    {"id": "s02", "frames": 96, "transition_in": {"type": "dissolve", "frames": 12},
     "source": {"type": "still", "file": "r/s02.png",
                "move": {"from": {"scale": 1.0, "cx": 0.5, "cy": 0.5}, "to": {"scale": 1.08, "cx": 0.52, "cy": 0.49}, "ease": "inOutSine"}}},
    {"id": "s03", "frames": 48, "source": {"type": "video", "file": "ui.mp4", "in_frame": 0}},
    {"id": "end", "frames": 96, "grade": false, "source": {"type": "image", "file": "endcard.png"},
     "overlays": [{"file": "line.png", "from": 18, "fade_in": 12}]}
  ],
  "outputs": [{"name": "master", "codec": "prores"}, {"name": "web", "codec": "h264"}]
}
Usage: python assemble.py edit.json out_dir
"""
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from grade import Look  # noqa: E402
from sources import Carve, Flow, Glass, Zoom  # noqa: E402

EASES = {
    "linear": lambda t: t,
    "inOutSine": lambda t: 0.5 - 0.5 * np.cos(np.pi * t),
    "outCubic": lambda t: 1 - (1 - t) ** 3,
    "inOutCubic": lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2,
}


def read_image(path):
    """Any PNG/TIFF/EXR to float32 RGB in 0..1 (display-referred); 16-bit stays 16-bit."""
    img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise FileNotFoundError(path)
    alpha = None
    if img.ndim == 3 and img.shape[2] == 4:
        alpha = img[:, :, 3]
        img = img[:, :, :3]
    scale = {np.dtype(np.uint8): 255.0, np.dtype(np.uint16): 65535.0}.get(img.dtype, 1.0)
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32) / scale
    if alpha is not None:
        alpha = alpha.astype(np.float32) / scale
    return rgb, alpha


class Still:
    """A high-resolution still moved like a camera: area-downscaled once to 1.25x the frame, then
    warped per frame with Lanczos at a sub-pixel position (no integer stepping, no shimmer)."""

    def __init__(self, src, width, height, frames, handle):
        img, _ = read_image(src["file"])
        aspect = width / height
        h, w = img.shape[:2]
        if w / h > aspect:
            w = int(h * aspect)
        else:
            h = int(w / aspect)
        y0, x0 = (img.shape[0] - h) // 2, (img.shape[1] - w) // 2
        img = img[y0:y0 + h, x0:x0 + w]
        target = (int(width * 1.25), int(height * 1.25))
        if w > target[0]:
            img = cv2.resize(img, target, interpolation=cv2.INTER_AREA)
        self.img = cv2.GaussianBlur(img, (0, 0), 0.35)
        self.size, self.frames, self.handle = (width, height), frames, handle
        move = src.get("move", {})
        self.a = {"scale": 1.0, "cx": 0.5, "cy": 0.5, **move.get("from", {})}
        self.b = {**self.a, **move.get("to", {})}
        self.ease = EASES[move.get("ease", "inOutSine")]

    def frame(self, i):
        t = self.ease(min(max(i / max(self.frames - 1, 1), 0.0), 1.0))
        s = self.a["scale"] + (self.b["scale"] - self.a["scale"]) * t
        cx = self.a["cx"] + (self.b["cx"] - self.a["cx"]) * t
        cy = self.a["cy"] + (self.b["cy"] - self.a["cy"]) * t
        sh, sw = self.img.shape[:2]
        w, h = self.size
        k = (w / sw) * s
        m = np.array([[k, 0, w / 2 - k * cx * sw], [0, k, h / 2 - k * cy * sh]], np.float32)
        return cv2.warpAffine(self.img, m, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT)


class Sequence:
    def __init__(self, src, width, height, frames, handle):
        self.pattern, self.start, self.size = src["pattern"], src.get("start", 1), (width, height)

    def frame(self, i):
        path = self.pattern % (self.start + i)
        if not Path(path).exists():
            raise FileNotFoundError(f"missing frame {path}: render handles for dissolves")
        img, _ = read_image(path)
        if (img.shape[1], img.shape[0]) != self.size:
            img = cv2.resize(img, self.size, interpolation=cv2.INTER_AREA)
        return img


class Video:
    """Decodes 16-bit RGB through ffmpeg from `in_frame` on, sequentially."""

    def __init__(self, src, width, height, frames, handle):
        self.size, fps = (width, height), src.get("fps", 24)
        start = src.get("in_frame", 0) / fps
        self.proc = subprocess.Popen(
            ["ffmpeg", "-v", "error", "-ss", f"{start:.4f}", "-i", src["file"], "-vf",
             f"scale={width}:{height}:flags=lanczos,fps={fps}", "-f", "rawvideo", "-pix_fmt", "rgb48le", "-"],
            stdout=subprocess.PIPE)
        self.last, self.cursor = None, 0

    def frame(self, i):
        w, h = self.size
        while self.cursor <= i:
            buf = self.proc.stdout.read(w * h * 6)
            if len(buf) < w * h * 6:
                break
            self.last = np.frombuffer(buf, np.uint16).reshape(h, w, 3).astype(np.float32) / 65535.0
            self.cursor += 1
        return self.last


class Image(Still):
    def __init__(self, src, width, height, frames, handle):
        super().__init__({**src, "move": {}}, width, height, frames, handle)


class Color:
    def __init__(self, src, width, height, frames, handle):
        self.img = np.ones((height, width, 3), np.float32) * np.array(src.get("rgb", [0, 0, 0]), np.float32)

    def frame(self, i):
        return self.img


SOURCES = {"still": Still, "sequence": Sequence, "video": Video, "image": Image, "color": Color,
           "flow": Flow, "carve": Carve, "glass": Glass, "zoom": Zoom}


def overlay(base, ov, i, width, height, cache):
    """Composites a PNG (premultiplied by its alpha) with a fade in/out window, in display space."""
    if ov["file"] not in cache:
        rgb, alpha = read_image(ov["file"])
        if (rgb.shape[1], rgb.shape[0]) != (width, height):
            rgb = cv2.resize(rgb, (width, height), interpolation=cv2.INTER_AREA)
            alpha = cv2.resize(alpha, (width, height), interpolation=cv2.INTER_AREA) if alpha is not None else None
        cache[ov["file"]] = (rgb, alpha if alpha is not None else np.ones(rgb.shape[:2], np.float32))
    rgb, alpha = cache[ov["file"]]
    start, end = ov.get("from", 0), ov.get("to", 10 ** 9)
    if not start <= i < end:
        return base
    k = 1.0
    if ov.get("fade_in"):
        k = min(k, EASES["inOutSine"](min((i - start) / ov["fade_in"], 1.0)))
    if ov.get("fade_out"):
        k = min(k, EASES["inOutSine"](min((end - 1 - i) / ov["fade_out"], 1.0)))
    a = (alpha * k)[:, :, None]
    return base * (1 - a) + rgb * a


def render_frames(edit, look):
    """Yields every timeline frame as float32 RGB, graded, with dissolves drawn from tail handles."""
    w, h = edit["width"], edit["height"]
    shots, cache = edit["shots"], {}
    sources = [SOURCES[s["source"]["type"]](s["source"], w, h, s["frames"], 0) for s in shots]
    frame_no = 0
    for k, shot in enumerate(shots):
        tr = shot.get("transition_in", {"type": "cut"})
        for i in range(shot["frames"]):
            img = sources[k].frame(i)
            late = shot.get("grade_overlays_after", False)
            if not late:
                for ov in shot.get("overlays", []):
                    img = overlay(img, ov, i, w, h, cache)
            if shot.get("grade", True):
                img = look.apply(img, frame_no)
            if late:                       # type is set after the grade so its ink stays exact
                for ov in shot.get("overlays", []):
                    img = overlay(img, ov, i, w, h, cache)
            if tr["type"] == "dissolve" and i < tr["frames"] and k > 0:
                prev = sources[k - 1].frame(shots[k - 1]["frames"] + i)
                for ov in shots[k - 1].get("overlays", []):
                    prev = overlay(prev, ov, shots[k - 1]["frames"] + i, w, h, cache)
                if shots[k - 1].get("grade", True):
                    prev = look.apply(prev, frame_no)
                t = EASES["inOutSine"]((i + 0.5) / tr["frames"])
                img = prev * (1 - t) + img * t
            if tr["type"] == "dip" and i < tr["frames"]:
                img = img * EASES["inOutSine"]((i + 0.5) / tr["frames"])
            if shot.get("finish", True):
                img = look.finish(np.clip(img, 0.0, 1.0), frame_no)
            transitioning = tr["type"] in ("dissolve", "dip") and i < tr["frames"] + 1
            yield frame_no, shot["id"], np.clip(img, 0.0, 1.0), transitioning
            frame_no += 1


ENCODES = {
    "prores": (["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-vendor", "apl0"],
               ["-c:a", "pcm_s24le"], "mov"),
    "h264": (["-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-tune", "film",
              "-movflags", "+faststart"], ["-c:a", "aac", "-b:a", "320k"], "mp4"),
    "h264_preview": (["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
                      "-movflags", "+faststart"], ["-c:a", "aac", "-b:a", "256k"], "mp4"),
    "h265": (["-c:v", "libx265", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1",
              "-movflags", "+faststart"], ["-c:a", "aac", "-b:a", "320k"], "mp4"),
}
COLOR_TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]


def encoder(edit, out_dir, output):
    vcodec, acodec, ext = ENCODES[output["codec"]]
    w, h, fps = edit["width"], edit["height"], edit["fps"]
    pad = output.get("pad_to")
    vf = ["scale=out_color_matrix=bt709:out_range=tv"]
    if pad:
        vf.insert(0, f"pad={pad[0]}:{pad[1]}:(ow-iw)/2:(oh-ih)/2:black")
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb48le", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-"]
    if edit.get("audio"):
        cmd += ["-i", edit["audio"], "-map", "0:v", "-map", "1:a"] + acodec + ["-shortest"]
    cmd += ["-vf", ",".join(vf)] + vcodec + COLOR_TAGS + [str(Path(out_dir) / f"{output['name']}.{ext}")]
    return subprocess.Popen(cmd, stdin=subprocess.PIPE)


def qc_record(prev, img, shot, prev_shot, transitioning, stats):
    """Flags frames that jump inside a shot (a stray frame, a flicker, a pop) for review.
    Cuts and transition frames change on purpose, so they are not compared."""
    small = cv2.resize(img, (240, 100), interpolation=cv2.INTER_AREA)
    if prev is not None and shot == prev_shot and not transitioning:
        stats.append(float(np.abs(small - prev).mean()))
    else:
        stats.append(None)
    return small


def main(edit_path, out_dir):
    edit = json.loads(Path(edit_path).read_text())
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    look = Look.load(edit.get("look"), edit["width"], edit["height"])
    procs = [encoder(edit, out, o) for o in edit.get("outputs", [{"name": "web", "codec": "h264"}])]
    sheet, diffs, prev, prev_shot, shot_of = [], [], None, None, []
    for n, shot, img, transitioning in render_frames(edit, look):
        buf = (img * 65535.0 + 0.5).astype(np.uint16).tobytes()
        for p in procs:
            p.stdin.write(buf)
        prev, prev_shot = qc_record(prev, img, shot, prev_shot, transitioning, diffs), shot
        shot_of.append(shot)
        if n % edit["fps"] == 0:
            sheet.append((cv2.resize(img, (384, 161), interpolation=cv2.INTER_AREA) * 255).astype(np.uint8))
    for p in procs:
        p.stdin.close()
        p.wait()
    cols = 6
    rows = [np.hstack(sheet[i:i + cols] + [np.zeros_like(sheet[0])] * (cols - len(sheet[i:i + cols]))) for i in range(0, len(sheet), cols)]
    cv2.imwrite(str(out / "contact_sheet.png"), cv2.cvtColor(np.vstack(rows), cv2.COLOR_RGB2BGR))
    values = [d for d in diffs if d is not None]
    if values:
        median = float(np.median(values))
        spikes = [(i, shot_of[i], round(d, 4)) for i, d in enumerate(diffs) if d is not None and d > max(6 * median, 0.02)]
        report = {"frames": len(diffs), "median_frame_change": round(median, 5), "spikes_inside_shots": spikes}
        (out / "qc.json").write_text(json.dumps(report, indent=1))
        print(json.dumps(report)[:600])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
