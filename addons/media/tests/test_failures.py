"""What the first real run on customer zero showed (2026-11-11): the service could not write its folder.

The first request died without an answer, the engine asked again, and the second request was taken for a
run that was known and never worked. These tests hold the four things that let that happen.
"""

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from uwu_media.api import Server
from uwu_media.engine import KEY_HEADER
from uwu_media.progress import Stage
from uwu_media.runs import Refused, Run, Runs, Work
from uwu_media.settings import SettingsError, prepare_home

KEY = 'the-shared-key-between-engine-and-service-0001'
ASK = {'kind': 'steps', 'run': {'id': '41', 'workflowId': 'wf-9'}}


class Two:
    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('fetch', 1), Stage('render', 1)]

    def do(self, work: Work) -> dict[str, object]:
        with work.stage('fetch'):
            work.at(0.5)
        with work.stage('render'):
            pass
        return {}


class UnwritableHomeTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        # a home that can never hold a folder: its path is a file
        self.home = Path(folder.name) / 'home'
        self.home.write_text('not a folder', encoding='utf-8')

    def test_the_service_refuses_to_start_on_a_home_it_cannot_write(self) -> None:
        with self.assertRaises(SettingsError) as error:
            prepare_home(self.home)
        self.assertIn('UWU_MEDIA_HOME', str(error.exception))

    def test_a_home_it_can_write_is_made_ready(self) -> None:
        good = self.home.parent / 'good'
        prepare_home(good)
        self.assertTrue((good / 'runs').is_dir())

    def test_a_run_that_cannot_be_remembered_is_refused_and_never_half_known(self) -> None:
        runs = Runs(self.home, {'steps': Two()}, lambda run: None, lambda run: None)
        for _ in range(2):  # the engine asks again: it must not be told the run is known
            with self.assertRaises(Refused) as refusal:
                runs.accept(ASK)
            self.assertEqual(refusal.exception.code, 'unavailable')
        self.assertIsNone(runs.view('41'))


class TellingFailsTest(unittest.TestCase):
    def test_a_report_that_cannot_be_written_never_stops_the_work_or_the_next_run(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            ended: list[Run] = []
            turn = threading.Condition()

            def tell(run: Run) -> None:
                raise OSError('the disk is full')

            def note(run: Run) -> None:
                with turn:
                    ended.append(run)
                    turn.notify_all()

            runs = Runs(Path(folder), {'steps': Two()}, tell, note)
            runs.start()
            runs.accept(ASK)
            runs.accept({'kind': 'steps', 'run': {'id': '42', 'workflowId': 'wf-9'}})
            with turn:
                self.assertTrue(turn.wait_for(lambda: len(ended) == 2, 5), 'both runs end although nothing could be told')
            self.assertEqual([(run.id, run.status) for run in ended], [('41', 'succeeded'), ('42', 'succeeded')])

    def test_an_end_that_cannot_be_delivered_does_not_stop_the_next_run(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            told: list[str] = []
            handed: list[str] = []
            turn = threading.Condition()

            def tell(run: Run) -> None:
                with turn:
                    told.append(f'{run.id}:{run.status}')
                    turn.notify_all()

            def ended(run: Run) -> None:
                with turn:
                    handed.append(run.id)  # the last step of a run's end: after it the folder is left alone
                    turn.notify_all()
                raise RuntimeError('the engine is gone')

            runs = Runs(Path(folder), {'steps': Two()}, tell, ended)
            runs.start()
            runs.accept(ASK)
            runs.accept({'kind': 'steps', 'run': {'id': '42', 'workflowId': 'wf-9'}})
            with turn:
                self.assertTrue(turn.wait_for(lambda: '42' in handed, 5), 'the second run was worked')
            self.assertIn('42:succeeded', told)


class Broken:
    """A runs object whose every use blows up: what an answer must survive."""

    def accept(self, body: object) -> tuple[Run, bool]:
        raise RuntimeError('/var/lib/uwu-media/runs: permission denied')

    def view(self, run_id: str) -> dict[str, object] | None:
        raise RuntimeError('boom')


class UnexpectedTest(unittest.TestCase):
    def test_whatever_goes_wrong_inside_is_answered_and_says_nothing_of_the_inside(self) -> None:
        server = Server(('127.0.0.1', 0), KEY, Broken())  # type: ignore[arg-type]
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_address[1]}'
        for method, path, data in (('POST', '/v1/runs', json.dumps(ASK).encode()), ('GET', '/v1/runs/41', None)):
            request = urllib.request.Request(base + path, data=data, method=method, headers={KEY_HEADER: KEY})
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(request, timeout=5)
            self.assertEqual(error.exception.code, 500)
            self.assertEqual(json.loads(error.exception.read()), {'error': 'unexpected'})


if __name__ == '__main__':
    unittest.main()
