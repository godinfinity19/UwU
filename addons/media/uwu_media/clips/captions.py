"""Caption lines from timed words, and the subtitle file that draws them on a clip in the owner's look.

Ported from the content-repost prototype, whose clips the owner has seen. The look he asked for: Arabic on
top in white Cairo with a thin black stroke, English under it in Montserrat with a yellow-to-orange fill
and a slightly thicker stroke, the block ending 38% of the frame's height above the bottom. He saw the
first clips and asked for a little larger: `LOOK` is that. libass has no gradient fill, so the English
fill is drawn as horizontal slices of one colour each, clipped over a base line that carries the stroke.

The first try has no language model to correct the words or to translate them, so its lines carry Arabic
only. A line with no English draws no English row, and its Arabic sits on the block's bottom: a missing
row leaves no gap.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

LINE_MAX_CHARS = 26
LINE_MAX_WORDS = 5
LINE_BREAK_GAP = 0.45  # a pause this long starts a new line
LINE_MIN_SECONDS = 0.7
LINE_HOLD_SECONDS = 0.9  # how long a line may stay after its last word
SENTENCE_END = ('.', '؟', '?', '!', '،', '…')  # a word ending so closes its caption line
SENTENCE_STOP = ('.', '?', '!', '؟')  # a line ending so closes a sentence
SHORTEST_WORD_SECONDS = 0.05  # a word moved out of a silence still lasts this long

FRAME_W, FRAME_H = 1080, 1920
BLOCK_BOTTOM_FROM_BOTTOM = 0.38
SAFE_WIDTH = 960  # a line wider than this breaks into two rows; only a row still too wide shrinks
# How wide a character is drawn, as a share of the font size: the widest of the long lines among the
# example clips' 92 a language, measured on the renderer's own output (0.290 and 0.416) and rounded up.
# The first round guessed 0.5 and 0.6, thinking in ems; libass sizes a font by its line height, so both
# were far too wide, and thirteen lines were shrunk that had room.
ARABIC_CHAR_WIDTH, ENGLISH_CHAR_WIDTH = 0.30, 0.42
ARABIC_ROW_PITCH, ENGLISH_ROW_PITCH = 0.86, 1.0  # a second row's distance from the first, in font sizes
GRADIENT_TOP, GRADIENT_BOTTOM = (0xFF, 0xD8, 0x00), (0xFF, 0x7A, 0x00)  # yellow to orange, RGB
GRADIENT_SLICES = 10
# A soft dark glow under each line keeps thin strokes readable on a white table or a busy pattern.
HALO = r'\1a&HFF&\3c&H000000&\3a&H55&\bord9\blur7\shad0'
DIRECTION_FROM_TEXT = -1
"""A style's last field (Encoding) for the Arabic rows: the renderer reads a line's direction from its own
letters. With 1 it lays every line out left to right, and an Arabic line's closing comma or full stop is drawn
at its start: customer zero's first clips showed «،بيهتم لكلام الناس»."""


@dataclass(frozen=True)
class Look:
    """The captions' measures, in pixels on the 1080-wide frame."""
    arabic_size: int
    english_size: int
    arabic_stroke: float
    english_stroke: float
    line_gap: int
    arabic_floor: int  # the smallest a row may shrink to
    english_floor: int
    halo: str = HALO


FIRST_LOOK = Look(arabic_size=56, english_size=40, arabic_stroke=1.6, english_stroke=2.5, line_gap=6,
                  arabic_floor=44, english_floor=28)
"""The first clips' look. Its strokes are the owner's 0.5 and 0.8, in that ratio."""


def grown(scale: float) -> Look:
    """The first clips' look with every measure grown by `scale`: one size step, kept in proportion."""
    first = FIRST_LOOK
    return Look(round(first.arabic_size * scale), round(first.english_size * scale), round(first.arabic_stroke * scale, 1),
                round(first.english_stroke * scale, 1), round(first.line_gap * scale), round(first.arabic_floor * scale),
                round(first.english_floor * scale))


