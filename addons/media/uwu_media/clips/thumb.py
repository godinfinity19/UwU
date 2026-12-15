"""A clip's thumbnail: the scene its workflow's painter made, with the words the room passed set on it (ADR-167).

The workflow designs the thumbnail's idea and paints its scene through the model's gateway, hands the scene to this
service (`Runs.hand`) and the words with the run's last ask, and the store stage sets them here: `clip-<n>-thumb.jpg`,
1080x1920, at most THUMB_MAX_BYTES, one picture every platform takes as a cover. The words are set, never painted, so
every letter is one the room passed; libass draws them with the captions' own faces (Cairo Bold for Arabic, Montserrat
for English) and shapes the Arabic itself, as it does the captions and the hook line.

Where and how large is the dashboard's typesetter's arithmetic (`app/src/lib/editor/thumbnail/layout.ts`), by the same
numbers, which a test there holds equal: one line, or two balanced ones when that sets them larger, as large as the
width and a ceiling allow, inside the middle square a feed crops a vertical picture to (rows 420 to 1500 of 1920 on
Instagram's grid) and clear of the top and bottom fifths a platform lays its name and buttons on (BUG-55). A letter's
width is the captions' estimate, as the hook line's is. Words too long to be read at the floor's size are refused,
never shrunk: the clip keeps its poster alone. And no word is set over a face it can avoid: the painter is told to
keep the face off the band, and when the scene's largest face (YuNet, as the presenter is found) would sit under the
band the idea asked for and less of it under the other, the words take the other (`band_for`).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Mapping

from . import framing, media
from ..runs import Failed
from .captions import ARABIC_CHAR_WIDTH, ENGLISH_CHAR_WIDTH, FRAME_H, FRAME_W, LOOK, ass_time, bgr, clean_text, head
from .hook import is_arabic
from .render import filter_path

BAND_TOP, BAND_LOWER = 0.24, 0.76
"""Where the words' block sits, as parts of the height: `top` from here down, `lower` ending here."""
SIDE = 0.06
"""The part of the width the words keep clear on each side."""
SIZE_CEILING, SIZE_FLOOR = 0.085, 0.04
"""How large the letters may be, as parts of the height: the ceiling keeps the face the subject."""
LEADING = 1.15
FACE_CLEAR = 0.02
"""What the words keep clear of a face, above it and below it, as a part of the height."""
TIE = 1  # a larger arrangement must win by more than a pixel: on a tie, fewer lines read faster
BANDS = ('top', 'lower')
WORDS_MAX = 64
"""Characters of words taken: the room passes four words and 32 characters at most."""
MOST = 9
"""Clips a run makes at most (a stories run nine, a clips run five), so thumbnails asked for at most."""
THUMB_MAX_BYTES = 390 * 1000
"""The publish window's cover (390 KB), far under every platform's own: one picture fits them all."""
QUALITIES = (2, 3, 4, 5, 6, 8, 10, 13, 16, 20, 25, 31)
"""ffmpeg's JPEG scale, finest first: the first that fits THUMB_MAX_BYTES is kept. Measured on 2026-12-15 at 1080x1920:
a scene of pure noise fits at 25, one of mild noise at 8; a painted scene, smooth where the words go, fits finer."""


@dataclass(frozen=True)
class Lettering:
    """How the words are drawn: their fill, the edge around them and its width, and a soft shadow under them."""
    fill: tuple[int, int, int]
    edge: tuple[int, int, int]
    stroke: int
    shadow: int


LETTERINGS = {
    # the looks' own (`app/src/lib/editor/thumbnail/styles.ts`): gold with depth, a white hand, a cream calligraphy
    'gold': Lettering(fill=(0xF7, 0xC9, 0x48), edge=(0x2B, 0x1A, 0x00), stroke=7, shadow=5),
    'brush': Lettering(fill=(0xFF, 0xFF, 0xFF), edge=(0x0A, 0x0A, 0x0A), stroke=8, shadow=4),
    'cream': Lettering(fill=(0xF6, 0xEA, 0xD2), edge=(0x2A, 0x1E, 0x14), stroke=5, shadow=6),
}


@dataclass(frozen=True)
class Words:
    """One clip's words, as the store stage's ask hands them."""
    n: int
    text: str
    band: str
    lettering: str


def words_of(asked: object) -> Words | None:
    """One clip's words from the store stage's ask, or None for anything that is not: each is read by itself, so
    one that cannot be read costs only its own clip its thumbnail."""
    if not isinstance(asked, dict):
        return None
    n, text, band, lettering = asked.get('n'), asked.get('words'), asked.get('band'), asked.get('lettering')
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MOST:
        return None
    if not isinstance(text, str) or band not in BANDS or lettering not in LETTERINGS:
        return None
    text = ' '.join(clean_text(text).split())
    return Words(n, text, band, lettering) if text and len(text) <= WORDS_MAX else None


def _arrangements(words: list[str]) -> list[list[str]]:
    """Every way to set the words: on one line, or broken into two at each space."""
    return [[' '.join(words)]] + [[' '.join(words[:k]), ' '.join(words[k:])] for k in range(1, len(words))]


