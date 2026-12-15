"""A clip's hook line: drawn in the clip's own encode when its workflow hands the line to the render (ADR-166),
or burned into the finished clip or story in a short second pass (ADR-141 #3, ADR-152).

A workflow whose own model nodes wrote the line before the render hands it over, and the render draws it with the
captions: one encode, nothing decoded twice (`hook_ass`, `render.graph`). A writer that hears a clip's small copy
has its line only once the clip is made: the clip is then decoded once more, the line drawn on its picture for its
whole length, and the picture encoded again, a little finer than the clip's own encode (`BURN_ENCODE`), with its
sound copied as it is (`burn`). Either way the line sits in a translucent dark box just
under the captions, which end 38% of the height above the bottom, and above the platforms' own bottom bar (the
bottom fifth, where a viewer replies): the writer's words in white, and under them the room's own words for where
the viewer goes, in the captions' yellow. A line without the writer's words (the plain line) is the room's words
alone, in the same box.

Not at the top: a clip's speaker is framed in its upper part, and a box there, under the platforms' top bar, was
drawn over the eyes on the owner's own clip (2026-11-27). Under the captions it is over the chest or the table.
"""
from __future__ import annotations

from pathlib import Path
from typing import Callable

from .. import ffmpeg  # the burn's encode, which says how far it is
from .captions import (ARABIC_CHAR_WIDTH, ARABIC_ROW_PITCH, BLOCK_BOTTOM_FROM_BOTTOM, ENGLISH_CHAR_WIDTH, ENGLISH_ROW_PITCH, FRAME_H,
                       FRAME_W, GRADIENT_TOP, LOOK, ass_time, bgr, clean_text, fitted, head, rows)
from .media import limit
from .render import ENCODE, PREVIEW_ENCODE, PREVIEW_SIZE, ceiling, filter_path, with_ceiling

BELOW_CAPTIONS = 48  # the box's top edge, this far under the captions' lowest row
TEXT_WIDTH = 900  # the widest a row of the line may be drawn, between the story's margins
FRAME_MARGIN = 40  # the box never comes nearer the frame's sides than this
HOOK_SIZE = 64  # the writer's words: larger than a caption's row, which is 67 at its widest look but sits lower
HOOK_FLOOR = 48  # the smallest a row of them shrinks to, for a single word too long for a row
DESTINATION_SIZE = 40  # the room's words under them
DESTINATION_FLOOR = 30
PAD_X, PAD_Y = 40, 26
ROW_GAP = 14  # between the writer's words and the room's
BOX_RADIUS = 28
BOX_ALPHA = 0x66  # 0 is solid, 255 is invisible: dark enough for white words over a bright picture
WORDS_STROKE = 1.5
CURVE = 0.5523  # a cubic Bézier's control distance, as a share of the radius, for a quarter circle

BURN_QUALITY = {'-crf': '16', '-maxrate': '16M', '-bufsize': '32M'}
"""The burn's quality and ceiling, finer than the clip's own (CRF 19 under 10 Mbit/s): the burn encodes a picture
that was encoded once already, and a second encode at the first one's quality loses fine texture again (ISSUES
W-163). Its ceiling is raised with it, so the finer encode is not held back where the picture moves."""
BURN_ENCODE = [BURN_QUALITY.get(ENCODE[index - 1], value) if index else value for index, value in enumerate(ENCODE[:ENCODE.index('-c:a')])]
"""The clip's own picture encode (its preset, frame rate, colour and keyframes) at the burn's quality; the sound is
copied as it is."""


MOST_LINES = 9  # a stories run makes nine at most, a clips run five
WORDS_MAX = 200  # characters of a line's words taken; a writer sends far fewer


def line_of(asked: object) -> tuple[int, str, str] | None:
    """One hook line as it was asked, or None when it cannot be read: the clip it is for by its number (1 to 9), the
    writer's words (`hook`, empty for the plain line) and the room's words for where the viewer goes (`destination`),
    each text of a bounded length, and at least one of the two with something left to draw."""
    if not isinstance(asked, dict):
        return None
    n, words, where = asked.get('n'), asked.get('hook', ''), asked.get('destination', '')
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MOST_LINES:
        return None
    if not isinstance(words, str) or not isinstance(where, str) or len(words) > WORDS_MAX or len(where) > WORDS_MAX:
        return None
    if not clean_text(words) and not clean_text(where):
        return None
    return n, words, where


def burn_encode(seconds: float) -> list[str]:
    """BURN_ENCODE for a clip of `seconds`: the burned clip takes the clip's place, so it is held under the ceiling a
    clip of its length is (`render.ceiling`), which for a clip of up to 90 s is the burn's own."""
    return with_ceiling(BURN_ENCODE, ceiling(seconds))


def is_arabic(text: str) -> bool:
    """Whether a text holds an Arabic letter: a hook line or a thumbnail's words are then set in Cairo."""
    return any('؀' <= char <= 'ۿ' or 'ݐ' <= char <= 'ݿ' for char in text)


