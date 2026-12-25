"""The owner's file heard in chunks (ADR-173, plan section 5.6): where the chunks fall, their sound cut by ffmpeg, and
the words each one was heard to say stitched back into one list on the video's own clock."""
from __future__ import annotations

import json
import math
import shutil
import tempfile
import unittest
from pathlib import Path

from uwu_media.clips import hear, media
from uwu_media.runs import Failed

TOOLS = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))


def sound_of(path: Path) -> dict:
    """A file's one sound stream as ffprobe reads it: its channels, its rate and its length."""
    out = media.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', str(path)]).stdout
    data = json.loads(out)
    stream = data['streams'][0]
    return {'channels': stream['channels'], 'rate': int(stream['sample_rate']), 'seconds': float(data['format']['duration'])}


def said(*words: tuple[str, float, float]) -> dict:
    """A chunk's answer as the gateway gives it: words on the chunk's own clock."""
    return {'words': [{'w': w, 't0': t0, 't1': t1} for w, t0, t1 in words]}


class ChunksTest(unittest.TestCase):
    def test_a_short_video_is_one_chunk_of_its_own_length(self) -> None:
        self.assertEqual(hear.chunks_of(95.5), [hear.Chunk(n=1, start=0.0, end=95.5, keep_from=0.0, keep_to=math.inf)])

    def test_a_long_video_is_cut_every_ten_minutes_with_a_little_more_on_each_side(self) -> None:
        chunks = hear.chunks_of(1500.0)
        self.assertEqual([(c.start, c.end) for c in chunks], [(0.0, 602.0), (598.0, 1202.0), (1198.0, 1500.0)])
        self.assertEqual([(c.keep_from, c.keep_to) for c in chunks], [(0.0, 600.0), (600.0, 1200.0), (1200.0, math.inf)])
        self.assertTrue(all(c.end - c.start <= hear.CHUNK_SECONDS + 2 * hear.OVERLAP_SECONDS for c in chunks))
        self.assertEqual([c.name for c in chunks], ['hear-1.mp3', 'hear-2.mp3', 'hear-3.mp3'])

    def test_a_video_of_exactly_ten_minutes_is_one_chunk(self) -> None:
        self.assertEqual(len(hear.chunks_of(600.0)), 1)

    def test_a_file_with_no_length_is_not_heard(self) -> None:
        for duration in (0.0, -1.0, math.nan, math.inf):
            with self.subTest(duration=duration):
                with self.assertRaises(Failed) as refused:
                    hear.chunks_of(duration)
                self.assertEqual(refused.exception.code, 'no-clock')