LOOK = grown(1.2)  # the owner, on seeing the first clips at 1.0: a little larger
# The context tag: a small pill near the top, under the platforms' own top bar (about 14% of the height).
TAG_SIZE = 34
TAG_CENTRE_FROM_TOP = 0.16
TAG_PAD_X, TAG_HEIGHT = 30, 64
TAG_FILL_ALPHA = 0x73  # 0 is solid, 255 is invisible


def snap_to_speech(words: list[dict], silences: list[dict]) -> list[dict]:
    """Word times moved out of detected silence. The recogniser often starts a word early, inside the
    pause before it, or lets it run on into the pause after it; a caption timed that way shows before
    the viewer hears it. A word wholly inside a silence is left alone: there is nothing to snap it to."""
    snapped = []
    for word in words:
        t0, t1 = word['t0'], word['t1']
        for silence in silences:
            if silence['start'] < t0 < silence['end'] < t1:
                t0 = silence['end']
            if t0 < silence['start'] < t1 < silence['end']:
                t1 = silence['start']
        snapped.append({**word, 't0': t0, 't1': max(t1, t0 + SHORTEST_WORD_SECONDS)})
    return snapped


def segment(words: list[dict]) -> list[dict]:
    """Group timed words into short caption lines, each one a phrase a viewer reads at a glance.
    Each line carries its word range `w0..w1` and its text."""
    lines: list[dict] = []
    current: list[int] = []

    def flush() -> None:
        if current:
            lines.append({'w0': current[0], 'w1': current[-1], 'text': ' '.join(words[i]['w'] for i in current)})
            current.clear()

    for index, word in enumerate(words):
        if current:
            previous = words[current[-1]]
            chars = sum(len(words[i]['w']) + 1 for i in current) + len(word['w'])
            starts_new = (
                chars > LINE_MAX_CHARS
                or len(current) >= LINE_MAX_WORDS
                or word['t0'] - previous['t1'] > LINE_BREAK_GAP
                or previous['w'].endswith(SENTENCE_END)
            )
            if starts_new:
                flush()
        current.append(index)
    flush()
    return lines


def line_times(lines: list[dict], words: list[dict]) -> list[tuple[float, float]]:
    """Start and end of each line in source time: no overlap, a minimum length, a short hold after speech."""
    times = []
    for i, line in enumerate(lines):
        start = words[line['w0']]['t0']
        spoken_end = words[line['w1']]['t1']
        next_start = words[lines[i + 1]['w0']]['t0'] if i + 1 < len(lines) else None
        end = max(spoken_end + LINE_HOLD_SECONDS, start + LINE_MIN_SECONDS)
        if next_start is not None and next_start > start:
            end = min(end, next_start)
        times.append((start, end))
    return times


def ends_sentence(event: dict) -> bool:
    """Whether a caption line closes a sentence, read from its English line, or its Arabic one: where a
    clip's shot may change without cutting a thought in half."""
    text = (event.get('en') or event.get('ar') or '').rstrip()
    return text.endswith(SENTENCE_STOP)


def ass_time(seconds: float) -> str:
    """A time as a subtitle file writes it: hours, minutes, seconds and hundredths."""
    centis = max(0, round(seconds * 100))
    return f'{centis // 360000}:{centis // 6000 % 60:02d}:{centis // 100 % 60:02d}.{centis % 100:02d}'


def bgr(rgb: tuple[int, int, int]) -> str:
    """A colour as a subtitle file writes it: blue, green, red."""
    return f'&H00{rgb[2]:02X}{rgb[1]:02X}{rgb[0]:02X}'


def _mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def clean_text(text: str) -> str:
    """Text that cannot open an override block, start a command or break a dialogue line: braces become
    parentheses, and a backslash, which would start one (a line break is two characters, `\\N`), a space."""
    return text.replace('{', '(').replace('}', ')').replace('\\', ' ').replace('\n', ' ').strip()


