"""Caption lines from timed words, and the subtitle file in the owner's look, Arabic alone on the first try."""
from __future__ import annotations

import re
import unittest

from uwu_media.clips import captions

POSITION = re.compile(r'\\pos\((\d+),(\d+)\)')
BLOCK_BOTTOM = 1190  # the caption block ends 38% of the 1920-high frame above its bottom


def word(text: str, t0: float, t1: float) -> dict:
    return {'w': text, 't0': t0, 't1': t1, 'p': 1.0}


def ranges(lines: list[dict]) -> list[tuple[int, int]]:
    return [(line['w0'], line['w1']) for line in lines]


def dialogues(ass: str, style: str) -> list[str]:
    """The file's dialogue lines drawn in one style."""
    return [line for line in ass.splitlines() if line.startswith('Dialogue:') and line.split(',')[3] == style]


def bottoms(rows: list[str]) -> set[int]:
    """The heights the rows are drawn on: each sits on its own lower edge."""
    return {int(POSITION.search(row).group(2)) for row in rows}


def texts(rows: list[str]) -> list[str]:
    return [row.rsplit('}', 1)[1] for row in rows]


class SegmentTest(unittest.TestCase):
    def test_a_pause_longer_than_the_break_gap_starts_a_new_line(self) -> None:
        words = [word('قال', 0.0, 0.3), word('لي', 0.35, 0.6), word('بعدين', 1.2, 1.5)]
        self.assertEqual(ranges(captions.segment(words)), [(0, 1), (2, 2)])

    def test_a_pause_within_the_break_gap_keeps_the_line(self) -> None:
        words = [word('قال', 0.0, 0.3), word('لي', 0.35, 0.6), word('بعدين', 1.0, 1.3)]
        self.assertEqual(ranges(captions.segment(words)), [(0, 2)])

    def test_a_line_holds_at_most_five_words(self) -> None:
        words = [word('و', 0.2 * i, 0.2 * i + 0.15) for i in range(captions.LINE_MAX_WORDS + 2)]
        self.assertEqual(ranges(captions.segment(words)), [(0, 4), (5, 6)])

    def test_a_line_holds_at_most_26_characters(self) -> None:
        words = [word('ب' * 6, 0.5 * i, 0.5 * i + 0.4) for i in range(6)]
        lines = captions.segment(words)
        self.assertEqual(ranges(lines), [(0, 2), (3, 5)])  # a fourth word would make 27 characters
        self.assertTrue(all(len(line['text']) <= captions.LINE_MAX_CHARS for line in lines))

    def test_a_word_that_closes_a_sentence_or_a_clause_closes_its_line(self) -> None:
        words = [word('تمام.', 0.0, 0.3), word('يلا', 0.35, 0.6), word('ليه؟', 0.65, 0.9), word('عشان', 0.95, 1.2),
                 word('كده،', 1.25, 1.5), word('بس', 1.55, 1.8)]
        self.assertEqual(ranges(captions.segment(words)), [(0, 0), (1, 2), (3, 4), (5, 5)])

    def test_each_line_carries_its_word_range_and_its_words(self) -> None:
        words = [word('أكتر', 0.0, 0.3), word('حاجة', 0.35, 0.6), word('ممكن', 1.5, 1.8)]
        self.assertEqual(captions.segment(words), [{'w0': 0, 'w1': 1, 'text': 'أكتر حاجة'}, {'w0': 2, 'w1': 2, 'text': 'ممكن'}])

    def test_no_words_make_no_lines(self) -> None:
        self.assertEqual(captions.segment([]), [])


class SnapToSpeechTest(unittest.TestCase):
    PAUSE = [{'start': 1.0, 'end': 2.0}]

    def test_a_word_starting_inside_a_pause_starts_where_the_pause_ends(self) -> None:
        self.assertEqual(captions.snap_to_speech([word('بعدين', 1.8, 2.5)], self.PAUSE)[0]['t0'], 2.0)

    def test_a_word_running_on_into_a_pause_ends_where_the_pause_starts(self) -> None:
        self.assertEqual(captions.snap_to_speech([word('قبل', 0.5, 1.3)], self.PAUSE)[0]['t1'], 1.0)

    def test_a_word_wholly_inside_a_pause_is_left_alone(self) -> None:
        self.assertEqual(captions.snap_to_speech([word('همس', 1.2, 1.5)], self.PAUSE), [word('همس', 1.2, 1.5)])

    def test_a_snapped_word_lasts_at_least_fifty_milliseconds(self) -> None:
        snapped = captions.snap_to_speech([word('آه', 1.98, 2.01)], self.PAUSE)[0]
        self.assertEqual(snapped['t0'], 2.0)
        self.assertAlmostEqual(snapped['t1'], 2.05)

    def test_the_words_given_are_left_as_they_were_and_keep_their_other_fields(self) -> None:
        words = [word('بعدين', 1.8, 2.5)]
        snapped = captions.snap_to_speech(words, self.PAUSE)
        self.assertEqual(words, [word('بعدين', 1.8, 2.5)])
        self.assertEqual((snapped[0]['w'], snapped[0]['p']), ('بعدين', 1.0))