class StitchTest(unittest.TestCase):
    chunks = hear.chunks_of(1500.0)

    def test_each_word_is_kept_once_on_the_videos_clock_from_the_chunk_it_began_in(self) -> None:
        heard = {
            1: said(('first', 1.0, 1.4), ('across', 599.5, 600.6), ('tail', 600.9, 601.5)),
            2: said(('across', 1.5, 2.6), ('tail', 2.9, 3.5), ('middle', 100.0, 100.5), ('edge', 601.0, 601.8)),
            3: said(('edge', 1.0, 1.8), ('last', 290.0, 290.4)),
        }
        words = hear.stitch(self.chunks, heard)
        self.assertEqual([w['w'] for w in words], ['first', 'across', 'tail', 'middle', 'edge', 'last'])
        self.assertEqual([(w['t0'], w['t1']) for w in words],
                         [(1.0, 1.4), (599.5, 600.6), (600.9, 601.5), (698.0, 698.5), (1199.0, 1199.8), (1488.0, 1488.4)])

    def test_a_word_said_across_a_cut_is_kept_once_though_the_two_hearings_time_it_apart(self) -> None:
        # both chunks hear the word, a few hundredths apart. Kept by where each says it begins, a border between the
        # two timings kept it twice or not at all
        chunks = hear.chunks_of(900.0)
        for first, second in ((599.98, 600.02), (600.01, 599.98), (599.8, 600.1), (599.79, 599.81), (599.81, 599.79)):
            with self.subTest(first=first, second=second):
                heard = {1: said(('before', 598.2, 598.6), ('word', first, first + 0.4)),
                         2: said(('word', second - 598.0, second - 598.0 + 0.4), ('after', 3.5, 3.9))}
                self.assertEqual([w['w'] for w in hear.stitch(chunks, heard)], ['before', 'word', 'after'])

    def test_words_that_touch_all_through_a_cut_are_each_kept_once(self) -> None:
        # no silence to put the border in: it goes between two words, and each is placed by its middle
        chunks = hear.chunks_of(900.0)
        said_at = [(f'w{i}', round(598.0 + 0.4 * i, 2), round(598.4 + 0.4 * i, 2)) for i in range(10)]
        heard = {1: said(*said_at), 2: said(*[(w, round(t0 - 598.0 + 0.03, 2), round(t1 - 598.0 + 0.03, 2)) for w, t0, t1 in said_at])}
        self.assertEqual([w['w'] for w in hear.stitch(chunks, heard)], [w for w, _, _ in said_at])

    def test_a_word_is_said_without_the_spaces_around_it_and_an_empty_one_is_dropped(self) -> None:
        words = hear.stitch(hear.chunks_of(60.0), {1: said((' مرحبا ', 1.0, 1.5), ('  ', 2.0, 2.1))})
        self.assertEqual(words, [{'t0': 1.0, 't1': 1.5, 'w': 'مرحبا'}])

    def test_a_chunk_not_heard_stops_the_run_rather_than_leave_a_hole_in_its_words(self) -> None:
        with self.assertRaises(Failed) as refused:
            hear.stitch(self.chunks, {1: said(), 3: said()})
        self.assertEqual(refused.exception.code, 'no-transcript')

    def test_an_answer_that_is_not_words_is_refused(self) -> None:
        for answer in (None, [], {'words': 'x'}, {'words': [{'w': 'a', 't0': 2.0, 't1': 1.0}]},
                       {'words': [{'w': 'a', 't0': -1.0, 't1': 1.0}]}, {'words': [{'w': 'a', 't0': 1.0, 't1': 700.0}]},
                       {'words': [{'w': 7, 't0': 1.0, 't1': 2.0}]}, {'words': [{'w': 'a' * 201, 't0': 1.0, 't1': 2.0}]},
                       {'words': [{'w': 'a', 't0': True, 't1': 2.0}]}):
            with self.subTest(answer=answer):
                with self.assertRaises(Failed) as refused:
                    hear.stitch(hear.chunks_of(60.0), {1: answer})
                self.assertEqual(refused.exception.code, 'no-transcript')

    def test_a_chunk_heard_to_say_too_many_words_is_refused(self) -> None:
        many = said(*[('w', 1.0, 1.1)] * (hear.MOST_WORDS_A_CHUNK + 1))
        with self.assertRaises(Failed):
            hear.stitch(hear.chunks_of(60.0), {1: many})


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class CutTest(unittest.TestCase):
    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.folder = Path(held.name)

    def test_each_chunk_is_its_own_stretch_of_the_sound_on_one_channel(self) -> None:
        source = self.folder / 'file'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-f', 'lavfi', '-i',
                   'sine=frequency=440:sample_rate=48000', '-ac', '2', '-t', '7', '-c:v', 'mpeg4', '-c:a', 'aac', '-f', 'mp4',
                   str(source)])
        chunks = [hear.Chunk(n=1, start=0.0, end=4.0, keep_from=0.0, keep_to=3.0),
                  hear.Chunk(n=2, start=2.0, end=7.0, keep_from=3.0, keep_to=math.inf)]
        made = hear.cut(source, self.folder / 'lent', chunks, log=self.folder / 'tools.log')
        self.assertEqual([p.name for p in made], ['hear-1.mp3', 'hear-2.mp3'])
        for path, chunk in zip(made, chunks):
            facts = sound_of(path)
            self.assertEqual(facts['channels'], 1)
            self.assertEqual(facts['rate'], hear.CHUNK_RATE)
            self.assertAlmostEqual(facts['seconds'], chunk.end - chunk.start, delta=0.15)
            self.assertLess(path.stat().st_size, hear.CHUNK_MOST_BYTES)


if __name__ == '__main__':
    unittest.main()
