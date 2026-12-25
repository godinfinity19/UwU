"""A clip's section cut from the owner's file on this server (ADR-173, plan section 5.6), in place of a section fetched
from YouTube (`youtube.fetch_section`).

The section is cut without encoding, as yt-dlp cuts one: ffmpeg seeks the picture to the keyframe at or before the
asked start and the sound to its own frame there, and is told to keep the file's timestamps, counted from the file's
start, so the section's first timestamp says which second of the video it begins at (`clock.origin`). Every stage after it reads it as it reads a
fetched section. It holds the first picture and the first sound and nothing else: an export may carry a second sound
or subtitles, which a clip does not use.

The small copy the presenter is found on is encoded, the picture alone at SMALL_LINES, on the same clock.
"""
from __future__ import annotations

import math
from pathlib import Path

from . import media

SMALL_LINES = 360
"""As tall as the small copy fetched from YouTube (`youtube.SMALL_PICTURE`) at most."""
SECTION_SUFFIX = '.mkv'


def _checked(start: float, end: float, target: Path) -> None:
    if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end) or target.suffix != SECTION_SUFFIX:
        raise ValueError('a section runs forward from zero or later, into an .mkv file')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.unlink(missing_ok=True)  # a file left by an earlier attempt is never taken as this one's


def _from(file: Path, start: float, end: float) -> list[str]:
    """The input, read from `start` to `end` of the file, its timestamps kept and counted from the file's own start:
    the clock the file's words are heard on (`hear.cut`). A camcorder's `.mts`, a recorded stream's `.ts` and a `.mpg`
    start at a number of their own (`-start_at_zero`), and some of their packets carry no time, which Matroska does not
    take (`+genpts`)."""
    return ['-start_at_zero', '-fflags', '+genpts', '-ss', f'{start:.3f}', '-to', f'{end:.3f}', '-copyts', '-i', str(file)]


def cut_section(file: Path, start: float, end: float, target: Path, *, log: Path) -> None:
    """The file from `start` to `end`, its first picture and first sound as they are, into `target`, an .mkv file.
    Failed as `media.run` fails, a file with no sound included."""
    _checked(start, end, target)
    media.run([*media.FFMPEG, *_from(file, start, end), '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'matroska',
               str(target)], log=log, timeout=media.limit(end - start))


def cut_small(file: Path, start: float, end: float, target: Path, *, log: Path) -> None:
    """The picture alone from `start` to `end`, at SMALL_LINES tall at most, into `target`, an .mkv file."""
    _checked(start, end, target)
    media.run([*media.FFMPEG, *_from(file, start, end), '-map', '0:v:0', '-an', '-vf', f'scale=-2:min(ih\\,{SMALL_LINES})',
               '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-f', 'matroska', str(target)],
              log=log, timeout=media.limit(end - start))
