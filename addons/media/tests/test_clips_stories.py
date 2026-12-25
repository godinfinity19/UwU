"""Choosing a run's stories in two styles, with no model. Highlights: moments of their own, thirty seconds exactly,
each opening after a pause and ending inside one. A passage: the best stretch cut into parts that follow one
another, each ending at its last pause past its twentieth second and never past its thirtieth. Neither cuts a
word; both give fewer when the video has room for fewer; both are fast on an hour of speech."""
from __future__ import annotations

import time
import unittest

from uwu_media.clips.pick import STORY_SECONDS, Moment, pick_highlights, pick_passage
from uwu_media.clips.timeline import LEAD_SECONDS
from uwu_media.runs import Failed

from tests.test_clips_pick import curve, speech


def cuts_a_word(words: list[dict], moment: Moment) -> bool:
    """Whether a word is still being said at the moment's start or at its end."""
    return any(word['t0'] < edge < word['t1'] for word in words for edge in (moment.start, moment.end))


def first_word(words: list[dict], moment: Moment) -> int:
    return next(index for index, word in enumerate(words) if word['t0'] >= moment.start)


def opens_after_a_pause(words: list[dict], moment: Moment) -> bool:
    """Whether the moment opens inside a pause of at least 0.45 s, LEAD_SECONDS before its first word."""
    index = first_word(words, moment)
    before = words[index - 1]['t1'] if index else 0.0
    return words[index]['t0'] - before >= 0.45 and before <= moment.start and \
        abs(words[index]['t0'] - moment.start - LEAD_SECONDS) < 1e-6


def last_word_end(words: list[dict], moment: Moment) -> float:
    return max(word['t1'] for word in words if word['t1'] <= moment.end)


def said_inside(words: list[dict], moments: list[Moment]) -> list[dict]:
    return [word for word in words if moments[0].start <= word['t0'] and word['t1'] <= moments[-1].end]


class HighlightsTest(unittest.TestCase):
    # each peak holds one story: a longer one would give its best stories first, twenty seconds apart
    PEAKS = [(120.0, 160.0, 1.0), (258.0, 298.0, 0.5), (402.0, 442.0, 0.8)]

    def test_each_story_lasts_exactly_thirty_seconds_opens_after_a_pause_and_cuts_no_word(self) -> None:
        words = speech(0, 600)
        stories = pick_highlights(words, curve(600, self.PEAKS), 600, count=3)
        self.assertEqual(len(stories), 3)
        for story in stories:
            self.assertAlmostEqual(story.end - story.start, STORY_SECONDS, places=6)
            self.assertTrue(opens_after_a_pause(words, story))
            self.assertFalse(cuts_a_word(words, story))

    def test_the_stories_sit_on_the_curves_peaks_and_come_back_in_video_order(self) -> None:
        words = speech(0, 600)
        stories = pick_highlights(words, curve(600, self.PEAKS), 600, count=3)
        for story, (start, end, value) in zip(stories, self.PEAKS):  # chosen 1.0, 0.8, 0.5; returned in video order
            self.assertGreaterEqual(words[first_word(words, story)]['t0'], start)
            self.assertLessEqual(story.end, end)
            self.assertAlmostEqual(story.score, value, places=6)

    def test_a_thirtieth_second_that_falls_inside_a_word_is_never_a_story(self) -> None:
        # phrases of seven seconds and a pause of one: thirty seconds after every opening, a word is being said
        with self.assertRaises(Failed):
            pick_highlights(speech(0, 600, phrase=7.0), [], 600, count=3)

    def test_stories_keep_out_of_the_videos_edges_and_twenty_seconds_apart(self) -> None:
        words = speech(0, 600)
        stories = pick_highlights(words, [], 600, count=9)
        self.assertGreaterEqual(stories[0].start, 20.0)
        self.assertLessEqual(last_word_end(words, stories[-1]), 580.0)
        for earlier, later in zip(stories, stories[1:]):
            self.assertGreaterEqual(later.start - earlier.end, 20.0)

    def test_without_the_curve_the_stories_are_spread_over_the_video(self) -> None:
        stories = pick_highlights(speech(0, 620), [], 620, count=3)
        third = (620 - 40) / 3
        self.assertEqual({int((story.start - 20.0) / third) for story in stories}, {0, 1, 2})

    def test_a_story_full_of_talk_beats_a_word_alone_in_a_long_silence(self) -> None:
        # a story lasts thirty seconds whatever it holds. Scored over the time from its first word to its last, one
        # short word with nothing after it beat thirty seconds of talk, and a word of no length stopped the run
        for said in (0.35, 0.0):
            with self.subTest(said=said):
                words = speech(25, 600) + [{'t0': 620.0, 't1': 620.0 + said, 'w': 'كلمة'}] + speech(660, 1170)
                stories = pick_highlights(words, [], 1200, count=8)
                self.assertEqual(len(stories), 8)
                for story in stories:
                    self.assertGreater(sum(story.start <= word['t0'] < story.end for word in words), 30, story)

    def test_a_short_video_gives_fewer_stories(self) -> None:
        self.assertEqual(len(pick_highlights(speech(0, 150), [], 150, count=9)), 2)

    def test_a_count_below_one_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            pick_highlights(speech(0, 600), [], 600, count=0)