class LineTimesTest(unittest.TestCase):
    def test_a_line_stays_a_little_after_its_words_but_never_over_the_next_line(self) -> None:
        words = [word('أنا', 1.0, 1.3), word('هنا', 1.3, 1.6), word('دلوقتي', 2.0, 2.4)]
        times = captions.line_times([{'w0': 0, 'w1': 1}, {'w0': 2, 'w1': 2}], words)
        self.assertEqual(times[0], (1.0, 2.0))  # it would stay until 2.5, but the next line starts at 2.0
        self.assertEqual(times[1][0], 2.0)
        self.assertAlmostEqual(times[1][1], 2.4 + captions.LINE_HOLD_SECONDS)


class EndsSentenceTest(unittest.TestCase):
    def test_the_english_line_decides_when_there_is_one(self) -> None:
        self.assertTrue(captions.ends_sentence({'ar': 'ومش كده', 'en': 'and that is it.'}))
        self.assertFalse(captions.ends_sentence({'ar': 'خلاص.', 'en': 'and then'}))

    def test_an_arabic_only_line_is_read_on_its_own(self) -> None:
        self.assertTrue(captions.ends_sentence({'ar': 'إنت فاهم؟', 'en': ''}))
        self.assertTrue(captions.ends_sentence({'ar': 'خلاص. ', 'en': ''}))
        self.assertFalse(captions.ends_sentence({'ar': 'وبعدين،', 'en': ''}))  # a comma pauses, it does not close


