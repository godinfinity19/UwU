"""Which moments of a video become clips, chosen with no language model (the owner's decision for the first
try): from YouTube's most-replayed curve, at the pauses in the video's captions.

A clip opens on a word that follows a pause and closes on a word a pause follows, so it never starts or
stops mid-phrase; it keeps out of the video's first and last seconds, where greetings and sign-offs sit; and
no two clips overlap or come closer than APART_SECONDS. Best first: with the curve, the stretch viewers
replayed most on average; without it, the stretch spoken most densely, and then the clips are spread over
the video so that they do not all come from one part of it.

Pure: words, curve and length in, moments out. The pause is the one that starts a new caption line, so a
clip's edges fall where its caption lines break.
"""
from __future__ import annotations

import math
from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from typing import Callable, Sequence

from ..runs import Failed
from .captions import LINE_BREAK_GAP

EDGE_SECONDS = 20.0  # no clip inside the video's first or last twenty seconds
APART_SECONDS = 20.0  # the least time between two clips
TOLERANCE = 1e-6  # word times are kept to the millisecond: no boundary is lost to how a float rounds
SCORE_DIGITS = 9  # scores equal to this many places are a tie: past it, they differ only by how floats round

Candidate = tuple[float, float, float]  # (score, start, end)
Times = list[tuple[float, float]]  # each word's (t0, t1), in order


@dataclass(frozen=True)
class Moment:
    """A stretch of the video to make a clip of, in video seconds, and the score it was chosen by: its mean
    replay value with the curve, its words a second without it."""
    start: float
    end: float
    score: float


def pick(words: Sequence[dict], heatmap: Sequence[tuple[float, float, float]], duration: float, *,
         count: int = 3, shortest: float = 60.0, longest: float = 90.0) -> list[Moment]:
    """Up to `count` moments of `shortest` to `longest` seconds, in video order: fewer when there is no room
    for more, Failed('no-moments') when there is room for none.

    Best first, each next one overlapping none chosen and keeping APART_SECONDS from each. Without the curve,
    the video between its edges is cut into `count` equal parts, and each part gives its best moment before
    any part gives a second one.
    """
    if count < 1 or not 0 < shortest <= longest:
        raise ValueError('count is one or more, and 0 < shortest <= longest')
    times = sorted((float(word['t0']), float(word['t1'])) for word in words)
    curve = _Curve(heatmap)
    parts = 1 if curve.starts else count
    candidates = _candidates(times, duration, shortest, longest, _scorer(times, curve))
    chosen = _choose(candidates, count, _part_of(duration, parts))
    if not chosen:
        raise Failed('no-moments')
    return [Moment(start=start, end=end, score=score) for score, start, end in sorted(chosen, key=lambda c: c[1])]


class _Curve:
    """The replay curve as steps, with its running area and covered length, so the mean over any stretch
    takes two lookups and not a pass over every point. A point overlapping an earlier one gives way to it."""

    def __init__(self, points: Sequence[tuple[float, float, float]]) -> None:
        self.starts: list[float] = []
        self._ends: list[float] = []
        self._values: list[float] = []
        self._area, self._covered = [0.0], [0.0]
        for start, end, value in sorted(point for point in points if all(map(math.isfinite, point))):
            start = max(start, self._ends[-1]) if self._ends else start
            if end > start:
                self.starts.append(start)
                self._ends.append(end)
                self._values.append(value)
                self._area.append(self._area[-1] + value * (end - start))
                self._covered.append(self._covered[-1] + end - start)

    def mean(self, start: float, end: float) -> float:
        """The curve's mean over [start, end], each point weighted by how much of it lies inside; 0 where it
        has no point."""
        area_to, covered_to = self._up_to(end)
        area_from, covered_from = self._up_to(start)
        covered = covered_to - covered_from
        return (area_to - area_from) / covered if covered > TOLERANCE else 0.0

    def _up_to(self, moment: float) -> tuple[float, float]:
        """The curve's area and covered length from its first point to `moment`."""
        index = bisect_right(self.starts, moment) - 1
        if index < 0:
            return 0.0, 0.0
        inside = min(moment, self._ends[index]) - self.starts[index]
        return self._area[index] + self._values[index] * inside, self._covered[index] + inside


