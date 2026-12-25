"""A clip's timeline: its words, the stretches that stay, its captions, and a section whose picture starts late;
and a story's, which keeps the span it was chosen with."""
from __future__ import annotations

import math
import unittest

from uwu_media.clips import captions, edl, timeline
from uwu_media.runs import Failed

FPS = 25.0
FRAME = 1 / FPS


def speech(count: int, *, start: float = 1.0, pitch: float = 0.4, spoken: float = 0.3,
           pauses: dict[int, float] | None = None) -> tuple[list[dict], list[dict]]:
    """`count` words named by their index, one every `pitch` seconds and each `spoken` long, with `pauses`
    adding seconds after a word. Answers the words, and the silences a detector finds: before the first
    word and in every gap of 0.45 s or more."""
    words, extra = [], 0.0
    for index in range(count):
        t0 = round(start + pitch * index + extra, 3)
        words.append({'w': f'w{index}', 't0': t0, 't1': round(t0 + spoken, 3), 'p': 1.0})
        extra += (pauses or {}).get(index, 0.0)
    gaps = [{'start': a['t1'], 'end': b['t0']} for a, b in zip(words, words[1:]) if b['t0'] - a['t1'] >= 0.45]
    return words, [{'start': 0.0, 'end': words[0]['t0']}, *gaps]


def facts(duration: float, *, picture_from: float = 0.0) -> dict:
    """A section's facts as `media.probe` gives them."""
    return {'duration': duration, 'width': 1920, 'height': 1080, 'fps': FPS, 'video_codec': 'h264',
            'start': 0.0, 'picture_start': picture_from}


def styles(ass: str) -> list[str]:
    return [line.split(',')[3] for line in ass.splitlines() if line.startswith('Dialogue:')]


class AutoEditTest(unittest.TestCase):
    def setUp(self) -> None:
        self.words, _ = speech(30)

    def test_every_word_of_the_clip_is_captioned_in_arabic_alone(self) -> None:
        edit = timeline.auto_edit(self.words, 7, 26)
        self.assertEqual((edit['start_word'], edit['end_word']), (7, 26))
        lines = edit['lines']
        self.assertEqual((lines[0]['w0'], lines[-1]['w1']), (7, 26))
        for previous, line in zip(lines, lines[1:]):
            self.assertEqual(line['w0'], previous['w1'] + 1, 'no word is left between two lines')
        for line in lines:
            self.assertEqual(line['ar'], ' '.join(self.words[i]['w'] for i in range(line['w0'], line['w1'] + 1)))
            self.assertEqual(line['en'], '')

    def test_the_edit_has_no_tag_title_hook_or_hold(self) -> None:
        self.assertEqual(set(timeline.auto_edit(self.words, 0, 29)), {'start_word', 'end_word', 'lines'})

    def test_a_clip_starting_inside_one_of_the_sections_lines_still_captions_its_first_word(self) -> None:
        self.assertIn((5, 9), [(line['w0'], line['w1']) for line in captions.segment(self.words)])  # it straddles word 7
        self.assertEqual(timeline.auto_edit(self.words, 7, 26)['lines'][0]['w0'], 7)

    def test_a_range_outside_the_words_is_the_callers_mistake(self) -> None:
        for first, last in ((-1, 10), (10, 30), (12, 11)):
            with self.assertRaises(ValueError):
                timeline.auto_edit(self.words, first, last)


class ClipGridTest(unittest.TestCase):
    def test_a_clip_is_cut_on_its_own_thirty_frames_a_second_whatever_the_sources_rate(self) -> None:
        # the render puts the source on 30 frames a second before it keeps any, so a boundary off that grid would give
        # each stretch a frame more or less than its sound, and the joins would add them up
        words, silences = speech(60, pauses={index: 2.3 for index in (9, 19, 29, 39, 49)})
        for rate in (25.0, 24000 / 1001, 29.97, 60.0):
            with self.subTest(rate=rate):
                plan = timeline.plan_timeline(facts(80.0) | {'fps': rate}, words, silences, timeline.auto_edit(words, 0, 59))
                self.assertGreater(len(plan.intervals), 4)
                for interval in plan.intervals:
                    for at in (interval.start, interval.end):
                        self.assertAlmostEqual(at * 30, round(at * 30), places=6)