class BuildAssTest(unittest.TestCase):
    def test_the_file_draws_on_the_vertical_frame_with_one_style_a_language(self) -> None:
        ass = captions.build_ass([])
        self.assertIn('PlayResX: 1080', ass)
        self.assertIn('PlayResY: 1920', ass)
        styles = [line.split(',')[:3] for line in ass.splitlines() if line.startswith('Style:')]
        self.assertEqual(styles, [['Style: AR', 'Cairo', '67'], ['Style: EN', 'Montserrat', '48'], ['Style: TAG', 'Cairo', '34']])

    def test_an_arabic_row_takes_its_direction_from_its_text_so_a_closing_mark_ends_the_line(self) -> None:
        # a style's last field: with 1 the renderer lays every line out left to right, which drew an Arabic line's
        # closing comma or full stop at its start (customer zero's first clips); with -1 it reads the text
        ass = captions.build_ass([])
        last = {line.split(',')[0]: line.rsplit(',', 1)[1] for line in ass.splitlines() if line.startswith('Style:')}
        self.assertEqual(last, {'Style: AR': '-1', 'Style: EN': '1', 'Style: TAG': '-1'})

    def test_the_look_is_the_first_clips_a_fifth_larger(self) -> None:
        self.assertEqual(captions.LOOK, captions.Look(67, 48, 1.9, 3.0, 7, 53, 34))
        self.assertEqual(captions.grown(1.0), captions.FIRST_LOOK)

    def test_an_arabic_only_line_draws_no_english_row_and_sits_on_the_blocks_bottom(self) -> None:
        ass = captions.build_ass([{'start': 1.5, 'end': 3.25, 'ar': 'أهلًا بيك', 'en': ''}])
        self.assertEqual(dialogues(ass, 'EN'), [])
        arabic = dialogues(ass, 'AR')
        self.assertEqual(len(arabic), 2)  # the halo under it, and the line itself
        self.assertEqual(bottoms(arabic), {BLOCK_BOTTOM})
        self.assertEqual([row.split(',')[1:3] for row in arabic], [['0:00:01.50', '0:00:03.25']] * 2)
        self.assertEqual(texts(arabic), ['أهلًا بيك'] * 2)

    def test_with_english_the_arabic_sits_above_it_as_in_the_first_clips(self) -> None:
        ass = captions.build_ass([{'start': 0.0, 'end': 2.0, 'ar': 'أهلًا بيك', 'en': 'Welcome.'}])
        english = dialogues(ass, 'EN')
        self.assertEqual(len(english), 2 + captions.GRADIENT_SLICES)  # halo, stroke, and the fill in slices
        self.assertEqual(bottoms(english), {BLOCK_BOTTOM})
        self.assertEqual(bottoms(dialogues(ass, 'AR')), {BLOCK_BOTTOM - captions.LOOK.english_size - captions.LOOK.line_gap})

    def test_a_line_too_wide_for_one_row_breaks_into_two_rows_ending_on_the_blocks_bottom(self) -> None:
        line = ' '.join(['كلمة'] * 12)  # 59 characters: about 1190 px at 67 px, past the safe 960
        arabic = dialogues(captions.build_ass([{'start': 0.0, 'end': 2.0, 'ar': line, 'en': ''}]), 'AR')
        self.assertEqual(texts(arabic), [' '.join(['كلمة'] * 6)] * 4)  # two rows, each with its halo
        pitch = round(captions.LOOK.arabic_size * captions.ARABIC_ROW_PITCH)
        self.assertEqual(bottoms(arabic), {BLOCK_BOTTOM - pitch, BLOCK_BOTTOM})

    def test_text_cannot_open_an_override_block(self) -> None:
        arabic = dialogues(captions.build_ass([{'start': 0.0, 'end': 1.0, 'ar': 'نص {\\pos(0,0)\\fs200} تاني', 'en': ''}]), 'AR')
        for row in arabic:
            self.assertEqual(row.count('{'), 1, 'only the block the file writes itself')
        # a backslash starts a command even outside a block (`\N` breaks the row), so it is drawn as a space
        self.assertEqual(texts(arabic), ['نص ( pos(0,0) fs200) تاني'] * 2)

    def test_a_line_break_in_the_text_stays_inside_its_dialogue(self) -> None:
        ass = captions.build_ass([{'start': 0.0, 'end': 1.0, 'ar': 'سطر\nتاني', 'en': ''}])
        self.assertEqual(texts(dialogues(ass, 'AR')), ['سطر تاني'] * 2)
        written = captions.build_ass([{'start': 0.0, 'end': 1.0, 'ar': 'سطر\\Nتاني', 'en': ''}])
        self.assertEqual(texts(dialogues(written, 'AR')), ['سطر Nتاني'] * 2, 'and so does one written as the file writes it')

    def test_times_are_written_in_hundredths(self) -> None:
        ass = captions.build_ass([{'start': 3725.456, 'end': 3726.0, 'ar': 'آخر', 'en': ''}])
        self.assertEqual(dialogues(ass, 'AR')[0].split(',')[1:3], ['1:02:05.46', '1:02:06.00'])

    def test_a_tag_is_drawn_for_the_whole_clip_only_when_one_is_given(self) -> None:
        tagged = dialogues(captions.build_ass([], tag='برج العقرب', length=61.5), 'TAG')
        self.assertEqual(len(tagged), 2)  # its pill, and its words
        self.assertEqual([row.split(',')[1:3] for row in tagged], [['0:00:00.00', '0:01:01.50']] * 2)
        self.assertTrue(tagged[1].endswith('}برج العقرب'))
        self.assertEqual(dialogues(captions.build_ass([], tag='', length=61.5), 'TAG'), [])



class WhatAClipSaysTest(unittest.TestCase):
    """The lines a clip's model reads, and the same lines with their spelling put right."""

    EVENTS = [{'start': 0.0, 'end': 1.4, 'ar': 'يا جماعه', 'en': ''}, {'start': 1.4, 'end': 3.0, 'ar': '', 'en': 'three plain words'}]

    def test_a_clips_lines_are_numbered_from_one_each_with_its_own_times(self) -> None:
        self.assertEqual(captions.spoken(2, 68.44, self.EVENTS), {
            'n': 2, 'seconds': 68.4,
            'lines': [{'i': 1, 'from': 0.0, 'to': 1.4, 'text': 'يا جماعه'}, {'i': 2, 'from': 1.4, 'to': 3.0, 'text': 'three plain words'}],
        })

    def test_a_line_put_right_changes_its_words_and_never_its_times(self) -> None:
        events = captions.put_right(self.EVENTS, {1: 'يا جماعة'})
        self.assertEqual(events, [{'start': 0.0, 'end': 1.4, 'ar': 'يا جماعة', 'en': ''}, self.EVENTS[1]])
        self.assertEqual(self.EVENTS[0]['ar'], 'يا جماعه', 'the lines as they were heard are left alone')

    def test_a_line_shown_in_english_is_put_right_in_english(self) -> None:
        self.assertEqual(captions.put_right(self.EVENTS, {2: 'three plane words'})[1],
                         {'start': 1.4, 'end': 3.0, 'ar': '', 'en': 'three plane words'})


if __name__ == '__main__':
    unittest.main()
