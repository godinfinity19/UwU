"""A clip's timeline: which words it holds, which stretches of the section stay, and its caption file.

Ported from the content-repost prototype's `clip.py` (its `_kept_intervals` and `_caption_events`), without
its command line, framing or rendering. There a person wrote each clip's edit by hand; here `auto_edit`
makes it from YouTube's own words, which were closer to the corrected captions than our recogniser (4.4%
of words differ against 16%), so the first try needs no language model.

Every time here is in the section's own clock, where its earliest stream starts at zero, until it is
mapped to the clip's clock through the kept intervals.
"""
from __future__ import annotations

from dataclasses import dataclass

from ..runs import Failed
from . import captions, edl

LEAD_SECONDS = 0.15  # picture before the first word
TAIL_SECONDS = 0.45  # picture after the last word
LONGEST_PAUSE = 0.8  # silences longer than this are tightened
BREATH = 0.4  # what a tightened silence keeps
SHORTEST_CAPTION = 0.2  # seconds: a line shown for less, once pauses are tightened, is left out
FEWEST_WORDS = 20  # a moment holding fewer words is too short to make a clip of
# A section download can begin its picture seconds after its sound, at the nearest keyframe. A clip that
# would open before its first frame opens on the first word starting this long after it instead: more
# than LEAD_SECONDS, so the moved start itself falls after the first frame.
PICTURE_MARGIN = 0.2
SHORTEST_CLIP = 30.0  # seconds: a clip that a late picture would leave shorter than this is not made


@dataclass(frozen=True)
class Timeline:
    """What a clip shows, decided before anything is rendered.

    `start` and `end` bound the clip in the section's clock; `intervals` are the stretches of that range
    the clip keeps, on the frame grid; `events` are its caption lines in the clip's own clock, and `ass`
    the subtitle file that draws them. `tightened_seconds` is how much the tightened pauses took out.
    """
    start: float
    end: float
    intervals: list[edl.Interval]
    events: list[dict]
    ass: str
    output_length: float
    tightened_seconds: float


def auto_edit(words: list[dict], start_word: int, end_word: int) -> dict:
    """The edit a person wrote by hand in the prototype, made from YouTube's words alone.

    Its caption lines carry the words' own text as Arabic, with no English: the first try has no language
    model to correct or translate them. The lines are cut from the clip's own words, so the first and the
    last word are always captioned: a line cut from the whole section can straddle either end, and the
    clip would leave it out.
    """
    if not 0 <= start_word <= end_word < len(words):
        raise ValueError('the clip\'s word range lies outside the section\'s words')
    lines = captions.segment(words[start_word:end_word + 1])
    return {
        'start_word': start_word,
        'end_word': end_word,
        'lines': [{'w0': start_word + line['w0'], 'w1': start_word + line['w1'], 'ar': line['text'], 'en': ''}
                  for line in lines],
    }


def words_for(moment_start: float, moment_end: float, words: list[dict]) -> tuple[int, int]:
    """The clip's first and last words for a chosen moment, as indices into the section's words (in time
    order, as YouTube gives them): the first word starting at or after the moment's start, and the last
    ending at or before its end, so the clip never opens or closes on half a word. A moment holding fewer
    than FEWEST_WORDS is refused: too short to make a clip of, or a stretch where little is said."""
    first = next((index for index, word in enumerate(words) if word['t0'] >= moment_start), None)
    last = next((index for index in range(len(words) - 1, -1, -1) if words[index]['t1'] <= moment_end), None)
    if first is None or last is None or last - first + 1 < FEWEST_WORDS:
        raise Failed('no-words')
    return first, last