class PassageTest(unittest.TestCase):
    PEAK = [(300.0, 480.0, 1.0)]

    def test_the_parts_follow_one_another_and_leave_nothing_said_between_them(self) -> None:
        words = speech(0, 600)
        parts = pick_passage(words, curve(600, self.PEAK), 600, count=4)
        self.assertEqual(len(parts), 4)
        for earlier, later in zip(parts, parts[1:]):
            self.assertGreaterEqual(later.start, earlier.end - 1e-6)
            self.assertFalse(any(earlier.end <= word['t0'] < later.start for word in words))

    def test_the_passage_is_the_stretch_viewers_replayed_most(self) -> None:
        words = speech(0, 600)
        said = said_inside(words, pick_passage(words, curve(600, self.PEAK), 600, count=4))
        self.assertGreaterEqual(said[0]['t0'], 300.0)
        self.assertLessEqual(said[-1]['t1'], 480.0)

    def test_a_part_ends_at_its_last_pause_past_twenty_seconds_and_never_runs_past_thirty(self) -> None:
        # phrases of seven seconds and a pause of one: a part opening on a phrase ends after its third, at 24 s
        words = speech(0, 600, phrase=7.0)
        parts = pick_passage(words, [], 600, count=4)
        self.assertEqual(len(parts), 4)
        for part in parts:
            self.assertAlmostEqual(part.end - part.start, 24.0, places=6)
            self.assertFalse(cuts_a_word(words, part))

    def test_with_no_pause_past_twenty_seconds_a_part_ends_where_two_words_meet(self) -> None:
        # one phrase of two hundred seconds: no pause inside it, so each part ends between two words
        words = speech(20, 260, phrase=200.0)
        parts = pick_passage(words, [], 260, count=4)
        self.assertEqual(len(parts), 4)
        for part in parts:
            self.assertLessEqual(part.end - part.start, STORY_SECONDS + 1e-6)
            self.assertGreaterEqual(part.end - part.start, 20.0 - 1e-6)
            self.assertFalse(cuts_a_word(words, part))
            self.assertTrue(any(abs(word['t1'] - part.end) < 1e-6 for word in words))

    def test_the_most_parts_win_over_a_better_but_shorter_stretch(self) -> None:
        # the curve is highest in the video's last ninety seconds, where only two parts fit before its edge
        parts = pick_passage(speech(0, 600), curve(600, [(510.0, 600.0, 1.0)]), 600, count=4)
        self.assertEqual(len(parts), 4)

    def test_a_short_video_gives_fewer_parts(self) -> None:
        self.assertEqual(len(pick_passage(speech(0, 120), [], 120, count=9)), 2)

    def test_no_room_for_a_part_is_no_moments_and_a_count_below_one_is_refused(self) -> None:
        with self.assertRaises(Failed):
            pick_passage(speech(0, 40), [], 40, count=3)
        with self.assertRaises(ValueError):
            pick_passage(speech(0, 600), [], 600, count=0)


class SpeedTest(unittest.TestCase):
    def test_an_hour_of_speech_is_picked_in_well_under_two_seconds_in_either_style(self) -> None:
        words = speech(0, 3600, lambda start: 2.0 + (start % 600) / 300)
        heatmap = curve(3600, [(1200.0, 1500.0, 1.0)])
        for picker in (pick_highlights, pick_passage):
            began = time.perf_counter()
            picker(words, heatmap, 3600, count=9)
            self.assertLess(time.perf_counter() - began, 2.0)


if __name__ == '__main__':
    unittest.main()
