"""Where a section's file begins in the video's own clock.

yt-dlp cuts a section without encoding: ffmpeg seeks the picture and the sound each on its own, and each
begins at its own seek point before the asked start, the picture at a keyframe a few seconds back and
YouTube's Opus sound at a point up to ten seconds back. Left alone, ffmpeg then restarts the clock at the
earlier of the two, and nothing in the file says where the asked start fell. So a section is fetched with
ffmpeg told to keep the video's timestamps (`youtube.fetch_section`), and its first timestamp is read here
as what it is: the second of the video the file begins at.

The first try guessed that second from the section's pauses, searching six seconds either way. On customer
zero (run 21, 2026-11-14) a section began about 7 s before its asked start: the guess answered none, the
words were placed 7 s early, and the clip opened and closed 7 s early with its captions ahead of its speech.
"""
from __future__ import annotations

import math

from ..runs import Failed

END_TOLERANCE_SECONDS = 1.5  # how far from its asked end, or after its asked start, a kept clock may read
LONGEST_LEAD_SECONDS = 30.0  # a seek point lies seconds before the asked start, never half a minute


def origin(start: float, length: float, asked_start: float, asked_end: float) -> float:
    """The second of the video at which a section's file begins. Failed('no-clock') when the file did not keep
    the video's clock: a word placed on a clock nobody can read is a caption shown at the wrong moment.

    `start` and `length` are ffprobe's for the file (`media.span`); the section was asked from `asked_start`
    to `asked_end` of the video. A file that kept the clock ends where it was asked to end. ffprobe gives a
    Matroska file whose timestamps do not start at zero the time its last packet ends at as its length, and
    another build may give the length itself, so either reading may match. A file whose clock restarted begins
    at zero and ends its own length later: that matches only for a section cut from the video's first second
    or two, where zero is the video's clock anyway.
    """
    numbers = (start, length, asked_start, asked_end)
    if not all(isinstance(number, (int, float)) and not isinstance(number, bool) and math.isfinite(number) for number in numbers):
        raise Failed('no-clock')
    ends_where_asked = any(abs(end - asked_end) <= END_TOLERANCE_SECONDS for end in (length, start + length))
    begins_just_before = asked_start - LONGEST_LEAD_SECONDS <= start <= asked_start + END_TOLERANCE_SECONDS
    if not (ends_where_asked and begins_just_before):
        raise Failed('no-clock')
    return round(float(start), 3)
