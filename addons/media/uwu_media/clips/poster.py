"""A clip's poster: the moment its presenter looks best, chosen on the clip itself, never a fixed second.

Until 0.9.0 every poster was the clip's frame at its first second. On three of the owner's clips measured on
2026-12-10 that frame showed the presenter looking down with her eyes nearly shut, and it is the picture a gallery,
a player and a publish window all show before anything plays. The picture checks already decode the clip's small
copy (`inspect.measure`); the same decode leaves two frames a second, and each frame's largest face is scored here.

YuNet gives a face as fifteen numbers (OpenCV's `FaceDetectorYN`, `objdetect/face.hpp`): its box, its right eye,
its left eye, the tip of its nose, the right and left corners of its mouth, and how sure it is. One point an eye
cannot say whether the eye is open (a blink test needs six), so openness is read from the picture: an open eye is
a dark iris on white and a shut one a smooth lid, and the contrast of a small patch around each eye tells them
apart. Sharpness is the variance of the face's Laplacian: a still face is sharp, a turning one smeared. A face is
frontal when its nose sits between its eyes and level when its eyes do; a smile widens the mouth against the eyes,
and a mouth caught open mid-word drops away from the nose. Every term is read against the clip's own median, so
its lighting, its size and its compression decide nothing, and a frame counts only as much as its neighbours half
a second away allow: a poster is a moment that lasts, not a frame between two blinks.

The face is looked for on frames decoded at half the small copy's size, and the best few are looked at again whole.
"""
from __future__ import annotations

import math
import statistics
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Sequence

from ..runs import Failed
from . import framing, media

FRAMES = 'poster-frames'
"""The folder, inside a clip's working folder, where the picture checks leave the frames its poster is chosen from."""
FRAMES_PER_SECOND = 2
WIDTH = 540
"""The poster's width, and the frames': the small copy's own, half the clip's."""
EDGE_SECONDS = 1.0
"""A poster is never in a clip's first or last second, where it starts and stops mid-movement."""
FALLBACK_SECONDS = 1.0
"""Where the poster is taken when no moment could be chosen: where every poster was taken before 0.9.0."""
SCOUT_READ = 17
"""How the scouting pass reads a frame: OpenCV's IMREAD_REDUCED_COLOR_2, the JPEG decoded straight to half its size,
a quarter of the pixels to decode and to look through. On the owner's three clips it chose the frames the whole
frame chose."""
SHORTLIST = 12
"""How many of the best moments are looked at again on the whole frame, where the eyes and mouth are placed exactly,
and scored against one another: they are all good, and the closer look only decides between them."""
FEWEST_FACES = 3
"""Fewer frames with a face than this choose nothing: a face seen once is not the clip's presenter."""
FACE_PAD = 0.1  # the face's crop for its sharpness reaches this share of its box beyond it on every side
EYE_PATCH = 0.18  # half an eye's patch, as a share of the distance between the eyes
FEWEST_EYE_PIXELS = 8.0  # eyes closer together than this are too small to read
NEIGHBOUR_WITHOUT_FACE = 0.5  # a neighbour without a face counts at this share of the frame's own score
RANGES = {
    # term: (the lowest ratio to the clip's median counted, the highest, its power in the score)
    'sharp': (0.3, 2.0, 1.0),
    'eyes': (0.5, 1.5, 1.5),
    'smile': (0.85, 1.25, 2.0),
    'drop': (0.8, 1.15, 2.0),  # read the other way round, the median over the frame's: a smaller drop is better
    'size': (0.8, 1.25, 0.5),
}
FRONTAL_POWER, LEVEL_POWER = 1.5, 0.5
"""What turning away and tilting cost: a face turned half away scores 0.35 of a frontal one, one tilted a tenth 0.95."""


@dataclass(frozen=True)
class Choice:
    """Where a clip's poster is taken, in seconds into the clip, and why there: `best-face`, or the plain word of
    why no moment was chosen (`no-frames`, `no-face`, or what stopped the detector: `no-face-model`,
    `opencv-missing`, `proxy-unreadable`, `detector-error`)."""
    at: float
    why: str


