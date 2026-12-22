"""Is the file a run was handed the video its owner put up on YouTube (ADR-173, plan section 5.3)? The core on
numbers alone, then on files ffmpeg makes from its own sources in a few frames."""
from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from uwu_media.clips import media, verify
from uwu_media.runs import Failed

TOOLS = bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
OWNER = {'fileSizeBytes': 1_234_567, 'durationMs': 1_812_345}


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

    def test_another_video_is_refused_and_what_was_compared_is_written_down(self) -> None:
        file = self.video(2)
        with self.assertRaises(Failed) as refused:
            verify.check(file, verify.Owned(size_bytes=1, duration_ms=9000), log=self.log)
        self.assertEqual(refused.exception.code, 'file-does-not-match')
        said = self.log.read_text(encoding='utf-8')
        self.assertIn('9000', said)
        self.assertIn(str(file.stat().st_size), said)

    def test_a_file_that_is_no_video_is_refused_as_not_the_video(self) -> None:
        file = self.folder / 'file'
        file.write_bytes(b'not a video at all')
        with self.assertRaises(Failed) as refused:
            verify.check(file, verify.Owned(size_bytes=1, duration_ms=2000), log=self.log)
        self.assertEqual(refused.exception.code, 'file-does-not-match')


if __name__ == '__main__':
    unittest.main()