class WordsForTest(unittest.TestCase):
    def setUp(self) -> None:
        self.words, _ = speech(60)  # word i is spoken from 1.0 + 0.4 i for 0.3 s

    def test_the_clip_holds_only_whole_words_inside_the_moment(self) -> None:
        # word 5 starts before the moment (3.0 s) and word 47 ends after it (20.1 s): both are left out
        self.assertEqual(timeline.words_for(3.1, 20.0, self.words), (6, 46))

    def test_words_right_on_the_moments_edges_are_kept(self) -> None:
        self.assertEqual(timeline.words_for(3.0, 20.1, self.words), (5, 47))

    def test_twenty_words_are_enough_and_nineteen_are_not(self) -> None:
        self.assertEqual(timeline.words_for(1.0, 8.9, self.words), (0, 19))
        with self.assertRaises(Failed) as refused:
            timeline.words_for(1.0, 8.5, self.words)
        self.assertEqual(refused.exception.code, 'no-words')

    def test_a_moment_where_nothing_is_said_is_refused(self) -> None:
        for start, end in ((40.0, 60.0), (10.0, 9.0)):
            with self.assertRaises(Failed) as refused:
                timeline.words_for(start, end, self.words)
            self.assertEqual(refused.exception.code, 'no-words')


class PlanTimelineTest(unittest.TestCase):
    def setUp(self) -> None:
        # forty words, with a pause of 2.1 s after the twentieth: silent from 8.9 s to 11.0 s
        self.words, self.silences = speech(40, pauses={19: 2.0})
        self.plan = timeline.plan_timeline(facts(30.0), self.words, self.silences, timeline.auto_edit(self.words, 0, 39))

    def test_the_clip_runs_from_just_before_its_first_word_to_just_after_its_last(self) -> None:
        # the first word starts at 1.0 s and the last ends at 18.9 s
        self.assertEqual((self.plan.start, self.plan.end), (round(1.0 - timeline.LEAD_SECONDS, 3), round(18.9 + timeline.TAIL_SECONDS, 3)))

    def test_a_long_pause_is_tightened_to_a_breath_with_its_join_inside_it(self) -> None:
        intervals = self.plan.intervals
        self.assertEqual(len(intervals), 2, 'one join, in the pause')
        for got, wanted in zip([b for i in intervals for b in (i.start, i.end)], [0.85, 9.1, 10.8, 19.35]):
            self.assertAlmostEqual(got, wanted, delta=FRAME / 2 + 1e-9)
        kept = edl.to_output_time(11.0, intervals) - edl.to_output_time(8.9, intervals)
        self.assertAlmostEqual(kept, timeline.BREATH, delta=FRAME)
        # four boundaries, each moved onto the frame grid by up to half a frame
        self.assertAlmostEqual(self.plan.tightened_seconds, 2.1 - timeline.BREATH, delta=2 * FRAME)

    def test_the_lengths_agree_with_the_kept_stretches(self) -> None:
        length = edl.total_length(self.plan.intervals)
        self.assertEqual(self.plan.output_length, round(length, 2))
        self.assertAlmostEqual(self.plan.tightened_seconds, (self.plan.end - self.plan.start) - length, delta=0.01)

    def test_captions_follow_one_another_inside_the_clip(self) -> None:
        events = self.plan.events
        self.assertEqual([event['ar'] for event in events][:2], ['w0 w1 w2 w3 w4', 'w5 w6 w7 w8 w9'])
        self.assertEqual(len(events), 8)  # forty words, five to a line
        for event in events:
            self.assertLess(event['start'], event['end'])
            self.assertGreaterEqual(event['start'], 0.0)
            self.assertLessEqual(event['end'], self.plan.output_length)
        for previous, event in zip(events, events[1:]):
            self.assertLessEqual(previous['end'], event['start'])

    def test_the_caption_file_draws_arabic_rows_only(self) -> None:
        self.assertEqual(styles(self.plan.ass), ['AR'] * 2 * len(self.plan.events))

    def test_a_caption_shows_when_its_word_is_heard_not_inside_the_pause_before_it(self) -> None:
        words = [*self.words]
        words[20] = {**words[20], 't0': 10.7}  # the recogniser starts the word inside the pause before it
        plan = timeline.plan_timeline(facts(30.0), words, self.silences, timeline.auto_edit(words, 0, 39))
        after_pause = next(event for event in plan.events if event['ar'].startswith('w20 '))
        self.assertAlmostEqual(after_pause['start'], edl.to_output_time(11.0, plan.intervals), delta=0.01)

    def test_a_held_pause_keeps_the_seconds_its_edit_asks_for(self) -> None:
        edit = {**timeline.auto_edit(self.words, 0, 39), 'holds': [{'after_word': 19, 'seconds': 1.4}]}
        plan = timeline.plan_timeline(facts(30.0), self.words, self.silences, edit)
        kept = edl.to_output_time(11.0, plan.intervals) - edl.to_output_time(8.9, plan.intervals)
        self.assertAlmostEqual(kept, 1.4, delta=FRAME)

    def test_the_clip_never_runs_past_the_end_of_the_section(self) -> None:
        words, silences = speech(40)  # the last word ends at 16.9 s
        plan = timeline.plan_timeline(facts(17.1), words, silences, timeline.auto_edit(words, 0, 39))
        self.assertEqual(plan.end, 17.1)

    def test_a_clip_whose_first_word_opens_the_section_starts_on_its_first_frame(self) -> None:
        words, silences = speech(40, start=0.1)
        plan = timeline.plan_timeline(facts(30.0), words, silences, timeline.auto_edit(words, 0, 39))
        self.assertEqual(plan.start, 0.0)


