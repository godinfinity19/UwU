"""Is the file a run was handed the video its owner put up on YouTube (ADR-173, plan section 5.3)? The core on
numbers alone, then on files ffmpeg makes from its own sources in a few frames."""
from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path
from typing import Callable
from unittest import mock

from uwu_media.clips import media, verify
from uwu_media.runs import Failed

TOOLS = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
OWNER = {'fileSizeBytes': 1_234_567, 'durationMs': 1_812_345}

# Measured on 2026-12-23: a production video whose kept owner record has this size and no length, and YouTube Studio's
# download of it, which is another size.
ORIGINAL_BYTES = 557_527_145
COPY_BYTES = 387_627_658
COPY_SECONDS = 2776.131
COPY_MS = 2_776_131
LISTED = (  # the length the record holds, how far the copy is from it, what is said of the copy
    (2_777_000, 869, 'duration'),  # production's own number for the video: 2777 s
    (2_776_000, 131, 'duration'),  # the second below: a test value, not measured
    (2_778_000, 1869, 'file-does-not-match'),  # the second above: a test value, not measured
)


def outcome(asked: Callable[[], str]) -> str:
    """What the matcher said: how the file matches, or the code it refused with."""
    try:
        return asked()
    except Failed as refused:
        return refused.code


class OwnedTest(unittest.TestCase):
    def test_what_youtube_said_is_read_from_the_run_as_it_was_asked(self) -> None:
        owned = verify.owned_of({'link': 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'source': 'owner-file', 'owner': OWNER})
        self.assertEqual(owned, verify.Owned(size_bytes=1_234_567, duration_ms=1_812_345))

    def test_a_size_youtube_did_not_give_leaves_the_duration_to_match(self) -> None:
        self.assertEqual(verify.owned_of({'owner': {'fileSizeBytes': None, 'durationMs': 60_000}}).size_bytes, None)

    def test_a_length_youtube_did_not_give_leaves_the_size_to_match(self) -> None:
        self.assertEqual(verify.owned_of({'owner': {'fileSizeBytes': 10, 'durationMs': None}}), verify.Owned(size_bytes=10, duration_ms=None))

    def test_a_run_asked_without_a_true_record_is_refused_before_any_file_is_read(self) -> None:
        for owner in (None, 'x', {}, {'durationMs': 60_000}, {'fileSizeBytes': 10}, {'fileSizeBytes': None, 'durationMs': None},
                      {'fileSizeBytes': -1, 'durationMs': 60_000},
                      {'fileSizeBytes': 10, 'durationMs': 0}, {'fileSizeBytes': 10, 'durationMs': 1.5},
                      {'fileSizeBytes': True, 'durationMs': 60_000}, {'fileSizeBytes': 10, 'durationMs': 2 ** 53}):
            with self.subTest(owner=owner):
                with self.assertRaises(Failed) as refused:
                    verify.owned_of({'owner': owner})
                self.assertEqual(refused.exception.code, 'bad-owner-record')


class MatchTest(unittest.TestCase):
    owned = verify.Owned(size_bytes=1_234_567, duration_ms=1_812_345)

    def test_the_very_size_is_the_original(self) -> None:
        self.assertEqual(verify.match(self.owned, 1_234_567, None), 'original')

    def test_another_size_of_the_same_length_is_a_copy_of_it(self) -> None:
        self.assertEqual(verify.match(self.owned, 999, 1_812_345 + 1000), 'duration')
        self.assertEqual(verify.match(self.owned, 999, 1_812_345 - 1000), 'duration')

    def test_with_no_size_from_youtube_the_length_decides(self) -> None:
        self.assertEqual(verify.match(verify.Owned(size_bytes=None, duration_ms=60_000), 1_234_567, 60_400), 'duration')

    def test_with_no_length_from_youtube_only_the_very_size_passes(self) -> None:
        owned = verify.Owned(size_bytes=10, duration_ms=None)
        self.assertEqual(verify.match(owned, 10, None), 'original')
        with self.assertRaises(Failed) as refused:
            verify.match(owned, 11, 60_000)
        self.assertEqual(refused.exception.code, 'file-does-not-match')

    def test_a_file_of_another_length_is_not_the_video(self) -> None:
        for probed in (1_812_345 + 1001, 1_812_345 - 1001, None):
            with self.subTest(probed=probed):
                with self.assertRaises(Failed) as refused:
                    verify.match(self.owned, 999, probed)
                self.assertEqual(refused.exception.code, 'file-does-not-match')


