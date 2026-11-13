"""Moving YouTube's caption words onto a section's own speech."""
import unittest

from uwu_media.clips import align


def speech(phrases: list[tuple[float, int]], word_seconds: float = 0.35) -> tuple[list[dict], list[dict]]:
    """Words of `word_seconds` each, phrase after phrase, and the silences between the phrases.
    `phrases` are (where the phrase starts, how many words it has)."""
    words, silences, previous_end = [], [], 0.0
    for start, count in phrases:
        if start > previous_end:
            silences.append({'start': previous_end, 'end': start})
        for i in range(count):
            t0 = start + i * word_seconds
            words.append({'t0': round(t0, 3), 't1': round(t0 + word_seconds, 3), 'w': 'كلمة'})
        previous_end = start + count * word_seconds
    silences.append({'start': previous_end, 'end': previous_end + 2.0})
    return words, silences


# Phrases of uneven length and uneven pauses, as speech has: no shift but the true one fits them all.
PHRASES = [(1.0, 6), (4.1, 9), (8.3, 4), (10.9, 11), (16.0, 5), (19.2, 8), (23.5, 3), (25.4, 12), (31.0, 7)]


class OffsetTest(unittest.TestCase):
    def test_finds_how_far_the_words_are_off(self):
        words, silences = speech(PHRASES)
        for off in (-2.4, -0.6, 0.8, 3.1):
            with self.subTest(off=off):
                late = align.shifted(words, off)
                self.assertAlmostEqual(align.offset(late, silences), -off, delta=align.STEP_SECONDS)

    def test_words_already_in_place_stay(self):
        words, silences = speech(PHRASES)
        self.assertEqual(align.offset(words, silences), 0.0)

    def test_no_silences_or_no_words_moves_nothing(self):
        words, silences = speech(PHRASES)
        self.assertEqual(align.offset(words, []), 0.0)
        self.assertEqual(align.offset([], silences), 0.0)

    def test_a_gain_too_small_to_trust_moves_nothing(self):
        words = [{'t0': 0.0, 't1': 0.3, 'w': 'a'}, {'t0': 5.0, 't1': 5.3, 'w': 'b'}]
        silences = [{'start': 0.25, 'end': 0.3}]
        self.assertEqual(align.offset(words, silences), 0.0)


class ShiftedTest(unittest.TestCase):
    def test_moves_both_ends_and_keeps_the_rest(self):
        moved = align.shifted([{'t0': 1.0, 't1': 1.4, 'w': 'x', 'p': 1.0}], -0.25)
        self.assertEqual(moved, [{'t0': 0.75, 't1': 1.15, 'w': 'x', 'p': 1.0}])


if __name__ == '__main__':
    unittest.main()