def _face(text: str) -> tuple[str, float, float]:
    """The style a line is set in, the share of the font size a character takes, and a second row's distance:
    Arabic in Cairo, whose rows take their direction from their own letters; anything else in the English face."""
    return ('AR', ARABIC_CHAR_WIDTH, ARABIC_ROW_PITCH) if is_arabic(text) else ('EN', ENGLISH_CHAR_WIDTH, ENGLISH_ROW_PITCH)


def _rounded(left: int, top: int, right: int, bottom: int, radius: int) -> str:
    """An ASS drawing of a rectangle with rounded corners, in frame coordinates."""
    k = round(radius * CURVE)
    r = radius
    return (f'm {left + r} {top} l {right - r} {top} b {right - r + k} {top} {right} {top + r - k} {right} {top + r} '
            f'l {right} {bottom - r} b {right} {bottom - r + k} {right - r + k} {bottom} {right - r} {bottom} '
            f'l {left + r} {bottom} b {left + r - k} {bottom} {left} {bottom - r + k} {left} {bottom - r} '
            f'l {left} {top + r} b {left} {top + r - k} {left + r - k} {top} {left + r} {top}')


def hook_ass(hook: str, destination: str, length: float) -> str:
    """The subtitle file that draws a story's line for its whole `length`: the writer's words, when there are
    any, and the room's words for where the viewer goes."""
    hook, destination = clean_text(hook), clean_text(destination)
    if not destination and not hook:
        # the request that asks for a burn is read before any work, so this is a caller's mistake, not a run's end
        raise ValueError('a hook line needs words to draw')
    style, char_width, pitch = _face(hook or destination)
    split = rows(hook, HOOK_SIZE, char_width, TEXT_WIDTH) if hook else []
    size = min((fitted(row, HOOK_SIZE, char_width, HOOK_FLOOR, TEXT_WIDTH) for row in split), default=HOOK_SIZE)
    small = fitted(destination, DESTINATION_SIZE, char_width, DESTINATION_FLOOR, TEXT_WIDTH) if destination else 0
    step = round(size * pitch)
    words_height = (len(split) - 1) * step + size if split else 0
    gap = ROW_GAP if split and destination else 0

    # two rows at most, each fitted to its width, so the box ends well above the bottom bar (a test holds it there)
    top = round(FRAME_H * (1 - BLOCK_BOTTOM_FROM_BOTTOM)) + BELOW_CAPTIONS
    bottom = top + 2 * PAD_Y + words_height + gap + small
    widest = max([len(row) * size * char_width for row in split] + [len(destination) * small * char_width])
    half = min(FRAME_W // 2 - FRAME_MARGIN, round(widest / 2) + PAD_X)
    centre = FRAME_W // 2
    start, end = ass_time(0), ass_time(length)

    drawn = [f'Dialogue: 0,{start},{end},TAG,,0,0,0,,{{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\1c&H000000&\\1a&H{BOX_ALPHA:02X}&}}'
             f'{_rounded(centre - half, top, centre + half, bottom, BOX_RADIUS)}{{\\p0}}']
    for index, row in enumerate(split):
        place = rf'\an8\pos({centre},{top + PAD_Y + index * step})\fs{size}\bord{WORDS_STROKE}\shad0\1c&HFFFFFF&'
        drawn.append(f'Dialogue: 1,{start},{end},{style},,0,0,0,,{{{place}}}{row}')
    if destination:
        place = rf'\an8\pos({centre},{top + PAD_Y + words_height + gap})\fs{small}\bord{WORDS_STROKE}\shad0\1c{bgr(GRADIENT_TOP)}&'
        drawn.append(f'Dialogue: 1,{start},{end},{style},,0,0,0,,{{{place}}}{destination}')
    return head(LOOK) + '\n' + '\n'.join(drawn) + '\n'


def burn(story: Path, out: Path, hook: str, destination: str, length: float, *, folder: Path, preview: Path | None = None,
         progress: Callable[[float], None], log: Path, timeout: float | None = None) -> None:
    """The finished `story` with its line burned in, written to `out`, saying how far the encode is through
    `progress` (0 to 1). With `preview`, the same encode writes the burned story's small copy there. The line's
    subtitle file and the burn's graph are kept in `folder`, ffmpeg's own words in `log`. Left to itself the burn is
    given the time its length allows (`media.limit`)."""
    lines = folder / f'{out.stem}.ass'
    lines.write_text(hook_ass(hook, destination, length), encoding='utf-8')
    burned = f'[0:v]ass={filter_path(lines)}'
    graph = f'{burned},split=2[vout][whole];[whole]scale={PREVIEW_SIZE}:flags=bicubic[small]\n' if preview is not None else f'{burned}[vout]\n'
    script = folder / f'graph-{out.stem}.txt'
    script.write_text(graph, encoding='utf-8')
    small = ['-map', '[small]', '-map', '0:a', *PREVIEW_ENCODE, str(preview)] if preview is not None else []
    ffmpeg.run(['-y', '-i', str(story), '-filter_complex_script', str(script), '-map', '[vout]', '-map', '0:a', *burn_encode(length),
                '-c:a', 'copy', '-movflags', '+faststart', str(out), *small], length, progress, log,
               limit(length) if timeout is None else timeout)