class Unread(Exception):
    """Why the frames could not be looked at. It stops the choice and never the run, so it is not a run's Failed:
    the clip takes its poster at FALLBACK_SECONDS, and the choice keeps the word."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _point(row: Sequence[float], at: int) -> tuple[float, float]:
    return float(row[at]), float(row[at + 1])


def _contrast(gray: Any, x: float, y: float, half: int) -> float:
    """The spread of grey around a point: high on an open eye, low on a shut lid."""
    height, width = gray.shape[:2]
    left, right = max(0, int(x) - half), min(width, int(x) + half)
    top, bottom = max(0, int(y) - half), min(height, int(y) + half)
    if right - left < 3 or bottom - top < 3:
        return 0.0
    return float(gray[top:bottom, left:right].std())


def quality(cv2: Any, gray: Any, row: Sequence[float]) -> dict[str, float] | None:
    """How one face looks in a grey frame, from YuNet's fifteen numbers for it in that frame's pixels. None when
    the row has no points, or its eyes are too close together to read."""
    if len(row) < 15:
        return None
    x, y, w, h = (float(value) for value in row[:4])
    right_eye, left_eye, nose = _point(row, 4), _point(row, 6), _point(row, 8)
    mouth_right, mouth_left = _point(row, 10), _point(row, 12)
    eyes = math.dist(right_eye, left_eye)
    if eyes < FEWEST_EYE_PIXELS or w <= 0 or h <= 0:
        return None
    height, width = gray.shape[:2]
    left, top = max(0, int(x - FACE_PAD * w)), max(0, int(y - FACE_PAD * h))
    right, bottom = min(width, int(x + w * (1 + FACE_PAD))), min(height, int(y + h * (1 + FACE_PAD)))
    face = gray[top:bottom, left:right]
    half = max(2, int(eyes * EYE_PATCH))
    middle_x = (right_eye[0] + left_eye[0]) / 2
    mouth_y = (mouth_right[1] + mouth_left[1]) / 2
    return {
        'det': float(row[14]),
        'sharp': float(cv2.Laplacian(face, cv2.CV_64F).var()) if face.size else 0.0,
        'eyes': (_contrast(gray, *right_eye, half) + _contrast(gray, *left_eye, half)) / 2,
        'smile': math.dist(mouth_right, mouth_left) / eyes,
        'drop': (mouth_y - nose[1]) / eyes,
        'frontal': 1.0 - min(1.0, abs(nose[0] - middle_x) / (eyes / 2)),
        'level': 1.0 - min(1.0, abs(right_eye[1] - left_eye[1]) / eyes),
        'size': h,
    }


def medians(faces: Sequence[Mapping[str, float]]) -> dict[str, float]:
    """The clip's own middle of each term its faces are scored against."""
    return {term: statistics.median(face[term] for face in faces) for term in RANGES}


def score(face: Mapping[str, float], middle: Mapping[str, float]) -> float:
    """One face against the clip's medians: how sure the detector is, times each term's ratio to its median within
    its range (`RANGES`), times how frontal and level it is. A median that is not above zero reads as no difference."""
    total = face['det'] * max(0.0, face['frontal']) ** FRONTAL_POWER * max(0.0, face['level']) ** LEVEL_POWER
    for term, (low, high, power) in RANGES.items():
        value, typical = face[term], middle[term]
        if typical <= 0:
            ratio = 1.0
        elif term == 'drop':
            ratio = typical / value if value > 0 else low
        else:
            ratio = value / typical
        total *= _clamp(ratio, low, high) ** power
    return total


