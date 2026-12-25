"""Which moments of a video become clips, chosen with no language model (the owner's decision for the first
try): from YouTube's most-replayed curve, at the pauses in the video's captions.

A clip opens on a word that follows a pause and closes on a word a pause follows, so it never starts or
stops mid-phrase; it keeps out of the video's first and last seconds, where greetings and sign-offs sit; and
no two clips overlap or come closer than APART_SECONDS. Best first: with the curve, the stretch viewers
replayed most on average; without it, the stretch spoken most densely, and then the clips are spread over
the video so that they do not all come from one part of it.

Stories are chosen in one of two styles the customer picks (the owner's order of 2026-11-27). Highlights are
moments of their own, STORY_SECONDS exactly, chosen as clips are; a highlight's last second falls inside a pause,
so no word is cut. A passage is the best stretch cut into parts that follow one another, for content worth
following from one story to the next: a part ends at its last pause past PART_SHORTEST seconds and never past
STORY_SECONDS, and the next opens on the word after, so nothing said is left out.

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
from .timeline import LEAD_SECONDS

EDGE_SECONDS = 20.0  # no clip inside the video's first or last twenty seconds
APART_SECONDS = 20.0  # the least time between two clips
TOLERANCE = 1e-6  # word times are kept to the millisecond: no boundary is lost to how a float rounds
SCORE_DIGITS = 9  # scores equal to this many places are a tie: past it, they differ only by how floats round
STORY_SECONDS = 30.0  # a highlight lasts exactly this, a passage's part at most (inside both Meta APIs' 60)
PART_SHORTEST = 20.0  # a passage's part ends at its last pause after this many seconds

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


def pick_highlights(words: Sequence[dict], heatmap: Sequence[tuple[float, float, float]], duration: float, *,
                    count: int) -> list[Moment]:
    """Up to `count` stories of exactly STORY_SECONDS, each a moment of its own, in video order: one opens on a
    word a pause comes before and ends inside the pause its last second falls in. Chosen as clips are: best
    first, apart, and spread over the video without the curve. Fewer when there is no room for more,
    Failed('no-moments') when there is room for none."""
    if count < 1:
        raise ValueError('count is one or more')
    times = sorted((float(word['t0']), float(word['t1'])) for word in words)
    curve = _Curve(heatmap)
    candidates = _story_candidates(times, duration, _scorer(times, curve, lasting=STORY_SECONDS))
    chosen = _choose(candidates, count, _part_of(duration, 1 if curve.starts else count))
    if not chosen:
        raise Failed('no-moments')
    return [Moment(start=start, end=end, score=score) for score, start, end in sorted(chosen, key=lambda c: c[1])]


def pick_passage(words: Sequence[dict], heatmap: Sequence[tuple[float, float, float]], duration: float, *,
                 count: int) -> list[Moment]:
    """Up to `count` stories that follow one another: one stretch of the video cut into parts where `_part_end`
    says, each next part opening on the word after the last one's last word. The stretch with the most parts
    wins, then the one viewers replayed most (without the curve, the one spoken most densely), then the earlier.
    Fewer when the video has room for fewer, Failed('no-moments') when no part fits."""
    if count < 1:
        raise ValueError('count is one or more')
    times = sorted((float(word['t0']), float(word['t1'])) for word in words)
    ends = [end for _, end in times]
    score = _scorer(times, _Curve(heatmap))
    best: tuple[tuple[int, float, float], list[tuple[float, float, int]]] | None = None
    for first in (index for index in range(len(times)) if _opens(times, index)):
        parts = _passage_from(times, ends, first, count, duration)
        if not parts:
            continue  # no part fits after this word: another opening may still give a passage
        rank = (len(parts), round(score(first, parts[-1][2]), SCORE_DIGITS), -times[first][0])
        if best is None or rank > best[0]:
            best = (rank, parts)
    if best is None:
        raise Failed('no-moments')
    (_, value, _), parts = best
    return [Moment(start=start, end=end, score=value) for start, end, _ in parts]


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


def _scorer(times: Times, curve: _Curve, *, lasting: float | None = None) -> Callable[[int, int], float]:
    """How the stretch from word `first` to word `last` scores: its mean replay value, or without the curve
    its words a second. `lasting` is for a stretch shown for that long whatever its words span, a highlight: its
    words are counted over it, so a word alone in a long silence does not beat full talk."""
    if curve.starts:
        return lambda first, last: curve.mean(times[first][0], times[last][1])
    if lasting is not None:
        return lambda first, last: (last - first + 1) / lasting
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
    return (_gap_after(times, index, duration) >= LINE_BREAK_GAP - TOLERANCE
            and times[index][1] <= duration - EDGE_SECONDS + TOLERANCE)


def _gap_after(times: Times, index: int, duration: float) -> float:
    """The silence after word `index`: until the next word, or after the last word until the video's end."""
    after = times[index + 1][0] if index + 1 < len(times) else duration
    return after - times[index][1]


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


