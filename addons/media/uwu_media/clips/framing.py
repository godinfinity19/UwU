"""Where the picture is cropped: the presenter's face found on small copies of the clip's range, and each
layout's crop rectangles derived from it, in source pixels.

Ported from the content-repost prototype, whose crops made the clips the owner has seen. `follow` is one 9:16
crop centred on the face at full height; `tight` is the same crop closer, with the eyes at the same height (the
`dynamic` layout alternates the two); `stack` puts a head-and-shoulders crop above a crop of the table. The
table is placed from the face alone: a preset for a seated presenter, not a detector of hands or cards.

The detector is YuNet (MIT) through OpenCV, imported only where a face is looked for: the geometry, and
whatever imports this module, works without it.
"""
from __future__ import annotations

import json
import shutil
import statistics
from pathlib import Path
from typing import Any, Mapping, Sequence

from ..runs import Failed
from .media import FFMPEG, run

MODEL = Path('/srv/models/face_detection_yunet.onnx')
OUT_W, OUT_H = 1080, 1920
"""The clip's frame. Every crop here is shaped to fill it, or half of it for a stacked panel."""
CLIP_ASPECT = OUT_W / OUT_H  # 9:16
PANEL_ASPECT = 9 / 8  # each stacked panel is 1080 x 960
PROXY_WIDTH = 960
PROXY_FPS = 2
PROXY_FOLDER = 'proxy'
FACES_FILE = 'faces.json'
SCORE_THRESHOLD = 0.6  # YuNet: how sure it must be of a face,
NMS_THRESHOLD = 0.3  # how far two of its boxes may overlap and stay two faces,
TOP_K = 50  # and how many boxes it keeps
MIN_FACE_FRAMES = 3  # a presenter is a face found in at least this many proxy frames,
FACE_FRAME_SHARE = 4  # and in at least one proxy frame in this many
SPREAD_FROM, SPREAD_TO = 0.05, 0.95  # the face's movement is read between these shares of its sorted positions
STATIONARY_SPREAD = 0.04  # the face centre moving less than this share of the width counts as still
FACE_SHARE_OF_TOP_PANEL = 0.55  # face height as a share of the top panel's height
FACE_CENTRE_IN_TOP_PANEL = 0.46  # where the face centre sits in the top panel, from its top
TABLE_TOP_BELOW_FACE = 0.9  # the table panel starts this many face heights under the face centre
TABLE_PANEL_MAX_WIDTH = 0.42  # of the frame's width
TIGHT_ZOOM = 1.22  # how much closer the tight shot is than the wide one
SMALLEST_SIDE = 2  # pixels: no crop is empty, so nothing is ever divided by a crop's size


def extract_proxies(media: Path, start: float, end: float, folder: Path, *, log: Path | None = None) -> list[Path]:
    """Small copies of the range's frames, two a second and 960 wide: decoding the source is the slow part of planning."""
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob('*.jpg'):
        old.unlink()
    run(FFMPEG + ['-ss', f'{start:.3f}', '-to', f'{end:.3f}', '-i', str(media), '-an',
                  '-vf', f'fps={PROXY_FPS},scale={PROXY_WIDTH}:-2', '-q:v', '5', str(folder / '%04d.jpg')], log=log)
    return sorted(folder.glob('*.jpg'))


def largest_face(boxes: Sequence[Sequence[float]] | None, width: int, height: int) -> dict[str, float] | None:
    """The largest of one frame's faces, as shares of the frame: centre, width, height. None when it has none.

    `boxes` are the detector's rows, each starting x, y, w, h in pixels. Shares, because a proxy is smaller than
    its source and the crops are drawn in the source's pixels.
    """
    if boxes is None or len(boxes) == 0:
        return None
    x, y, w, h = max(boxes, key=lambda box: box[2] * box[3])[:4]
    return {'cx': float((x + w / 2) / width), 'cy': float((y + h / 2) / height), 'w': float(w / width), 'h': float(h / height)}


