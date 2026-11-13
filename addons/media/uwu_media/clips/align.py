"""Where YouTube's caption words sit against a downloaded section's own sound.

YouTube times its automatic captions against the whole video, and a section's clock starts where its
download began, give or take how the cut fell on the stream. The words are moved by the offset at which
they cover the section's silences least: a minute and a half of speech has a hundred words or more and
a few dozen pauses, which leave one clear best. When no offset is clearly better than none, none is used.
"""
from __future__ import annotations

STEP_SECONDS = 0.02
REACH_SECONDS = 6.0  # a section starts on the stream's keyframe at most a few seconds from where it was asked
MIN_GAIN_SECONDS = 0.15  # the speech an offset must take out of silence, over none, to be trusted


def _in_silence(spans: list[tuple[float, float]], silences: list[tuple[float, float]]) -> float:
    """Seconds of the word spans that fall inside silences. Both lists are sorted by start."""
    total, first = 0.0, 0
    for start, end in spans:
        while first < len(silences) and silences[first][1] <= start:
            first += 1
        index = first
        while index < len(silences) and silences[index][0] < end:
            total += min(end, silences[index][1]) - max(start, silences[index][0])
            index += 1
    return total


def offset(words: list[dict], silences: list[dict]) -> float:
    """The seconds to add to every word's times so the words fall on the section's speech."""
    spans = sorted((float(w['t0']), float(w['t1'])) for w in words)
    quiet = sorted((float(s['start']), float(s['end'])) for s in silences)
    if not spans or not quiet:
        return 0.0
    unmoved = _in_silence(spans, quiet)
    best, least = 0.0, unmoved
    reach = round(REACH_SECONDS / STEP_SECONDS)
    for step in range(-reach, reach + 1):
        moved = step * STEP_SECONDS
        covered = _in_silence([(a + moved, b + moved) for a, b in spans], quiet)
        if covered < least - 1e-9:
            best, least = moved, covered
    return round(best, 3) if unmoved - least >= MIN_GAIN_SECONDS else 0.0


def shifted(words: list[dict], by: float) -> list[dict]:
    """The words moved by `by` seconds; every other field kept."""
    return [{**w, 't0': round(float(w['t0']) + by, 3), 't1': round(float(w['t1']) + by, 3)} for w in words]