class StudioCopyTest(unittest.TestCase):
    """The measured copy, by `match` and by `check` on a stand-in file: no ffmpeg runs, so none is skipped."""

    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.log = Path(held.name) / 'tools.log'

    def owned(self, duration_ms: int | None) -> verify.Owned:
        return verify.owned_of({'owner': {'fileSizeBytes': ORIGINAL_BYTES, 'durationMs': duration_ms}})

    def checked(self, owned: verify.Owned, *, size: int = COPY_BYTES, seconds: float = COPY_SECONDS) -> tuple[str, mock.Mock]:
        """What `check` says of a file of `size` that ffprobe would read as `seconds`, and the stand-in for ffprobe."""
        file = mock.Mock(spec=Path)
        file.stat.return_value.st_size = size
        with mock.patch.object(verify.media, 'span', return_value=(0.0, seconds)) as read:
            return outcome(lambda: verify.check(file, owned, log=self.log)), read

    def test_with_the_size_alone_the_copy_is_refused(self) -> None:
        owned = self.owned(None)
        self.assertEqual(outcome(lambda: verify.match(owned, COPY_BYTES, COPY_MS)), 'file-does-not-match')
        self.assertEqual(self.checked(owned)[0], 'file-does-not-match')

    def test_the_listed_length_decides_the_copy_read_or_handed_in(self) -> None:
        for listed_ms, gap_ms, said in LISTED:
            with self.subTest(listed_ms=listed_ms):
                owned = self.owned(listed_ms)
                self.assertEqual(abs(COPY_MS - listed_ms), gap_ms)
                self.assertEqual(outcome(lambda: verify.match(owned, COPY_BYTES, COPY_MS)), said)
                self.assertEqual(self.checked(owned)[0], said)

    def test_a_probed_mismatch_is_written_down_and_a_match_is_not(self) -> None:
        self.assertEqual(self.checked(self.owned(2_777_000))[0], 'duration')
        self.assertFalse(self.log.exists())
        self.assertEqual(self.checked(self.owned(2_778_000))[0], 'file-does-not-match')
        said = self.log.read_text(encoding='utf-8')
        self.assertIn(f'the file is {COPY_BYTES} bytes and {COPY_MS} ms, and is not the video', said)
        for theirs in (str(ORIGINAL_BYTES), '2778000'):
            self.assertNotIn(theirs, said, "this log has no age limit, and YouTube's numbers may be kept 30 days")

    def test_the_very_size_wins_over_a_length_that_misses_and_nothing_is_probed(self) -> None:
        owned = self.owned(2_778_000)
        self.assertEqual(verify.match(owned, ORIGINAL_BYTES, COPY_MS), 'original')
        said, read = self.checked(owned, size=ORIGINAL_BYTES)
        self.assertEqual(said, 'original')
        read.assert_not_called()

    def test_a_probed_length_is_held_to_the_same_inclusive_second(self) -> None:
        owned = self.owned(2_777_000)
        for seconds, said in ((2776.0, 'duration'), (2778.0, 'duration'),
                              (2775.999, 'file-does-not-match'), (2778.001, 'file-does-not-match')):
            with self.subTest(seconds=seconds):
                self.assertEqual(self.checked(owned, seconds=seconds)[0], said)


@unittest.skipUnless(TOOLS, 'ffmpeg is not installed here')
class FileTest(unittest.TestCase):
    def setUp(self) -> None:
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.folder = Path(held.name)
        self.log = self.folder / 'tools.log'

    def video(self, seconds: float) -> Path:
        target = self.folder / 'file'
        media.run([*media.FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-f', 'lavfi', '-i',
                   'sine=frequency=440:sample_rate=48000', '-t', str(seconds), '-c:v', 'mpeg4', '-c:a', 'aac', '-f', 'mp4',
                   str(target)])
        return target

    def test_the_owners_very_file_is_known_by_its_size_without_reading_it(self) -> None:
        file = self.folder / 'file'
        file.write_bytes(b'not even a video')
        owned = verify.Owned(size_bytes=file.stat().st_size, duration_ms=60_000)
        with mock.patch.object(verify.media, 'span') as read:
            self.assertEqual(verify.check(file, owned, log=self.log), 'original')
        read.assert_not_called()

    def test_a_copy_of_the_same_length_is_known_by_its_length(self) -> None:
        file = self.video(2)
        self.assertEqual(verify.check(file, verify.Owned(size_bytes=1, duration_ms=2000), log=self.log), 'duration')

    def test_another_video_is_refused_and_what_the_file_measures_is_written_down(self) -> None:
        file = self.video(2)
        with self.assertRaises(Failed) as refused:
            verify.check(file, verify.Owned(size_bytes=1, duration_ms=987_654), log=self.log)
        self.assertEqual(refused.exception.code, 'file-does-not-match')
        said = self.log.read_text(encoding='utf-8')
        self.assertIn(str(file.stat().st_size), said)
        self.assertNotIn('987654', said)

    def test_a_file_that_is_no_video_is_refused_as_not_the_video(self) -> None:
        file = self.folder / 'file'
        file.write_bytes(b'not a video at all')
        with self.assertRaises(Failed) as refused:
            verify.check(file, verify.Owned(size_bytes=1, duration_ms=2000), log=self.log)
        self.assertEqual(refused.exception.code, 'file-does-not-match')


if __name__ == '__main__':
    unittest.main()