def note(log: Path | None, text: str) -> None:
    """A tool's own words, kept in the run's folder: they can name paths, so they never travel in an error."""
    if log is not None:
        with open(log, 'a', encoding='utf-8') as out:
            out.write(text)


def load_opencv(model: Path) -> Any:
    """OpenCV, once the model it will load is known to be there. Asked for here, and only here, because only
    looking for a face needs it (a clip's presenter, and its poster: `poster.py`)."""
    if not model.is_file():
        raise Failed('no-face-model')
    try:
        import cv2
    except ImportError:
        raise Failed('opencv-missing') from None
    return cv2


def face_detector(cv2: Any, model: Path, size: tuple[int, int], log: Path | None) -> Any:
    """YuNet, sized for the frames it will look at. A model OpenCV cannot load is the same as none; what OpenCV said goes to the log."""
    try:
        return cv2.FaceDetectorYN.create(str(model), '', size, SCORE_THRESHOLD, NMS_THRESHOLD, TOP_K)
    except cv2.error as error:
        note(log, f'--- opencv could not load the face model\n{error}\n')
        raise Failed('no-face-model') from None


def _detect(cv2: Any, frames: Sequence[Path], model: Path, log: Path | None) -> list[dict[str, float]]:
    """The largest face of each frame that has one; the detector is made for the first frame's size."""
    found: list[dict[str, float]] = []
    detector = None
    for frame in frames:
        image = cv2.imread(str(frame))
        if image is None:
            raise Failed('proxy-unreadable')
        height, width = image.shape[:2]
        if detector is None:
            detector = face_detector(cv2, model, (width, height), log)
        _found, boxes = detector.detect(image)
        face = largest_face(boxes, width, height)
        if face is not None:
            found.append(face)
    return found


def detect_faces(frames: Sequence[Path], *, model: Path = MODEL, log: Path | None = None) -> list[dict[str, float]]:
    """The largest face of each proxy frame, as shares of the frame (see `largest_face`). Frames without one are left out."""
    return _detect(load_opencv(model), frames, model, log)


def find_faces(media: Path, start: float, end: float, folder: Path, *, model: Path = MODEL,
               log: Path | None = None) -> tuple[int, list[dict[str, float]]]:
    """How many proxy frames the range has, and the face found in each.

    The model is looked for before the slow decode, so a server without it is told at once. The proxies are
    removed once read, whatever happens: the folders of a service's last runs are kept, and a clip's proxies take
    tens of megabytes.
    """
    cv2 = load_opencv(model)
    proxies = folder / PROXY_FOLDER
    try:
        frames = extract_proxies(media, start, end, proxies, log=log)
        return len(frames), _detect(cv2, frames, model, log)
    finally:
        shutil.rmtree(proxies, ignore_errors=True)


def _even(value: float) -> int:
    return int(round(value / 2)) * 2


def _fit(x: float, y: float, w: float, h: float, frame_w: int, frame_h: int) -> list[int]:
    """A rectangle moved inside the frame and rounded to even pixels: [x, y, w, h].

    An odd last column or row is never used, so a crop's every side is even; no side is under SMALLEST_SIDE.
    """
    usable_w, usable_h = frame_w - frame_w % 2, frame_h - frame_h % 2
    w, h = max(SMALLEST_SIDE, min(_even(w), usable_w)), max(SMALLEST_SIDE, min(_even(h), usable_h))
    return [_even(min(max(x, 0), usable_w - w)), _even(min(max(y, 0), usable_h - h)), w, h]


def _follow(cx: float, frame_w: int, frame_h: int) -> list[int]:
    """One 9:16 crop at full height, centred on the face."""
    follow_w = frame_h * CLIP_ASPECT
    return _fit(cx - follow_w / 2, 0, follow_w, frame_h, frame_w, frame_h)