def fitted(text: str, size: int, char_width: float, floor: int, width: int = SAFE_WIDTH) -> int:
    """The font size at which a row fits `width`, from an estimate of its width."""
    drawn = len(text) * size * char_width
    return size if drawn <= width else max(floor, int(size * width / drawn))


def rows(text: str, size: int, char_width: float, width: int = SAFE_WIDTH) -> list[str]:
    """A line as one row, or as two rows of near-equal length when one row would pass `width`:
    shrinking such a line instead leaves the sizes uneven. It is rare. At `LOOK`'s size none of the
    example clips' lines needs it; one size up, the longest English lines do."""
    words = text.split()
    if len(text) * size * char_width <= width or len(words) < 2:
        return [text]
    first = min(range(1, len(words)), key=lambda i: abs(len(' '.join(words[:i])) - len(' '.join(words[i:]))))
    return [' '.join(words[:first]), ' '.join(words[first:])]


def _pill(centre_x: int, centre_y: int, width: int, height: int) -> str:
    """An ASS drawing of a rectangle with round ends, in frame coordinates."""
    x0, x1, y0, y1 = centre_x - width // 2, centre_x + width // 2, centre_y - height // 2, centre_y + height // 2
    radius = height // 2
    bulge = round(radius * 4 / 3)  # cubic control offset whose curve reaches exactly one radius out
    return (f'm {x0 + radius} {y0} l {x1 - radius} {y0} b {x1 - radius + bulge} {y0} {x1 - radius + bulge} {y1} {x1 - radius} {y1} '
            f'l {x0 + radius} {y1} b {x0 + radius - bulge} {y1} {x0 + radius - bulge} {y0} {x0 + radius} {y0}')


def _tag_rows(tag: str, length: float) -> list[str]:
    """The context tag for the whole clip: white text on a translucent dark pill."""
    start, end = ass_time(0), ass_time(length)
    centre_x, centre_y = FRAME_W // 2, round(FRAME_H * TAG_CENTRE_FROM_TOP)
    width = round(len(tag) * TAG_SIZE * ARABIC_CHAR_WIDTH) + 2 * TAG_PAD_X
    shape = _pill(centre_x, centre_y, width, TAG_HEIGHT)
    return [
        f'Dialogue: 0,{start},{end},TAG,,0,0,0,,{{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\1c&H000000&\\1a&H{TAG_FILL_ALPHA:02X}&}}{shape}{{\\p0}}',
        f'Dialogue: 1,{start},{end},TAG,,0,0,0,,{{\\an5\\pos({centre_x},{centre_y})}}{tag}',
    ]