def layout(text: str) -> tuple[int, list[str]] | None:
    """The size the words are set at and their lines, or None for words too long to be read."""
    words = text.split()
    if not words:
        return None
    char_width = ARABIC_CHAR_WIDTH if is_arabic(text) else ENGLISH_CHAR_WIDTH
    room = FRAME_W * (1 - 2 * SIDE)
    ceiling = FRAME_H * SIZE_CEILING
    best: tuple[float, list[str]] | None = None
    for lines in _arrangements(words):
        widest = max(len(line) for line in lines) * char_width
        size = min(ceiling, room / widest) if widest > 0 else ceiling
        if best is None or size > best[0] + TIE:
            best = (size, lines)
    if best is None or best[0] < FRAME_H * SIZE_FLOOR:
        return None
    return int(best[0]), best[1]


def block(size: int, count: int, band: str) -> tuple[float, float]:
    """The rows the words' lines take in a band: from the band's top down, or up to its bottom."""
    line = size * LEADING
    top = FRAME_H * BAND_TOP if band == 'top' else FRAME_H * BAND_LOWER - line * count
    return top, top + line * count


def centres(size: int, count: int, band: str) -> list[float]:
    """Where each line is centred down the picture, one per line, inside the band."""
    top, _bottom = block(size, count, band)
    return [top + size * LEADING * (index + 0.5) for index in range(count)]


def filled_rows(face: Mapping[str, float], width: int, height: int) -> tuple[float, float]:
    """The rows a face found on a `width` x `height` scene takes once `dress` fills the scene to the thumbnail: scaled
    to cover 1080x1920, the middle kept. `face` is in shares of the scene (`framing.largest_face`)."""
    scale = max(FRAME_W / width, FRAME_H / height)
    cut = (height * scale - FRAME_H) / 2
    return ((face['cy'] - face['h'] / 2) * height * scale - cut, (face['cy'] + face['h'] / 2) * height * scale - cut)


def face_on(scene: Path, *, model: Path = framing.MODEL, log: Path | None = None) -> tuple[float, float] | None:
    """The rows the scene's largest face takes in the thumbnail, or None when none is found or none can be looked for:
    a server without the face model or OpenCV, or a picture OpenCV cannot read, has its words set where asked."""
    try:
        cv2 = framing.load_opencv(model)
        image = cv2.imread(str(scene))
        if image is None:
            return None
        height, width = image.shape[:2]
        _found, boxes = framing.face_detector(cv2, model, (width, height), log).detect(image)
    except Failed:
        return None
    face = framing.largest_face(boxes, width, height)
    return None if face is None else filled_rows(face, width, height)


def _covered(size: int, count: int, band: str, face: tuple[float, float]) -> float:
    """How many rows of a band's words would lie over the face, with the room kept around it."""
    top, bottom = block(size, count, band)
    clear = FRAME_H * FACE_CLEAR
    return max(0.0, min(bottom, face[1] + clear) - max(top, face[0] - clear))


def band_for(words: Words, face: tuple[float, float] | None) -> str:
    """The band the words are set in: the one the idea asked for, unless the other band lies over less of the face.
    On a tie, a face that fills both bands among them, the idea's band stands."""
    laid = layout(words.text)
    if face is None or laid is None:
        return words.band
    size, lines = laid
    other = 'lower' if words.band == 'top' else 'top'
    return other if _covered(size, len(lines), other, face) < _covered(size, len(lines), words.band, face) else words.band


def thumb_ass(words: Words) -> str:
    """The subtitle file that sets a clip's words on its scene, or ValueError for words too long to be read."""
    laid = layout(words.text)
    if laid is None:
        raise ValueError('words too long to be read on a thumbnail')
    size, lines = laid
    style = 'AR' if is_arabic(words.text) else 'EN'
    look = LETTERINGS[words.lettering]
    colours = rf'\1c{bgr(look.fill)}&\3c{bgr(look.edge)}&\4c{bgr(look.edge)}&\4a&H60&'
    drawn = [f'Dialogue: 0,{ass_time(0)},{ass_time(1)},{style},,0,0,0,,'
             f'{{\\an5\\pos({FRAME_W // 2},{round(y)})\\fs{size}\\bord{look.stroke}\\shad{look.shadow}{colours}}}{line}'
             for line, y in zip(lines, centres(size, len(lines), words.band))]
    return head(LOOK) + '\n' + '\n'.join(drawn) + '\n'


def dress(scene: Path, target: Path, words: Words, *, folder: Path, log: Path | None = None) -> None:
    """Set `words` on `scene`, filled to 1080x1920, and keep the thumbnail at `target`, at the finest JPEG quality that
    fits THUMB_MAX_BYTES. Kept whole or not at all; a scene ffmpeg cannot read fails as any of its runs does."""
    band = band_for(words, face_on(scene, log=log))
    if band != words.band:
        framing.note(log, f'--- clip {words.n}: its words were set in the {band} band, clear of the face\n')
        words = replace(words, band=band)
    subtitles = folder / f'thumb-{words.n}.ass'
    subtitles.write_text(thumb_ass(words), encoding='utf-8')
    picture = (f'scale={FRAME_W}:{FRAME_H}:force_original_aspect_ratio=increase:flags=lanczos,'
               f'crop={FRAME_W}:{FRAME_H},setsar=1,ass={filter_path(subtitles)}')
    part = target.with_name(f'{target.stem}.part.jpg')
    try:
        for quality in QUALITIES:
            media.run(media.FFMPEG + ['-i', str(scene), '-vf', picture, '-frames:v', '1', '-q:v', str(quality), str(part)], log=log)
            if part.is_file() and 0 < part.stat().st_size <= THUMB_MAX_BYTES:
                os.replace(part, target)
                return
        raise ValueError('no quality fits a thumbnail')
    finally:
        part.unlink(missing_ok=True)