def steady(scores: Sequence[float | None]) -> list[float | None]:
    """Each frame's score as far as its neighbours half a second away allow: the lowest of the three. A neighbour
    without a face counts at NEIGHBOUR_WITHOUT_FACE of the frame's own score; past either end there is none."""
    held: list[float | None] = []
    for index, own in enumerate(scores):
        if own is None:
            held.append(None)
            continue
        around = [scores[at] for at in (index - 1, index + 1) if 0 <= at < len(scores)]
        held.append(min([own] + [own * NEIGHBOUR_WITHOUT_FACE if other is None else other for other in around]))
    return held


def _look(cv2: Any, frames: Mapping[int, Path], read: int, model: Path, log: Path | None) -> dict[int, dict[str, float]]:
    """How the largest face of each frame looks, by frame number, read the way `read` says (OpenCV's imread flag)
    and measured on what was read. Frames without one are left out; Unread when a frame cannot be read or the
    detector stops on one, and the detector's own refusals as they come (`framing.face_detector`)."""
    found: dict[int, dict[str, float]] = {}
    detector = None
    for number, frame in frames.items():
        image = cv2.imread(str(frame), read)
        if image is None:
            raise Unread('proxy-unreadable')
        if detector is None:
            detector = framing.face_detector(cv2, model, (image.shape[1], image.shape[0]), log)
        try:
            _found, rows = detector.detect(image)
        except cv2.error as error:
            framing.note(log, f'--- opencv could not look for a face on a poster frame\n{error}\n')
            raise Unread('detector-error') from None
        if rows is None or len(rows) == 0:
            continue
        largest = max(rows, key=lambda box: box[2] * box[3])
        face = quality(cv2, cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), [float(value) for value in largest])
        if face is not None:
            found[number] = face
    return found


def choose(frames: Sequence[Path], length: float, *, model: Path = framing.MODEL, log: Path | None = None) -> Choice:
    """Where to take a `length`-second clip's poster, from its frames two a second, the first at its start. A clip
    whose moment cannot be chosen takes its poster where every poster was taken before (FALLBACK_SECONDS), and the
    choice says why: choosing a poster never drops a clip."""
    fallback = _clamp(FALLBACK_SECONDS, 0.0, max(0.0, length / 2))
    usable = {number: frame for number, frame in enumerate(frames)
              if EDGE_SECONDS <= number / FRAMES_PER_SECOND <= length - EDGE_SECONDS}
    if not usable:
        return Choice(fallback, 'no-frames')
    try:
        cv2 = framing.load_opencv(model)
        scouted = _look(cv2, usable, SCOUT_READ, model, log)
        if len(scouted) < FEWEST_FACES:
            return Choice(fallback, 'no-face')
        middle, first = medians(list(scouted.values())), min(usable)
        scores = [score(scouted[n], middle) if n in scouted else None for n in range(first, max(usable) + 1)]
        held = steady(scores)
        shortlist = sorted(scouted, key=lambda n: held[n - first], reverse=True)[:SHORTLIST]
        whole = _look(cv2, {n: usable[n] for n in shortlist}, cv2.IMREAD_COLOR, model, log)
    except (Failed, Unread) as failure:
        return Choice(fallback, failure.code)
    # Looked at whole, the shortlist is scored against itself, and each frame keeps what its neighbours took from
    # it on the scouting pass.
    closer = medians(list(whole.values())) if whole else {}
    final = {n: score(whole[n], closer) * held[n - first] / scores[n - first] for n in whole if scores[n - first]}
    best = max(final, key=lambda n: (final[n], -n)) if final else shortlist[0]
    return Choice(best / FRAMES_PER_SECOND, 'best-face')


def take(video: Path, at: float, target: Path, *, width: int = WIDTH, log: Path | None = None) -> None:
    """The poster itself: `video`'s frame at `at` seconds, WIDTH wide, taken from the clip and not its small copy.
    A thumbnail's painter is lent the same moment at the clip's full width (ADR-167)."""
    media.run(media.FFMPEG + ['-ss', f'{at:.3f}', '-i', str(video), '-frames:v', '1',
                              '-vf', f'scale={width}:-2', '-q:v', '3', str(target)], log=log)