class LatePictureTest(unittest.TestCase):
    """A section download can begin its picture seconds after its sound, at the nearest keyframe."""

    def setUp(self) -> None:
        self.words, self.silences = speech(100)  # spoken from 1.0 s to 40.9 s
        self.edit = timeline.auto_edit(self.words, 0, 99)

    def test_a_clip_that_would_open_before_the_picture_opens_on_the_first_word_after_it(self) -> None:
        plan = timeline.plan_timeline(facts(45.0, picture_from=4.6), self.words, self.silences, self.edit)
        # word 10, at 5.0 s, is the first to start 0.2 s or more after the first frame
        self.assertEqual(plan.start, round(5.0 - timeline.LEAD_SECONDS, 3))
        self.assertGreater(plan.start, 4.6)
        self.assertEqual(plan.events[0]['ar'], 'w10 w11 w12 w13 w14')
        self.assertAlmostEqual(plan.events[0]['start'], timeline.LEAD_SECONDS, delta=FRAME)

    def test_a_line_begun_before_the_moved_start_is_left_out(self) -> None:
        plan = timeline.plan_timeline(facts(45.0, picture_from=5.0), self.words, self.silences, self.edit)
        # word 11, at 5.4 s, opens the clip: the line of words 10 to 14 would show a word the clip does not hold
        self.assertEqual(plan.start, round(5.4 - timeline.LEAD_SECONDS, 3))
        self.assertEqual(plan.events[0]['ar'], 'w15 w16 w17 w18 w19')

    def test_a_picture_that_starts_before_the_clip_moves_nothing(self) -> None:
        plan = timeline.plan_timeline(facts(45.0, picture_from=0.5), self.words, self.silences, self.edit)
        self.assertEqual(plan.start, round(1.0 - timeline.LEAD_SECONDS, 3))
        self.assertEqual(plan.events[0]['ar'], 'w0 w1 w2 w3 w4')

    def test_a_late_picture_that_leaves_under_thirty_seconds_is_refused(self) -> None:
        words, silences = speech(40)  # spoken from 1.0 s to 16.9 s
        with self.assertRaises(Failed) as refused:
            timeline.plan_timeline(facts(20.0, picture_from=5.0), words, silences, timeline.auto_edit(words, 0, 39))
        self.assertEqual(refused.exception.code, 'no-picture')

    def test_a_picture_that_starts_after_the_last_word_is_refused(self) -> None:
        with self.assertRaises(Failed) as refused:
            timeline.plan_timeline(facts(45.0, picture_from=41.0), self.words, self.silences, self.edit)
        self.assertEqual(refused.exception.code, 'no-picture')


class StorySpanTest(unittest.TestCase):
    """A story's edit names the span it was chosen with and asks for no pause to be tightened (`kinds.clips`)."""

    def setUp(self) -> None:
        # forty words with two seconds of silence after the tenth: a clip would tighten it, a story keeps it
        self.words, self.silences = speech(40, start=2.0, pauses={10: 2.0})
        self.edit = timeline.auto_edit(self.words, 0, 39) | {'span': (1.85, 31.85), 'longest_pause': math.inf}

    def plan(self, *, picture_from: float = 0.0) -> timeline.Timeline:
        return timeline.plan_timeline(facts(60.0, picture_from=picture_from), self.words, self.silences, self.edit)

    def test_the_story_runs_its_span_to_the_frame(self) -> None:
        plan = self.plan()
        self.assertAlmostEqual(plan.start, 1.85, delta=FRAME)
        self.assertAlmostEqual(plan.end, 31.85, delta=FRAME)
        self.assertAlmostEqual(plan.output_length, 30.0, delta=FRAME)

    def test_no_pause_inside_it_is_tightened(self) -> None:
        plan = self.plan()
        self.assertEqual(len(plan.intervals), 1)
        self.assertEqual(plan.tightened_seconds, 0.0)

    def test_a_span_that_would_open_before_the_picture_is_refused_and_never_moved(self) -> None:
        with self.assertRaises(Failed) as refused:
            self.plan(picture_from=2.5)
        self.assertEqual(refused.exception.code, 'no-picture')


if __name__ == '__main__':
    unittest.main()
