"""Choosing a run's moments with no model: on the replay curve's peaks, from a pause to a pause, out of the
video's first and last seconds and apart from each other, in video order; by how densely it is spoken, and
spread over the video, when there is no curve; fewer or none when there is no room; fast on an hour of speech."""
from __future__ import annotations

import copy
import math
import random
import time
import unittest
from typing import Callable

from uwu_media.clips import hear
from uwu_media.clips.pick import Moment, pick, pick_highlights, pick_passage
from uwu_media.runs import Failed

PHRASE, PAUSE = 5.0, 1.0  # seconds of speech, then of silence: from zero, a phrase starts every six seconds


def speech(since: float, until: float, rate: Callable[[float], float] = lambda start: 2.0, *,
           phrase: float = PHRASE, pause: float = PAUSE) -> list[dict]:
    """Words from `since` to `until` in phrases of `phrase` seconds, each followed by a `pause`, with `rate(start)`
    words a second in the phrase starting at `start`. Inside a phrase a word ends where the next begins."""
    words, start = [], since
    while start + phrase <= until:
        count = max(1, round(phrase * rate(start)))
        for index in range(count):
            t0 = start + index * phrase / count
            words.append({'t0': round(t0, 3), 't1': round(t0 + phrase / count, 3), 'w': 'كلمة'})
        start += phrase + pause
    return words


def curve(duration: float, peaks: list[tuple[float, float, float]], base: float = 0.2) -> list[tuple[float, float, float]]:
    """YouTube's hundred points over the video: `base`, but a peak's value on each point inside (start, end, value)."""
    size = duration / 100
    points = []
    for n in range(100):
        start, end = n * size, (n + 1) * size
        points.append((start, end, next((value for a, b, value in peaks if a <= start and end <= b), base)))
    return points


class OnTheCurveTest(unittest.TestCase):
    PEAKS = [(120.0, 198.0, 1.0), (258.0, 330.0, 0.5), (402.0, 468.0, 0.8)]

    def test_the_clips_sit_on_the_curves_peaks_and_come_back_in_video_order(self) -> None:
        picks = pick(speech(0, 600), curve(600, self.PEAKS), 600)
        self.assertEqual(len(picks), 3)
        for moment, (start, end, value) in zip(picks, self.PEAKS):  # chosen 1.0, 0.8, 0.5; returned in video order
            self.assertGreaterEqual(moment.start, start)
            self.assertLessEqual(moment.end, end)
            self.assertAlmostEqual(moment.score, value, places=6)

    def test_a_clip_opens_after_a_pause_closes_before_one_and_lasts_sixty_to_ninety_seconds(self) -> None:
        words = speech(0, 600)
        for moment in pick(words, curve(600, self.PEAKS), 600):
            opening = next(index for index, word in enumerate(words) if word['t0'] == moment.start)
            closing = next(index for index, word in enumerate(words) if word['t1'] == moment.end)
            before = words[opening - 1]['t1'] if opening else 0.0
            after = words[closing + 1]['t0'] if closing + 1 < len(words) else math.inf
            self.assertGreaterEqual(moment.start - before, 0.45)
            self.assertGreaterEqual(after - moment.end, 0.45)
            self.assertTrue(60.0 <= moment.end - moment.start <= 90.0)

    def test_clips_keep_out_of_the_first_and_last_twenty_seconds_and_twenty_apart(self) -> None:
        # the curve is highest at both ends and on two peaks ten seconds apart
        peaks = [(0.0, 60.0, 1.0), (540.0, 600.0, 1.0), (204.0, 270.0, 0.9), (276.0, 342.0, 0.9)]
        picks = pick(speech(0, 600), curve(600, peaks, base=0.1), 600, count=5)
        self.assertGreaterEqual(len(picks), 3)
        self.assertGreaterEqual(picks[0].start, 20.0)
        self.assertLessEqual(picks[-1].end, 580.0)
        for earlier, later in zip(picks, picks[1:]):
            self.assertGreaterEqual(later.start - earlier.end, 20.0)

    def test_each_point_counts_by_how_much_of_the_clip_it_covers(self) -> None:
        # one phrase from 70 to 130 s with silence around it: the only stretch that may become a clip
        words = speech(70, 130, phrase=60.0)
        picks = pick(words, [(0.0, 100.0, 1.0), (100.0, 110.0, 0.5), (110.0, 200.0, 0.0)], 200)
        self.assertEqual(len(picks), 1)
        self.assertEqual((picks[0].start, picks[0].end), (70.0, 130.0))
        self.assertAlmostEqual(picks[0].score, (30 * 1.0 + 10 * 0.5 + 20 * 0.0) / 60)

    def test_a_peak_inside_a_long_phrase_is_never_cut_into(self) -> None:
        # the peak lies inside a 134-second phrase: no clip may open or close inside it, so the clip is elsewhere
        words = speech(30, 95, phrase=65.0) + speech(96, 230, phrase=134.0)
        picks = pick(words, [(0.0, 120.0, 0.0), (120.0, 180.0, 1.0), (180.0, 300.0, 0.0)], 300)
        self.assertEqual(picks, [Moment(start=30.0, end=95.0, score=0.0)])


