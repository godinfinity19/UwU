"""Runs as the service takes and works them: once, one at a time, and never left looking alive."""

import json
import tempfile
import threading
import unittest
from pathlib import Path

from uwu_media.progress import Stage
from uwu_media.reporting import EventLog
from uwu_media.runs import Failed, Refused, Run, Runs, Work


class Steps:
    """A kind whose two stages do what a test tells them."""

    def __init__(self) -> None:
        self.go = threading.Event()
        self.go.set()
        self.working = threading.Event()
        self.fail_with: Exception | None = None

    def plan(self, given: dict, measured: dict) -> list[Stage]:
        return [Stage('fetch', 10), Stage('render', 30)]

    def do(self, work: Work) -> dict[str, object]:
        with work.stage('fetch'):
            work.at(0.5)
        with work.stage('render'):
            self.working.set()
            self.go.wait(5)
            if self.fail_with:
                raise self.fail_with
        return {'clips': int(work.given.get('clips', 0))}


def ask(run_id: str = '41', kind: str = 'steps', **given: object) -> dict[str, object]:
    return {'kind': kind, 'run': {'id': run_id, 'workflowId': 'wf-9', 'workflowName': 'Content repost', 'resumeUrl': f'https://n8n/webhook-waiting/{run_id}'}, 'input': given}


class RunsTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.steps = Steps()
        self.events: list[dict[str, object]] = []
        self.ended: list[Run] = []
        self.turn = threading.Condition()
        self.runs = self.service()
        self.runs.start()

    def service(self) -> Runs:
        log = EventLog(self.home)

        def tell(run: Run) -> None:
            event = run.event()
            log.write(run.id, event)
            self.events.append(event)

        def ended(run: Run) -> None:
            with self.turn:
                self.ended.append(run)
                self.turn.notify_all()

        return Runs(self.home, {'steps': self.steps}, tell, ended)

    def finish(self, count: int = 1) -> Run:
        """Wait until `count` runs have ended: a test never leaves the worker writing behind it."""
        with self.turn:
            self.assertTrue(self.turn.wait_for(lambda: len(self.ended) >= count, 5), 'the run did not end')
        return self.ended[-1]

    def test_a_run_is_worked_through_its_stages_and_told_about_at_each_turn(self) -> None:
        run, new = self.runs.accept(ask(clips=3))
        self.assertTrue(new)
        ended = self.finish()
        self.assertEqual((ended.status, ended.error, ended.result), ('succeeded', None, {'clips': 3}))
        self.assertEqual([event['status'] for event in self.events][0], 'queued')
        self.assertEqual(self.events[-1]['status'], 'succeeded')
        self.assertEqual([stage['state'] for stage in self.events[-1]['progress']['stages']], ['done', 'done'])
        numbers = [event['progress']['seq'] for event in self.events]
        self.assertEqual(numbers, sorted(set(numbers)), 'every report is newer than the one before')
        self.assertEqual(ended.summary(), {'runId': '41', 'outcome': 'succeeded', 'error': None, 'result': {'clips': 3}})

    def test_a_stage_may_say_how_far_it_is_as_often_as_it_likes_and_only_the_beat_reports(self) -> None:
        class Chatty(Steps):
            def do(self, work: Work) -> dict[str, object]:
                with work.stage('fetch'):
                    for step in range(1000):
                        work.at(step / 1000)
                with work.stage('render'):
                    pass
                return {}

        self.steps = Chatty()
        self.runs = self.service()
        self.runs.start()
        self.runs.accept(ask())
        self.finish()
        # accepted, started, two stages each begun and ended, and the end: nothing for the thousand calls
        self.assertEqual(len(self.events), 7)

    def test_starting_the_same_run_twice_starts_it_once(self) -> None:
        first, new = self.runs.accept(ask())
        again, new_again = self.runs.accept(ask())
        self.finish()
        self.assertIs(first, again)
        self.assertEqual((new, new_again), (True, False))
        self.assertEqual(len(self.ended), 1)

    def test_a_second_run_waits_its_turn(self) -> None:
        self.steps.go.clear()
        self.runs.accept(ask('41'))
        self.assertTrue(self.steps.working.wait(5))
        self.runs.accept(ask('42'))
        self.assertEqual(self.runs.view('42')['status'], 'queued')
        self.assertEqual(self.runs.view('41')['status'], 'running')
        self.steps.go.set()
        self.finish(2)
        self.assertEqual([run.id for run in self.ended], ['41', '42'])

    def test_a_failed_stage_ends_the_run_and_says_where_in_a_plain_word(self) -> None:
        self.steps.fail_with = Failed('low-space')
        self.runs.accept(ask())
        ended = self.finish()
        self.assertEqual((ended.status, ended.error), ('failed', 'render: low-space'))
        self.assertEqual([stage['state'] for stage in self.events[-1]['progress']['stages']], ['done', 'failed'])

    def test_whatever_a_stage_raises_never_reaches_an_event(self) -> None:
        self.steps.fail_with = RuntimeError('/srv/customers/acme/secret-video.mp4 could not be opened')
        self.runs.accept(ask())
        ended = self.finish()
        self.assertEqual(ended.error, 'render: unexpected')
        self.assertNotIn('acme', json.dumps(self.events))

    def test_a_failure_code_that_is_not_a_plain_word_is_not_passed_on(self) -> None:
        self.assertEqual(Failed('ffmpeg: /tmp/a b.mp4: No such file').code, 'unexpected')
        self.assertEqual(Failed('ffmpeg-stopped').code, 'ffmpeg-stopped')

    def test_what_was_asked_for_is_not_kept_in_an_event(self) -> None:
        self.runs.accept(ask(source='https://youtube.example/watch?v=private', clips=2))
        self.finish()
        self.assertNotIn('private', json.dumps(self.events))

    def test_requests_it_cannot_work_on_are_refused_by_name(self) -> None:
        for body, code in (
            ('not an object', 'bad-request'),
            ({'kind': 'steps'}, 'bad-request'),
            (ask('../../etc'), 'bad-request'),
            (ask('a' * 65), 'bad-request'),
            ({'kind': 'steps', 'run': {'id': '41'}}, 'bad-request'),
            (ask(kind='transcode-everything'), 'unknown-kind'),
        ):
            with self.assertRaises(Refused) as refusal:
                self.runs.accept(body)
            self.assertEqual(refusal.exception.code, code)

    def test_a_run_a_restart_cut_short_is_ended_as_failed_and_said_so(self) -> None:
        self.steps.go.clear()
        self.runs.accept(ask('77'))
        self.assertTrue(self.steps.working.wait(5))
        before = len(self.events)

        # the service starts again over the same folder while run 77 was in its second stage
        restarted = self.service()
        self.assertEqual(restarted.recover(), 1)
        ended = self.ended[-1]
        self.assertEqual((ended.id, ended.status, ended.error), ('77', 'failed', 'render: interrupted'))
        self.assertEqual(ended.resume_url, 'https://n8n/webhook-waiting/77')
        last = self.events[-1]
        self.assertEqual([stage['state'] for stage in last['progress']['stages']], ['done', 'failed'])
        self.assertGreater(last['progress']['seq'], self.events[before - 1]['progress']['seq'])
        self.assertEqual(restarted.recover(), 0, 'a run already ended is not ended twice')
        self.steps.go.set()
        self.finish(2)  # the service that was cut short is, in this test, still alive: let it finish writing

    def test_a_run_nobody_knows_has_no_view(self) -> None:
        self.assertIsNone(self.runs.view('404'))


if __name__ == '__main__':
    unittest.main()
