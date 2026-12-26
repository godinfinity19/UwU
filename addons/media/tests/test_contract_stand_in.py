"""The contract's stand-in (tests/contract/stand_in.py) sits in the service's place, so it must take every ask the
service's own doors hand its runs: a stand-in that lags the service fails the contract for a reason no real run has."""

from __future__ import annotations

import importlib.util
import inspect
import unittest
from pathlib import Path
from types import ModuleType

from uwu_media.runs import Runs
from uwu_media.sending import Answer, send_form

STAND_IN = Path(__file__).parent / 'contract' / 'stand_in.py'


def _stand_in() -> ModuleType:
    spec = importlib.util.spec_from_file_location('contract_stand_in', STAND_IN)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class StandInTest(unittest.TestCase):
    def test_the_stand_in_takes_a_step_ask_as_the_service_does(self) -> None:
        service = list(inspect.signature(Runs.ask_step).parameters)
        stand_in = list(inspect.signature(_stand_in().StandInRuns.ask_step).parameters)
        self.assertEqual(stand_in, service)

    def test_the_stand_in_plays_the_gateway_as_the_service_sends_to_it(self) -> None:
        gateway = _stand_in().gateway
        self.assertEqual(len(inspect.signature(gateway).parameters), len(inspect.signature(send_form).parameters))
        self.assertIsInstance(gateway('https://gateway.invalid/', b'', 'multipart/form-data', 1.0), Answer)


if __name__ == '__main__':
    unittest.main()
