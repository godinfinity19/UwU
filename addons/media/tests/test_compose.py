"""How the two containers are run (compose.yaml), read as lines."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

COMPOSE = Path(__file__).resolve().parents[1] / 'compose.yaml'


def services() -> dict[str, str]:
    """Each service by its name, as the lines that say how it is run."""
    listed = COMPOSE.read_text(encoding='utf-8').split('\nservices:\n')[1].split('\nvolumes:\n')[0]
    parts = re.split(r'(?m)^  ([a-z]+):\n', listed)[1:]
    return dict(zip(parts[::2], parts[1::2]))


class StopTest(unittest.TestCase):
    def test_a_stop_is_heard_at_once(self) -> None:
        """A program that is a container's first process is not ended by a signal it does not catch, and Python catches
        no SIGTERM: a stop waited ten seconds for each of the two, and a restart of the whole server a minute and a half."""
        found = services()
        self.assertEqual(sorted(found), ['cleaner', 'media'])
        for name, said in found.items():
            self.assertRegex(said, r'(?m)^    init: true(\s|$)', name)


if __name__ == '__main__':
    unittest.main()