def _tight(cx: float, cy: float, frame_w: int, frame_h: int) -> list[int]:
    """The follow crop closer. It grows the picture around the face: the eyes stay at the same height on screen."""
    tight_h = frame_h / TIGHT_ZOOM
    tight_w = tight_h * CLIP_ASPECT
    return _fit(cx - tight_w / 2, cy - cy / frame_h * tight_h, tight_w, tight_h, frame_w, frame_h)


def _stack(cx: float, cy: float, face_h: float, frame_w: int, frame_h: int) -> tuple[list[int], list[int]]:
    """The head and shoulders for the upper panel, and the table under the face for the lower one."""
    top_h = face_h / FACE_SHARE_OF_TOP_PANEL
    top_w = top_h * PANEL_ASPECT
    top = _fit(cx - top_w / 2, cy - top_h * FACE_CENTRE_IN_TOP_PANEL, top_w, top_h, frame_w, frame_h)
    table_y = cy + face_h * TABLE_TOP_BELOW_FACE
    table_w = min((frame_h - table_y) * PANEL_ASPECT, frame_w * TABLE_PANEL_MAX_WIDTH)
    table_h = table_w / PANEL_ASPECT
    bottom = _fit(cx - table_w / 2, frame_h - table_h, table_w, table_h, frame_w, frame_h)
    return top, bottom


def _spread(faces: Sequence[Mapping[str, float]]) -> float:
    """How far the face's centre moves across the range, in shares of the width, its outliers left out."""
    xs = sorted(face['cx'] for face in faces)
    return xs[int(len(xs) * SPREAD_TO) - 1] - xs[int(len(xs) * SPREAD_FROM)]


def plan_from_faces(faces: Sequence[Mapping[str, float]], frame_count: int, frame_w: int, frame_h: int) -> dict[str, Any]:
    """Each layout's crop in source pixels, from the faces found in `frame_count` proxy frames.

    A face in too few of them is refused (`no-presenter`): a clip framed on a presenter who is not there is worse
    than no clip. `face_top_in_frame` says whether a line drawn near the top would cover the face.
    """
    if len(faces) < max(MIN_FACE_FRAMES, frame_count // FACE_FRAME_SHARE):
        raise Failed('no-presenter')
    cx = statistics.median(face['cx'] for face in faces) * frame_w
    cy = statistics.median(face['cy'] for face in faces) * frame_h
    face_h = statistics.median(face['h'] for face in faces) * frame_h
    spread = _spread(faces)
    follow, tight = _follow(cx, frame_w, frame_h), _tight(cx, cy, frame_w, frame_h)
    top, bottom = _stack(cx, cy, face_h, frame_w, frame_h)
    crops = {'follow': follow, 'tight': tight, 'stack_top': top, 'stack_bottom': bottom}
    return {
        'frames': frame_count, 'faces': len(faces),
        'face': {'cx': round(cx), 'cy': round(cy), 'height': round(face_h), 'spread': round(spread, 4)},
        'mode': 'stationary' if spread < STATIONARY_SPREAD else 'moving',
        'follow': follow, 'tight': tight, 'stack': {'top': top, 'bottom': bottom},
        'face_top_in_frame': round((cy - face_h / 2) / frame_h, 3),
        'upscale': {name: round(OUT_W / crop[2], 2) for name, crop in crops.items()},
    }


def plan(media: Path, start: float, end: float, frame_w: int, frame_h: int, folder: Path, *,
         model: Path = MODEL, log: Path | None = None) -> dict[str, Any]:
    """Each layout's crop for the source range `start`..`end` of `media`, a `frame_w` x `frame_h` picture.

    The faces found are kept in `folder` (`faces.json`) before any refusal, so a wrong crop or a refused clip can
    be traced to what the detector saw.
    """
    frame_count, faces = find_faces(media, start, end, folder, model=model, log=log)
    record = {'range': [round(start, 3), round(end, 3)], 'frames': frame_count, 'faces': faces}
    (folder / FACES_FILE).write_text(json.dumps(record), encoding='utf-8')
    return plan_from_faces(faces, frame_count, frame_w, frame_h)
