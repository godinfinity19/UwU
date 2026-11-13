"""The operator's run tool (`install/start-run.py`): the engine it asks, and the log it follows."""

import importlib.util
import json
import os
import subprocess
import unittest
from pathlib import Path
from unittest import mock

from uwu_media import runs
from uwu_media.settings import DEFAULT_HOME

SPEC = importlib.util.spec_from_file_location('start_run', Path(__file__).resolve().parents[1] / 'install' / 'start-run.py')
assert SPEC is not None and SPEC.loader is not None
start_run = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(start_run)


def answered(stdout: str) -> mock.MagicMock:
    """A `subprocess.run` that answers with this output, and remembers what it was asked to run."""
    return mock.MagicMock(return_value=subprocess.CompletedProcess(args=[], returncode=0, stdout=stdout, stderr=''))


class StartRunTest(unittest.TestCase):
    def test_the_engine_asked_is_the_container_the_install_was_given(self) -> None:
        docker = answered('172.18.0.5 ')
        with mock.patch.dict(os.environ, {'UWU_ENGINE_CONTAINER': 'engine-7'}), mock.patch.object(subprocess, 'run', docker):
            self.assertEqual(start_run.engine_address(), 'http://172.18.0.5:5678')
        self.assertEqual(docker.call_args.args[0][-1], 'engine-7')

    def test_without_one_it_is_the_container_install_sh_uses_by_default(self) -> None:
        docker = answered('172.18.0.5 ')
        environment = {name: value for name, value in os.environ.items() if name != 'UWU_ENGINE_CONTAINER'}
        with mock.patch.dict(os.environ, environment, clear=True), mock.patch.object(subprocess, 'run', docker):
            start_run.engine_address()
        self.assertEqual(docker.call_args.args[0][-1], 'n8n-n8n-1')

    def test_a_line_the_service_is_still_writing_is_passed_over_until_it_is_whole(self) -> None:
        whole = json.dumps({'at': '2026-11-12T10:00:00.000Z', 'event': {'runId': '41', 'status': 'running'}})
        docker = answered(whole + '\n' + '{"at":"2026-11-12T10:00:05.000Z","event":{"runId":"41","sta')
        with mock.patch.object(subprocess, 'run', docker):
            self.assertEqual([entry['event']['status'] for entry in start_run.events('41')], ['running'])
        self.assertEqual(docker.call_args.args[0][-1], f'{DEFAULT_HOME}/runs/41/events.jsonl')

    def test_a_clips_run_carries_its_link_and_a_check_carries_nothing(self) -> None:
        link = 'https://youtu.be/abcdefghijk'
        self.assertEqual(json.loads(start_run.request_body('clips', link)), {'kind': 'clips', 'input': {'link': link}})
        self.assertEqual(json.loads(start_run.request_body('check', None)), {'kind': 'check'})

    def test_a_run_ends_on_the_statuses_the_service_ends_it_with(self) -> None:
        self.assertIs(start_run.FINISHED, runs.FINISHED)


if __name__ == '__main__':
    unittest.main()