def _scorer(times: Times, curve: _Curve) -> Callable[[int, int], float]:
    """How the stretch from word `first` to word `last` scores: its mean replay value, or without the curve
    its words a second."""
    if curve.starts:
        return lambda first, last: curve.mean(times[first][0], times[last][1])
    return lambda first, last: (last - first + 1) / (times[last][1] - times[first][0])


def _opens(times: Times, index: int) -> bool:
    """Whether a clip may open on this word: a pause comes before it (the video's start counts as one), and it
    starts past the first edge."""
    before = times[index - 1][1] if index else 0.0
    start = times[index][0]
    return start - before >= LINE_BREAK_GAP - TOLERANCE and start >= EDGE_SECONDS - TOLERANCE


def _closes(times: Times, index: int, duration: float) -> bool:
    """Whether a clip may close on this word: a pause comes after it (the video's end counts as one), and it
    ends short of the last edge."""
    after = times[index + 1][0] if index + 1 < len(times) else duration
    end = times[index][1]
    return after - end >= LINE_BREAK_GAP - TOLERANCE and end <= duration - EDGE_SECONDS + TOLERANCE


def _candidates(times: Times, duration: float, shortest: float, longest: float,
                score: Callable[[int, int], float]) -> list[Candidate]:
    """Every stretch that may become a clip, scored. Each opening word finds its closing words by bisect, so
    the work grows with the stretches that fit, never with every pair of words."""
    openings = [index for index in range(len(times)) if _opens(times, index)]
    closings = sorted((index for index in range(len(times)) if _closes(times, index, duration)),
                      key=lambda index: times[index][1])
    closing_times = [times[index][1] for index in closings]
    found: list[Candidate] = []
    for first in openings:
        start = times[first][0]
        reach = range(bisect_left(closing_times, start + shortest - TOLERANCE),
                      bisect_right(closing_times, start + longest + TOLERANCE))
        for last in (closings[k] for k in reach):
            if last >= first:
                found.append((round(score(first, last), SCORE_DIGITS), start, times[last][1]))
    return found


def _part_of(duration: float, parts: int) -> Callable[[float], int] | None:
    """Which of `parts` equal parts of the video between its edges a moment starting then falls in; None when
    the video is one part."""
    size = (duration - 2 * EDGE_SECONDS) / parts
    if parts < 2 or not size > 0:
        return None
    return lambda start: min(parts - 1, max(0, int((start - EDGE_SECONDS) / size)))


def _apart(one: Candidate, other: Candidate) -> bool:
    """Whether two stretches keep APART_SECONDS between them, which also means they do not overlap."""
    return one[1] >= other[2] + APART_SECONDS - TOLERANCE or other[1] >= one[2] + APART_SECONDS - TOLERANCE


def _choose(candidates: list[Candidate], count: int, part: Callable[[float], int] | None) -> list[Candidate]:
    """Best first (on a tie, the earlier start, then the earlier end), each next one apart from every one
    chosen. With `part`, a first pass takes at most one from each part of the video and a second fills the rest."""
    ranked = sorted(candidates, key=lambda candidate: (-candidate[0], candidate[1], candidate[2]))
    chosen: list[Candidate] = []
    for spread in ((True, False) if part else (False,)):
        taken: set[int] = set()
        for candidate in ranked:
            if len(chosen) == count:
                return chosen
            where = part(candidate[1]) if spread and part else None
            if where in taken or not all(_apart(candidate, other) for other in chosen):
                continue
            chosen.append(candidate)
            if where is not None:
                taken.add(where)
    return chosen
