"""The contract's stand-in (tests/contract/stand_in.py) sits in the service's place, so it must take every ask the
service's own doors hand its runs: a stand-in that lags the service fails the contract for a reason no real run has."""

from __future__ import annotations

import importlib.util
import inspect
import unittest
from pathlib import Path

from uwu_media.runs import Runs

STAND_IN = Path(__file__).parent / 'contract' / 'stand_in.py'


def _stand_in_runs() -> type:
    spec = importlib.util.spec_from_file_location('contract_stand_in', STAND_IN)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.StandInRuns


class StandInTest(unittest.TestCase):
    def test_the_stand_in_takes_a_step_ask_as_the_service_does(self) -> None:
        service = list(inspect.signature(Runs.ask_step).parameters)
        stand_in = list(inspect.signature(_stand_in_runs().ask_step).parameters)
        self.assertEqual(stand_in, service)


if __name__ == '__main__':
    unittest.main()