class WithoutTheCurveTest(unittest.TestCase):
    # four stretches of quick speech: two in the video's first third, one in each of the other two
    QUICK = [(50.0, 130.0, 4.0), (180.0, 260.0, 4.0), (400.0, 480.0, 3.0), (700.0, 780.0, 3.0)]

    def rate(self, start: float) -> float:
        return next((rate for a, b, rate in self.QUICK if a <= start and start + PHRASE <= b), 1.0)

    def test_the_densest_speech_is_taken_one_third_of_the_video_at_a_time(self) -> None:
        picks = pick(speech(0, 900, self.rate), [], 900)
        # by density alone the second pick would be the first third's other stretch, 180 to 260
        expected = [self.QUICK[0], self.QUICK[2], self.QUICK[3]]
        self.assertEqual(len(picks), 3)
        for moment, (start, end, rate) in zip(picks, expected):
            self.assertGreaterEqual(moment.start, start)
            self.assertLessEqual(moment.end, end)
        self.assertAlmostEqual(picks[0].score, 11 * 20 / 65)  # eleven phrases of twenty words in 65 seconds

    def test_a_third_with_nothing_said_leaves_its_clip_to_the_others(self) -> None:
        picks = pick(speech(0, 300), [], 900)
        self.assertEqual(len(picks), 3)
        self.assertLessEqual(picks[-1].end, 300.0)
        for earlier, later in zip(picks, picks[1:]):
            self.assertGreaterEqual(later.start - earlier.end, 20.0)


class RoomTest(unittest.TestCase):
    def test_a_short_video_gives_fewer_clips(self) -> None:
        # 150 s leaves 110 between the edges: one clip of at least 60, never two 20 apart
        self.assertEqual(len(pick(speech(0, 150), curve(150, []), 150)), 1)

    def test_no_room_or_no_words_is_no_moments(self) -> None:
        for words, duration in ((speech(0, 90), 90.0), ([], 600.0)):
            with self.assertRaises(Failed) as caught:
                pick(words, curve(duration, []), duration)
            self.assertEqual(caught.exception.code, 'no-moments')

    def test_count_bounds_how_many(self) -> None:
        words, heatmap = speech(0, 1200), curve(1200, [])
        self.assertEqual(len(pick(words, heatmap, 1200, count=1)), 1)
        self.assertEqual(len(pick(words, heatmap, 1200, count=5)), 5)

    def test_the_length_range_is_kept(self) -> None:
        for moment in pick(speech(0, 1200), curve(1200, [(300.0, 900.0, 1.0)]), 1200, shortest=30.0, longest=45.0):
            self.assertTrue(30.0 <= moment.end - moment.start <= 45.0)


