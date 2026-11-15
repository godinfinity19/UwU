"""Where a section's file begins in the video's own clock: read from the file, never guessed from its pauses."""
from __future__ import annotations

import unittest

from uwu_media.clips import clock
from uwu_media.runs import Failed

ASKED_START, ASKED_END = 328.9, 401.2  # clip 1 of customer zero's run 21: the moment from 334.9, six seconds of lead


class OriginTest(unittest.TestCase):
    def refused(self, **given: float) -> str:
        with self.assertRaises(Failed) as refused:
            clock.origin(**{'start': 321.994, 'length': 401.33, 'asked_start': ASKED_START, 'asked_end': ASKED_END, **given})
        return refused.exception.code

    def test_a_file_that_kept_the_clock_begins_where_its_first_timestamp_says(self) -> None:
        # the sound's seek point fell 6.9 s before the asked start; ffprobe gives a Matroska file whose
        # timestamps do not start at zero the time its last packet ends at as its "duration"
        self.assertEqual(clock.origin(start=321.994, length=401.33, asked_start=ASKED_START, asked_end=ASKED_END), 321.994)

    def test_a_length_that_is_a_length_is_read_too(self) -> None:
        # another build of ffprobe may answer the file's length itself: 321.994 + 79.3 is where it was asked to end
        self.assertEqual(clock.origin(start=321.994, length=79.3, asked_start=ASKED_START, asked_end=ASKED_END), 321.994)

    def test_a_file_whose_clock_restarted_is_refused(self) -> None:
        # what ffmpeg writes without -copyts: the file begins at zero, and nothing in it says where the asked start fell
        self.assertEqual(self.refused(start=-0.007, length=79.3), 'no-clock')

    def test_a_file_that_begins_after_its_asked_start_is_refused(self) -> None:
        self.assertEqual(self.refused(start=ASKED_START + clock.END_TOLERANCE_SECONDS + 0.1), 'no-clock')

    def test_a_file_that_begins_far_before_its_asked_start_is_refused(self) -> None:
        self.assertEqual(self.refused(start=ASKED_START - clock.LONGEST_LEAD_SECONDS - 0.1), 'no-clock')

    def test_a_file_that_ends_elsewhere_is_refused(self) -> None:
        self.assertEqual(self.refused(length=ASKED_END + clock.END_TOLERANCE_SECONDS + 0.1), 'no-clock')

    def test_a_section_cut_from_the_videos_first_seconds_begins_at_the_videos_start(self) -> None:
        # the first packet of YouTube's Opus sound sits 7 ms before zero; kept or restarted, this clock is the video's
        self.assertEqual(clock.origin(start=-0.007, length=72.1, asked_start=0.0, asked_end=72.0), -0.007)

    def test_what_is_not_a_finite_number_is_refused(self) -> None:
        for odd in (float('nan'), float('inf'), None, '321.9', True):
            with self.subTest(odd=odd):
                self.assertEqual(self.refused(start=odd), 'no-clock')


if __name__ == '__main__':
    unittest.main()
