"""No name anywhere in the repository has the shape of a Lob key.

`test_` or `live_` followed by exactly 35 letters, digits or underscores is how a key of Lob (a mail-printing
service this project never uses) looks, and Lob's API accepts any such string. TruffleHog's history scan in CI
then reports "a working key", the secrets check goes red, and that red cannot be told from a real leak (ISSUES
INF-15: once on an archived test, and on 2026-11-13 on four test names of this service). A name of any other
length is never taken for one, so the rule is cheap: rename the test. TruffleHog reads every file, not only
Python, and on 2026-11-28 such a name quoted in ISSUES.md stopped a deploy (ME-194), so every file is read here.
"""
from __future__ import annotations

import re
import subprocess
import unittest
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[3]
KEY_SHAPE = re.compile(r'\b(?:test|live)_[A-Za-z0-9_]{35}\b')
"""Exactly 40 characters: a longer or shorter name has no word boundary where the key would end."""


def repository_files() -> list[Path] | None:
    """Every file git tracks or would add, or None where git or the repository is not there (an image).

    A new file counts before its first commit: reading tracked files alone let two such names through to a
    commit and on to the deploy's scan (ISSUES ME-192, twice).
    """
    try:
        listed = subprocess.run(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], cwd=REPOSITORY, capture_output=True, text=True, timeout=30, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    if listed.returncode != 0:
        return None
    return [REPOSITORY / name for name in listed.stdout.splitlines() if name]


class TestNamesTest(unittest.TestCase):
    def test_the_pattern_catches_the_shape_and_nothing_longer_or_shorter(self) -> None:
        self.assertTrue(KEY_SHAPE.search('def test_' + 'a' * 35 + '(self):'))
        self.assertTrue(KEY_SHAPE.search('key = "live_' + '0' * 35 + '"'))
        self.assertFalse(KEY_SHAPE.search('def test_' + 'a' * 36 + '(self):'))
        self.assertFalse(KEY_SHAPE.search('def test_' + 'a' * 34 + '(self):'))
        self.assertFalse(KEY_SHAPE.search('def a_test_' + 'a' * 35 + '(self):'))

    def test_no_file_in_the_repository_holds_a_name_shaped_like_a_lob_key(self) -> None:
        files = repository_files()
        if files is None:
            self.skipTest('git or the repository is not here')
        found = []
        for path in files:
            try:
                text = path.read_text(encoding='utf-8')
            except (OSError, UnicodeDecodeError):
                continue
            for number, line in enumerate(text.splitlines(), start=1):
                if KEY_SHAPE.search(line):
                    found.append(f'{path.relative_to(REPOSITORY).as_posix()}:{number}')
        self.assertEqual(found, [], 'rename or reword these: exactly 40 characters starting with test_ read as a Lob key')


if __name__ == '__main__':
    unittest.main()