class ContractTest(unittest.TestCase):
    def test_the_same_words_give_the_same_moments_and_are_left_as_they_were(self) -> None:
        words, heatmap = speech(0, 900), curve(900, [(300.0, 420.0, 0.7)])
        before = copy.deepcopy(words)
        self.assertEqual(pick(words, heatmap, 900), pick(words, heatmap, 900))
        self.assertEqual(words, before)

    def test_a_count_or_a_length_range_that_makes_no_sense_is_refused(self) -> None:
        words = speech(0, 600)
        for wrong in ({'count': 0}, {'shortest': 0.0}, {'shortest': 90.0, 'longest': 60.0}):
            with self.assertRaises(ValueError):
                pick(words, [], 600, **wrong)

    def test_an_hour_of_speech_is_picked_in_well_under_a_second_or_two(self) -> None:
        # 1800 phrases of five words, a pause after each: about 9000 words, every phrase a place to open or close
        words = speech(0, 3600, lambda start: 5 / 1.5, phrase=1.5, pause=0.5)
        heatmap = [(n * 36.0, (n + 1) * 36.0, 0.5 + 0.5 * math.sin(n / 7)) for n in range(100)]
        self.assertGreaterEqual(len(words), 9000)
        for points in (heatmap, []):
            began = time.perf_counter()
            picks = pick(words, points, 3600)
            self.assertLess(time.perf_counter() - began, 2.0)
            self.assertEqual(len(picks), 3)


if __name__ == '__main__':
    unittest.main()


class FromHeardWordsTest(unittest.TestCase):
    """A video on its owner's file has no curve and no captions: its words are heard a chunk at a time and stitched
    (`clips/hear.py`, ADR-173). The words a recogniser gives are rougher than captions: a word may last no time, may
    begin a little before the last one ended, and carries its punctuation. The asked number of moments is still made."""

    DURATION = 2400.0

    def heard(self) -> list[dict]:
        """Forty minutes of speech as a recogniser hears it, cut into ten-minute chunks and stitched back."""
        chance, words, at = random.Random(7), [], 1.0
        while at < self.DURATION - 5:
            for _ in range(chance.randint(5, 16)):
                length = chance.choice([0.0, 0.18, 0.3, 0.42, 0.55])
                words.append({'t0': round(at, 3), 't1': round(at + length, 3), 'w': chance.choice(['كلمة', 'word,', 'تانية.'])})
                at += length + chance.choice([-0.04, 0.02, 0.08, 0.15])
            at += chance.uniform(0.5, 1.6)
        chunks = hear.chunks_of(self.DURATION)
        answers = {chunk.n: {'words': [{'w': w['w'], 't0': round(w['t0'] - chunk.start, 3), 't1': round(w['t1'] - chunk.start, 3)}
                                       for w in words if chunk.start <= w['t0'] and w['t1'] <= chunk.end]} for chunk in chunks}
        return hear.stitch(chunks, answers)

    def test_the_asked_number_of_clips_is_made_from_heard_words_with_no_curve(self) -> None:
        words = self.heard()
        for count in (1, 3, 5):
            picks = pick(words, [], self.DURATION, count=count)
            self.assertEqual(len(picks), count)
            for moment in picks:
                self.assertGreaterEqual(moment.end - moment.start, 60.0 - 1e-6)
                self.assertLessEqual(moment.end - moment.start, 90.0 + 1e-6)
            for earlier, later in zip(picks, picks[1:]):
                self.assertGreaterEqual(later.start - earlier.end, 20.0 - 1e-6)

    def test_the_asked_number_of_stories_is_made_from_heard_words_in_either_style(self) -> None:
        words = self.heard()
        self.assertEqual(len(pick_highlights(words, [], self.DURATION, count=8)), 8)
        self.assertEqual(len(pick_passage(words, [], self.DURATION, count=8)), 8)