def plan_timeline(facts: dict, words: list[dict], silences: list[dict], edit: dict) -> Timeline:
    """The clip's timeline from its edit: its range in the section, the stretches that stay once long pauses
    are tightened, and its captions in the clip's own clock with the file that draws them.

    `facts` are the section's (`media.probe`), `words` its timed words and `silences` its pauses
    (`media.silences`), all in the section's clock. Word times are first moved out of the silences around
    them, so a caption shows when its words are heard and not inside the pause before them.
    """
    snapped = captions.snap_to_speech(words, silences)
    first_word, start, end = _source_range(facts, snapped, edit)
    intervals = _kept_intervals(facts, snapped, silences, edit, start, end)
    length = edl.total_length(intervals)
    events = _caption_events(snapped, edit, intervals, first_word)
    return Timeline(
        start=round(start, 3),
        end=round(end, 3),
        intervals=intervals,
        events=events,
        ass=captions.build_ass(events, tag='', length=length),
        output_length=round(length, 2),
        tightened_seconds=round((end - start) - length, 2),
    )


def _source_range(facts: dict, words: list[dict], edit: dict) -> tuple[int, float, float]:
    """The clip's first word and its range in the section: a little picture before its first word and
    after its last. A clip that would open before the section's first frame opens on the first word
    starting PICTURE_MARGIN after that frame; Failed('no-picture') when that leaves no word or under
    SHORTEST_CLIP seconds.

    A story's edit names its range (`span`), chosen to end inside a pause and to last exactly what it must:
    it is kept as it is, and one that would open before the section's first frame is refused, never moved."""
    first_word, last_word = edit['start_word'], edit['end_word']
    if 'span' in edit:
        start, end = edit['span']
        if start < facts['picture_start']:
            raise Failed('no-picture')
        return first_word, max(0.0, start), min(facts['duration'], end)
    start = max(0.0, words[first_word]['t0'] - LEAD_SECONDS)
    end = min(facts['duration'], words[last_word]['t1'] + TAIL_SECONDS)
    first_frame = facts['picture_start']
    if start >= first_frame:
        return first_word, start, end
    later = next((index for index in range(first_word, last_word + 1) if words[index]['t0'] >= first_frame + PICTURE_MARGIN), None)
    if later is None:
        raise Failed('no-picture')
    start = max(0.0, words[later]['t0'] - LEAD_SECONDS)
    if end - start < SHORTEST_CLIP:
        raise Failed('no-picture')
    return later, start, end


def _kept_intervals(facts: dict, words: list[dict], silences: list[dict], edit: dict, start: float, end: float) -> list[edl.Interval]:
    """The stretches of the clip's range that stay once its long pauses are tightened, on the frame grid."""
    # A hold names the word a watched pause follows; its moment is the middle of the gap after that word.
    holds = [((words[hold['after_word']]['t1'] + words[hold['after_word'] + 1]['t0']) / 2, hold['seconds'])
             for hold in edit.get('holds', [])]
    kept = edl.keep_intervals(start, end, silences, holds=holds,
                              longest_pause=edit.get('longest_pause', LONGEST_PAUSE), breath=edit.get('breath', BREATH))
    return edl.snap_to_frames(kept, edl.OUT_FPS)  # the render cuts its frames on the clip's rate, not the source's


def _caption_events(words: list[dict], edit: dict, intervals: list[edl.Interval], first_word: int) -> list[dict]:
    """The edit's caption lines in the clip's clock, none overlapping the next. A line that begins before
    the clip's first word is left out: it would show words the clip does not hold."""
    lines = [line for line in edit['lines'] if line['w0'] >= first_word and line['w1'] <= edit['end_word']]
    events = []
    for line, (t0, t1) in zip(lines, captions.line_times(lines, words)):
        shown_from, shown_to = edl.to_output_time(t0, intervals), edl.to_output_time(t1, intervals)
        if shown_to - shown_from >= SHORTEST_CAPTION:
            events.append({'start': round(shown_from, 2), 'end': round(shown_to, 2), 'ar': line.get('ar', ''), 'en': line.get('en', '')})
    for current, following in zip(events, events[1:]):
        current['end'] = min(current['end'], following['start'])
    return events