def head(look: Look) -> str:
    """The subtitle file's opening: the frame, and one style a language. The image installs both fonts."""
    return '\n'.join([
        '[Script Info]', 'ScriptType: v4.00+', f'PlayResX: {FRAME_W}', f'PlayResY: {FRAME_H}', 'WrapStyle: 2',
        'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, '
        'Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        f'Style: AR,Cairo,{look.arabic_size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,{look.arabic_stroke},0,2,30,30,0,{DIRECTION_FROM_TEXT}',
        f'Style: EN,Montserrat,{look.english_size},{bgr(_mix(GRADIENT_TOP, GRADIENT_BOTTOM, 0.5))},&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,{look.english_stroke},0,2,30,30,0,1',
        f'Style: TAG,Cairo,{TAG_SIZE},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,30,30,0,{DIRECTION_FROM_TEXT}',
        '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ])


def _stacked(text: str, size: int, char_width: float, floor: int, pitch: float, bottom: int) -> tuple[int, list[tuple[str, int]]]:
    """A line's rows, each with the height of its own lower edge (the last row sits on `bottom`), and
    the one font size they share. Every row is its own event, so the distance between rows is ours to set."""
    split = rows(text, size, char_width)
    shared = min(fitted(row, size, char_width, floor) for row in split)
    return shared, [(row, round(bottom - (len(split) - 1 - index) * shared * pitch)) for index, row in enumerate(split)]


def _english_rows(text: str, start: str, end: str, bottom: int, look: Look) -> tuple[list[str], int]:
    """An English line's events: each row haloed, stroked, and filled yellow to orange in slices. Answers
    them with the height of the line's top, taken by the style's size so a shrunk line does not move the Arabic."""
    size, placed = _stacked(text, look.english_size, ENGLISH_CHAR_WIDTH, look.english_floor, ENGLISH_ROW_PITCH, bottom)
    events = []
    for row, row_bottom in placed:
        place = rf'\an2\pos({FRAME_W // 2},{row_bottom})\fs{size}'
        events.append(f'Dialogue: 0,{start},{end},EN,,0,0,0,,{{{place}{look.halo}}}{row}')
        events.append(f'Dialogue: 2,{start},{end},EN,,0,0,0,,{{{place}}}{row}')
        for k in range(GRADIENT_SLICES):  # each row carries the whole yellow-to-orange run
            y0 = row_bottom - size + round(size * k / GRADIENT_SLICES)
            y1 = row_bottom - size + round(size * (k + 1) / GRADIENT_SLICES) + 1
            colour = bgr(_mix(GRADIENT_TOP, GRADIENT_BOTTOM, k / (GRADIENT_SLICES - 1)))
            events.append(f'Dialogue: 3,{start},{end},EN,,0,0,0,,{{{place}\\bord0\\shad0\\1c{colour}&\\clip(0,{y0},{FRAME_W},{y1})}}{row}')
    return events, placed[0][1] - look.english_size


def _arabic_rows(text: str, start: str, end: str, bottom: int, look: Look) -> list[str]:
    """An Arabic line's events: each row haloed, then drawn white with its stroke."""
    size, placed = _stacked(text, look.arabic_size, ARABIC_CHAR_WIDTH, look.arabic_floor, ARABIC_ROW_PITCH, bottom)
    events = []
    for row, row_bottom in placed:
        place = rf'\an2\pos({FRAME_W // 2},{row_bottom})\fs{size}'
        events.append(f'Dialogue: 0,{start},{end},AR,,0,0,0,,{{{place}{look.halo}}}{row}')
        events.append(f'Dialogue: 2,{start},{end},AR,,0,0,0,,{{{place}}}{row}')
    return events


def spoken(n: int, seconds: float, events: list[dict]) -> dict[str, object]:
    """Clip `n`'s caption lines as a model is given them beside its sound: how long it is, and each line's number,
    from one, its own times in the clip, and its text."""
    lines = [{'i': i, 'from': event['start'], 'to': event['end'], 'text': event.get('ar') or event.get('en') or ''}
             for i, event in enumerate(events, start=1)]
    return {'n': n, 'seconds': round(float(seconds), 1), 'lines': lines}


def put_right(events: list[dict], texts: Mapping[int, str]) -> list[dict]:
    """The same events, with the text of each line `texts` names by its number (`spoken`). Its times stay its own."""
    return [{**event, 'ar' if event.get('ar') else 'en': texts[i]} if i in texts else event
            for i, event in enumerate(events, start=1)]


def build_ass(events: list[dict], *, tag: str = '', length: float = 0.0, look: Look = LOOK) -> str:
    """The subtitle file. Each event: {'start', 'end', 'ar', 'en'} in OUTPUT time. `tag` is a short
    context line shown at the top for the clip's whole `length`."""
    block_bottom = round(FRAME_H * (1 - BLOCK_BOTTOM_FROM_BOTTOM))
    drawn = _tag_rows(clean_text(tag), length) if tag and length > 0 else []
    for event in events:
        start, end = ass_time(event['start']), ass_time(event['end'])
        arabic, english = clean_text(event.get('ar', '')), clean_text(event.get('en', ''))
        arabic_bottom = block_bottom  # with no English the Arabic sits on the block's bottom
        if english:
            english_rows, english_top = _english_rows(english, start, end, block_bottom, look)
            drawn += english_rows
            arabic_bottom = english_top - look.line_gap
        if arabic:
            drawn += _arabic_rows(arabic, start, end, arabic_bottom, look)
    return head(look) + '\n' + '\n'.join(drawn) + '\n'
