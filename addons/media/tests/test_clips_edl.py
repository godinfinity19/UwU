"""The edit decision list: the stretches a clip keeps, joins in true silence, the two clocks, and the shots."""
from __future__ import annotations

import unittest

from uwu_media.clips import edl
from uwu_media.clips.edl import Interval

LONGEST, BREATH = 0.8, 0.4  # what the timeline asks for
KEPT = [Interval(0.0, 3.2), Interval(4.8, 10.0)]  # ten seconds with 1.6 s taken out of a pause


def pause(start: float, end: float) -> dict:
    return {'start': start, 'end': end}


def bounds(intervals: list[Interval]) -> list[tuple[float, float]]:
    return [(round(interval.start, 6), round(interval.end, 6)) for interval in intervals]


def keep(silences: list[dict], **settings: object) -> list[Interval]:
    """Ten seconds of a clip kept around these silences, as the timeline asks unless told otherwise."""
    return edl.keep_intervals(0.0, 10.0, silences, **{'longest_pause': LONGEST, 'breath': BREATH, **settings})


class MergeSilencesTest(unittest.TestCase):
    def test_silences_split_by_a_click_are_one_pause_that_remembers_its_silent_parts(self) -> None:
        merged = edl.merge_silences([pause(5.0, 6.0), pause(1.0, 2.0), pause(2.1, 3.0)])
        self.assertEqual(merged, [{'start': 1.0, 'end': 3.0, 'parts': [(1.0, 2.0), (2.1, 3.0)]},
                                  {'start': 5.0, 'end': 6.0, 'parts': [(5.0, 6.0)]}])

    def test_silences_further_apart_than_the_bridge_stay_apart(self) -> None:
        self.assertEqual(len(edl.merge_silences([pause(1.0, 2.0), pause(2.3, 3.0)])), 2)


class KeepIntervalsTest(unittest.TestCase):
    def test_a_long_pause_keeps_a_breath_half_on_each_side_of_its_join(self) -> None:
        kept = keep([pause(3.0, 5.0)])
        self.assertEqual(bounds(kept), [(0.0, 3.2), (4.8, 10.0)])
        self.assertAlmostEqual(edl.to_output_time(5.0, kept) - edl.to_output_time(3.0, kept), BREATH)

    def test_a_pause_no_longer_than_the_longest_is_left_whole(self) -> None:
        self.assertEqual(bounds(keep([pause(3.0, 3.8)])), [(0.0, 10.0)])

    def test_a_join_moves_off_a_noise_into_the_silence_before_it(self) -> None:
        # a card put down from 3.18 s to 3.25 s, where the first side of the join would fall
        self.assertEqual(bounds(keep([pause(3.0, 3.18), pause(3.25, 5.0)])), [(0.0, 3.13), (4.8, 10.0)])

    def test_a_join_moves_off_a_noise_into_the_silence_after_it(self) -> None:
        self.assertEqual(bounds(keep([pause(3.0, 4.75), pause(4.82, 5.0)])), [(0.0, 3.2), (4.87, 10.0)])

    def test_both_sides_of_a_join_lie_inside_true_silence(self) -> None:
        silent = [(3.0, 3.18), (3.25, 4.75), (4.82, 5.0)]
        kept = keep([pause(a, b) for a, b in silent])
        for side in (kept[0].end, kept[1].start):
            inside = any(a + edl.QUIET_MARGIN - 1e-9 <= side <= b - edl.QUIET_MARGIN + 1e-9 for a, b in silent)
            self.assertTrue(inside, f'{side} is not inside a silent part')

    def test_a_held_pause_keeps_its_own_seconds(self) -> None:
        self.assertEqual(bounds(keep([pause(3.0, 5.0)], holds=[(4.0, 1.4)])), [(0.0, 3.7), (4.3, 10.0)])

    def test_a_cut_too_short_to_be_worth_a_join_is_not_made(self) -> None:
        # 0.85 s of pause that keeps 0.8 would lose 0.05 s
        self.assertEqual(bounds(keep([pause(3.0, 3.85)], breath=0.8)), [(0.0, 10.0)])

    def test_a_pause_reaching_past_the_clip_counts_only_inside_it(self) -> None:
        kept = edl.keep_intervals(2.0, 10.0, [pause(0.0, 2.5)], longest_pause=LONGEST, breath=BREATH)
        self.assertEqual(bounds(kept), [(2.0, 10.0)])