def _story_candidates(times: Times, duration: float, score: Callable[[int, int], float]) -> list[Candidate]:
    """Every highlight there may be: STORY_SECONDS from LEAD_SECONDS before a word a pause comes before (the
    picture a clip shows before its first word, inside that pause), when the last word to start before its end
    has ended by then and a pause follows it."""
    starts = [start for start, _ in times]
    found: list[Candidate] = []
    for first in (index for index in range(len(times)) if _opens(times, index)):
        start = round(times[first][0] - LEAD_SECONDS, 3)
        end = round(start + STORY_SECONDS, 3)
        last = bisect_left(starts, end - TOLERANCE) - 1  # the last word to start before the story ends
        if (last >= first and times[last][1] <= end + TOLERANCE and _closes(times, last, duration)
                and end <= duration + TOLERANCE):
            found.append((round(score(first, last), SCORE_DIGITS), start, end))
    return found


def _passage_from(times: Times, ends: list[float], first: int, count: int,
                  duration: float) -> list[tuple[float, float, int]]:
    """The parts of the passage that opens on word `first`, each as (start, end, its last word), until there are
    `count` of them or the next one does not fit. The first opens LEAD_SECONDS before its first word, as a clip
    does; each next one opens where the last one ended, past a long silence only."""
    parts: list[tuple[float, float, int]] = []
    opening, start = first, round(times[first][0] - LEAD_SECONDS, 3)
    while len(parts) < count and opening < len(times):
        found = _part_end(times, ends, opening, start, duration)
        if found is None:
            break
        last, end, following = found
        parts.append((start, end, last))
        opening, start = last + 1, following
    return parts


def _part_end(times: Times, ends: list[float], opening: int, start: float,
              duration: float) -> tuple[int, float, float] | None:
    """Where a part that starts at `start` and opens on word `opening` ends: its last word, the second it ends
    on, and the second the next part starts at.

    The last word is the last one a pause follows that ends between PART_SHORTEST and STORY_SECONDS in, short of
    the video's last edge; with no pause there, the one followed by the widest gap, so a part never ends inside a
    word. The part ends in the silence after it, leaving the next word its LEAD_SECONDS (half the silence when
    that is shorter), and never past STORY_SECONDS; the next part starts there, or LEAD_SECONDS before its first
    word when a long silence lies between. Words follow one another, so their ends rise and are searched by
    bisection; None when no word ends in that window."""
    window = range(max(opening, bisect_left(ends, start + PART_SHORTEST - TOLERANCE)),
                   bisect_right(ends, min(start + STORY_SECONDS, duration - EDGE_SECONDS) + TOLERANCE))
    if not window:
        return None
    paused = [index for index in window if _gap_after(times, index, duration) >= LINE_BREAK_GAP - TOLERANCE]
    last = paused[-1] if paused else max(window, key=lambda index: (round(_gap_after(times, index, duration), 3), index))
    after = times[last + 1][0] if last + 1 < len(times) else duration
    boundary = after - min(LEAD_SECONDS, (after - times[last][1]) / 2)
    end = round(min(boundary, start + STORY_SECONDS), 3)
    return last, end, round(max(end, after - LEAD_SECONDS), 3)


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
