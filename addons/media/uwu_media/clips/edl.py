"""The edit decision list: which stretches of the source a clip keeps, and where each source moment lands
in the output once long silences are tightened.

Ported unchanged from the content-repost prototype: its joins were measured to land in true silence
(the loudest of nine at -41 dB) on the clips the owner has seen.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Interval:
    start: float
    end: float

    @property
    def length(self) -> float:
        return self.end - self.start


QUIET_MARGIN = 0.05  # a join stays at least this far inside true silence, in seconds
SHORTEST_CUT = 0.1  # removing less than this is not worth a join
OUT_FPS = 30  # a clip's frames a second, and the grid its stretches are cut on


def merge_silences(silences: list[dict], *, bridge: float = 0.2) -> list[dict]:
    """Silences separated by less than `bridge` seconds of sound (a click, a breath) count as one pause.
    Each pause keeps its truly silent `parts`, so that a join can be placed inside one of them."""
    merged: list[dict] = []
    for silence in sorted(silences, key=lambda s: s['start']):
        part = (silence['start'], silence['end'])
        if merged and silence['start'] - merged[-1]['end'] < bridge:
            merged[-1]['end'] = max(merged[-1]['end'], silence['end'])
            merged[-1]['parts'].append(part)
        else:
            merged.append({'start': silence['start'], 'end': silence['end'], 'parts': [part]})
    return merged


def _quiet_moment(parts: list[tuple[float, float]], wanted: float, *, before: bool) -> float:
    """`wanted` when it lies at least QUIET_MARGIN inside one of the silent parts; otherwise the nearest
    such moment before it (`before`) or after it. `wanted` itself when there is none."""
    inner = [(a + QUIET_MARGIN, b - QUIET_MARGIN) for a, b in parts if b - a > 2 * QUIET_MARGIN]
    if before:
        return max((min(wanted, b) for a, b in inner if a <= wanted), default=wanted)
    return min((max(wanted, a) for a, b in inner if b >= wanted), default=wanted)


def keep_intervals(clip_start: float, clip_end: float, silences: list[dict], *, longest_pause: float, breath: float,
                   holds: list[tuple[float, float]] = ()) -> list[Interval]:
    """The clip's range minus the middle of every pause longer than `longest_pause`.

    A tightened pause keeps `breath` seconds, half on each side of the join, so speech never starts on
    the join itself. `holds` are (moment, seconds) pairs: the pause around a moment keeps that many
    seconds instead, for a pause the viewer should watch (a card being turned). Both sides of a join are
    moved into true silence: a pause can hold small noises, and a join on one of them ticks.
    """
    intervals: list[Interval] = []
    cursor = clip_start
    for pause in merge_silences(silences):
        start, end = max(pause['start'], clip_start), min(pause['end'], clip_end)
        kept = next((seconds for moment, seconds in holds if pause['start'] <= moment <= pause['end']), breath)
        if end - start <= max(longest_pause, kept):
            continue
        parts = [(max(a, clip_start), min(b, clip_end)) for a, b in pause['parts']]
        cut_from = _quiet_moment(parts, start + kept / 2, before=True)
        cut_to = _quiet_moment(parts, end - kept / 2, before=False)
        if cut_to - cut_from < SHORTEST_CUT:
            continue
        if cut_from > cursor:
            intervals.append(Interval(cursor, cut_from))
        cursor = cut_to
    if clip_end > cursor:
        intervals.append(Interval(cursor, clip_end))
    return intervals


def to_output_time(source_time: float, intervals: list[Interval]) -> float:
    """Where a source moment lands in the output. A moment inside a removed stretch lands on its cut."""
    elapsed = 0.0
    for interval in intervals:
        if source_time < interval.start:
            return elapsed
        if source_time <= interval.end:
            return elapsed + (source_time - interval.start)
        elapsed += interval.length
    return elapsed


def to_source_time(output_time: float, intervals: list[Interval]) -> float:
    """The source moment shown at an output time (the inverse of `to_output_time`)."""
    elapsed = 0.0
    for interval in intervals:
        if output_time <= elapsed + interval.length:
            return interval.start + (output_time - elapsed)
        elapsed += interval.length
    return intervals[-1].end


def total_length(intervals: list[Interval]) -> float:
    return sum(interval.length for interval in intervals)


def cut_times(intervals: list[Interval]) -> list[float]:
    """Output times of the joins between kept intervals."""
    times, elapsed = [], 0.0
    for interval in intervals[:-1]:
        elapsed += interval.length
        times.append(elapsed)
    return times


def snap_to_frames(intervals: list[Interval], fps: float) -> list[Interval]:
    """Move every boundary onto the video's frame grid, so picture and sound keep the same lengths."""
    snapped = []
    for interval in intervals:
        start, end = round(interval.start * fps) / fps, round(interval.end * fps) / fps
        if end - start >= 2 / fps:
            snapped.append(Interval(start, end))
    return snapped


def shot_changes(intervals: list[Interval], phrases: list[tuple[float, bool]], *,
                 shortest: float, settled: float, longest: float) -> list[float]:
    """Output times where the framing changes between the wide shot and the tight one.

    Every cut changes it, so a tightened pause reads as a change of camera and not as a jump. Inside a
    long stretch it changes on the start of a sentence once the shot has run `settled` seconds; a stretch
    with no sentence start changes on any phrase start before it would pass `longest`. No shot made this
    way is shorter than `shortest`. `phrases` are (output time, starts a sentence) pairs in order.
    """
    changes: list[float] = []
    start = elapsed = 0.0
    for index, interval in enumerate(intervals):
        elapsed += interval.length
        while True:
            candidates = [(at, sentence) for at, sentence in phrases if start + settled <= at <= elapsed - shortest]
            in_time = [at for at, _ in candidates if at <= start + longest]
            sentence_start = next((at for at, sentence in candidates if sentence and at <= start + longest), None)
            if sentence_start is not None:
                choice = sentence_start
            elif candidates and elapsed - start > longest:
                choice = in_time[-1] if in_time else candidates[0][0]
            else:
                break
            changes.append(choice)
            start = choice
        if index < len(intervals) - 1:
            changes.append(elapsed)
            start = elapsed
    return changes


def shots(changes: list[float], length: float) -> list[tuple[float, float, str]]:
    """The clip as (start, end, framing) stretches, opening wide and alternating at every change."""
    edges = [0.0, *changes, length]
    return [(a, b, 'wide' if i % 2 == 0 else 'tight') for i, (a, b) in enumerate(zip(edges, edges[1:]))]


def select_expression(intervals: list[Interval]) -> str:
    """The ffmpeg `select`/`aselect` expression that keeps exactly these intervals.

    Half-open (start included, end excluded), with a millisecond of slack against rounding, so an
    interval of n frames keeps n frames of picture and the same length of sound.
    """
    return '+'.join(f'gte(t,{i.start - 0.001:.4f})*lt(t,{i.end - 0.001:.4f})' for i in intervals)