class ClocksTest(unittest.TestCase):
    def test_a_source_moment_lands_after_the_kept_stretches_before_it(self) -> None:
        self.assertAlmostEqual(edl.to_output_time(2.0, KEPT), 2.0)
        self.assertAlmostEqual(edl.to_output_time(6.0, KEPT), 4.4)

    def test_a_moment_inside_a_removed_stretch_lands_on_its_join(self) -> None:
        self.assertAlmostEqual(edl.to_output_time(4.0, KEPT), 3.2)

    def test_the_two_clocks_undo_each_other(self) -> None:
        for output in (0.0, 1.0, 3.2, 3.5, 8.39):
            self.assertAlmostEqual(edl.to_output_time(edl.to_source_time(output, KEPT), KEPT), output)
        for source in (0.0, 1.5, 3.2, 7.25, 10.0):  # a join's far side (4.8) shares its output time with its near side
            self.assertAlmostEqual(edl.to_source_time(edl.to_output_time(source, KEPT), KEPT), source)

    def test_an_output_time_past_the_end_shows_the_last_kept_moment(self) -> None:
        self.assertEqual(edl.to_source_time(99.0, KEPT), 10.0)

    def test_the_length_is_what_is_kept_and_the_joins_are_where_stretches_meet(self) -> None:
        self.assertAlmostEqual(edl.total_length(KEPT), 8.4)
        self.assertEqual(edl.cut_times(KEPT), [3.2])


class SnapToFramesTest(unittest.TestCase):
    def test_every_boundary_moves_to_the_nearest_frame(self) -> None:
        snapped = edl.snap_to_frames([Interval(0.013, 3.217), Interval(4.79, 10.0)], 25.0)
        self.assertEqual(bounds(snapped), [(0.0, 3.2), (4.8, 10.0)])

    def test_a_stretch_shorter_than_two_frames_is_dropped(self) -> None:
        self.assertEqual(edl.snap_to_frames([Interval(5.0, 5.05), Interval(6.0, 7.0)], 25.0), [Interval(6.0, 7.0)])


class ShotsTest(unittest.TestCase):
    def test_the_framing_changes_at_every_join_and_on_a_settled_sentence_start(self) -> None:
        kept = [Interval(0.0, 10.0), Interval(12.0, 22.0)]  # one join, 10 s into the clip
        phrases = [(0.0, True), (3.0, False), (6.0, True), (12.0, True), (15.5, False), (18.0, True)]
        changes = edl.shot_changes(kept, phrases, shortest=2.5, settled=5.0, longest=9.0)
        # 6.0 starts a sentence once the first shot has settled; the stretch after the join would run 10 s, past
        # the longest, with no settled sentence start in it, so it changes on its phrase start at 15.5
        self.assertEqual(changes, [6.0, 10.0, 15.5])
        self.assertEqual(edl.shots(changes, 20.0),
                         [(0.0, 6.0, 'wide'), (6.0, 10.0, 'tight'), (10.0, 15.5, 'wide'), (15.5, 20.0, 'tight')])


class SelectExpressionTest(unittest.TestCase):
    def test_each_stretch_is_kept_half_open_with_a_millisecond_of_slack(self) -> None:
        self.assertEqual(edl.select_expression(KEPT), 'gte(t,-0.0010)*lt(t,3.1990)+gte(t,4.7990)*lt(t,9.9990)')


if __name__ == '__main__':
    unittest.main()
