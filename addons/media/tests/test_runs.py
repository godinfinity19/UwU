"""Runs as the service takes and works them: once, one at a time, and never left looking alive."""

import contextlib
import io
import json
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from uwu_media import runs as runs_module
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

    # Every execution of the engine has an id of its own, so a start asked for twice comes under two. The key its
    # caller gave it says the two are one (ADR-202): an answer that was lost is asked for again, never started again.

    KEY = 'start-7b0d6f1e3a524c0f9d3e5f1a2b3c4d5e'

    def test_two_starts_under_one_key_begin_one_run_and_the_key_says_which(self) -> None:
        self.runs.accept(ask('41', start=self.KEY, clips=2))
        with self.assertRaises(Refused) as refused:
            self.runs.accept(ask('42', start=self.KEY, clips=2))
        self.assertEqual(refused.exception.code, 'already-started')
        self.finish()
        self.assertEqual([run.id for run in self.ended], ['41'])
        by_key = self.runs.view(self.KEY)
        self.assertEqual((by_key['runId'], by_key['status'], by_key['result']), ('41', 'succeeded', {'clips': 2}))
        self.assertIsNone(self.runs.view('42'), 'the refused start left no run')

    def test_two_starts_at_the_same_moment_under_one_key_begin_one_run(self) -> None:
        together, answers = threading.Barrier(8), []

        def start(run_id: str) -> None:
            together.wait(5)
            try:
                answers.append(self.runs.accept(ask(run_id, start=self.KEY))[0].id)
            except Refused as refusal:
                answers.append(refusal.code)

        starts = [threading.Thread(target=start, args=(str(n),)) for n in range(41, 49)]
        for one in starts:
            one.start()
        for one in starts:
            one.join(5)
        self.finish()
        self.assertEqual(answers.count('already-started'), 7)
        self.assertEqual(len(self.ended), 1)

    def test_the_engine_trying_its_own_call_again_is_answered_with_its_run_and_never_refused(self) -> None:
        self.runs.accept(ask('41', start=self.KEY))
        self.assertEqual(self.runs.accept(ask('41', start=self.KEY))[1], False)
        self.finish()

    def test_a_key_is_kept_across_a_restart_for_a_run_that_ended_and_for_one_it_cut_short(self) -> None:
        other = self.KEY.replace('7b0d', '9c1e')
        self.runs.accept(ask('41', start=self.KEY, clips=2))
        self.finish()
        self.steps.go.clear()
        self.steps.working.clear()
        self.runs.accept(ask('42', start=other))
        self.assertTrue(self.steps.working.wait(5))

        restarted = self.service()
        self.assertEqual(restarted.recover(), 1)
        self.assertEqual((restarted.view(self.KEY)['runId'], restarted.view(self.KEY)['result']), ('41', {'clips': 2}))
        self.assertEqual((restarted.view(other)['runId'], restarted.view(other)['error']), ('42', 'render: interrupted'))
        for key in (self.KEY, other):
            with self.assertRaises(Refused):
                restarted.accept(ask('43', start=key))
        self.steps.go.set()
        self.finish(3)  # the service that was cut short is, in this test, still alive: let it finish writing

    def test_a_restart_takes_a_key_only_from_its_runs_own_folder_and_only_one_that_is_a_key(self) -> None:
        for name, said in (('7', {'id': '41', 'start': self.KEY}), ('8', {'id': '8', 'start': '9'}), ('41', {'id': '41'})):
            self.folder(name, 1.0, 'succeeded', ended=True)
            about = self.home / 'runs' / name / 'run.json'
            about.write_text(json.dumps({**json.loads(about.read_text(encoding='utf-8')), **said}), encoding='utf-8')
            (self.home / 'runs' / name / runs_module.RESULT).write_text('{}', encoding='utf-8')
        restarted = self.service()
        restarted.recover()
        self.assertEqual(restarted.view('41')['runId'], '41')
        self.assertEqual([restarted.view(asked) for asked in (self.KEY, '9')], [None, None])

    def test_a_key_stays_as_long_as_its_runs_folder_is_kept(self) -> None:
        keys = [self.KEY.replace('7b0d', f'000{n}') for n in range(3)]
        with mock.patch.object(runs_module, 'MAX_REMEMBERED', 2), contextlib.redirect_stdout(io.StringIO()):
            for n, key in enumerate(keys):
                self.runs.accept(ask(str(n), start=key))
            self.finish(3)
        self.assertEqual([self.runs.view(key) is not None for key in keys], [True, True, True])
        with self.assertRaises(Refused) as refused:
            self.runs.accept(ask('9', start=keys[0]))
        self.assertEqual(refused.exception.code, 'already-started')

    def test_a_key_never_names_a_later_run_that_took_the_id_of_its_own(self) -> None:
        # an engine installed afresh numbers its runs from the start again
        self.runs.accept(ask('41', start=self.KEY))
        self.finish()
        afresh = self.service()
        afresh.recover()
        afresh.start()
        self.assertTrue(afresh.accept(ask('41'))[1])
        self.finish(2)
        self.assertIsNone(afresh.view(self.KEY))

    def test_a_start_that_is_refused_leaves_its_key_free(self) -> None:
        with self.assertRaises(Refused):
            self.runs.accept(ask('41', kind='no-such-kind', start=self.KEY))
        self.assertIsNone(self.runs.view(self.KEY))
        self.assertTrue(self.runs.accept(ask('42', start=self.KEY))[1])
        self.finish()

    def test_a_key_that_is_not_one_is_refused_and_a_kind_is_never_handed_it(self) -> None:
        for wrong in ('', '41', 'start-41', self.KEY + '\n', self.KEY.upper(), 7, [self.KEY], {'key': self.KEY}):
            with self.subTest(wrong=wrong), self.assertRaises(Refused) as refused:
                self.runs.accept(ask('41', start=wrong))
            self.assertEqual(refused.exception.code, 'bad-request')
        self.steps.go.clear()
        with mock.patch.object(self.steps, 'plan', wraps=self.steps.plan) as plan:
            run, _ = self.runs.accept(ask('41', start=self.KEY, clips=2))
        self.assertEqual((run.given, plan.call_args.args[0]), ({'clips': 2}, {'clips': 2}))
        self.steps.go.set()
        self.finish()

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

    def test_a_run_whose_end_cannot_be_put_away_on_disk_still_wakes_its_workflow(self) -> None:
        errors = io.StringIO()
        # the first run's bookkeeping meets a disk it cannot list; the second run's does not
        with mock.patch.object(Runs, '_prune', side_effect=[OSError('the runs folder could not be listed'), None]), contextlib.redirect_stderr(errors):
            self.runs.accept(ask('41'))
            self.runs.accept(ask('42'))
            self.finish(2)
        self.assertEqual([(run.id, run.status) for run in self.ended], [('41', 'succeeded'), ('42', 'succeeded')], 'its workflow is woken all the same, and the next run is worked')
        self.assertIn('the runs folder could not be listed', errors.getvalue(), 'what the bookkeeping met is printed, not swallowed')

    def test_a_failure_code_that_is_not_a_plain_word_is_not_passed_on(self) -> None:
        self.assertEqual(Failed('ffmpeg: /tmp/a b.mp4: No such file').code, 'unexpected')
        self.assertEqual(Failed('low-space\n').code, 'unexpected')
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
            (ask('41\n'), 'bad-request'),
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
        last = self.events[-1]
        ended = self.finish()  # its workflow is woken on a thread of its own
        self.assertEqual((ended.id, ended.status, ended.error), ('77', 'failed', 'render: interrupted'))
        self.assertEqual(ended.resume_url, 'https://n8n/webhook-waiting/77')
        self.assertEqual([stage['state'] for stage in last['progress']['stages']], ['done', 'failed'])
        self.assertGreater(last['progress']['seq'], self.events[before - 1]['progress']['seq'])
        self.assertEqual(restarted.recover(), 0, 'a run already ended is not ended twice')
        self.steps.go.set()
        self.finish(2)  # the service that was cut short is, in this test, still alive: let it finish writing

    def test_a_run_nobody_knows_has_no_view(self) -> None:
        self.assertIsNone(self.runs.view('404'))

    # A service runs for months: the folders of ended runs are bounded on disk as runs are in memory, and a
    # restart reads only the folders of runs whose end was never noted.

    def folder(self, run_id: str, accepted_at: float, status: str, ended: bool = False) -> None:
        """A run's folder as an earlier service left it, its log ending on an event with this status."""
        folder = self.home / 'runs' / run_id
        folder.mkdir(parents=True)
        about = {'id': run_id, 'kind': 'steps', 'workflowId': 'wf-9', 'workflowName': None, 'resumeUrl': None, 'acceptedAt': accepted_at}
        (folder / 'run.json').write_text(json.dumps(about), encoding='utf-8')
        stages = [{'id': 'fetch', 'expected': 10, 'state': 'done'}, {'id': 'render', 'expected': 30, 'state': 'running' if status == 'running' else 'done'}]
        event = {'runId': run_id, 'workflowId': 'wf-9', 'status': status, 'startedAt': '2026-11-11T19:10:00.000Z', 'finishedAt': None, 'error': None, 'progress': {'seq': 3, 'stages': stages}}
        (folder / 'events.jsonl').write_text(json.dumps({'at': '2026-11-11T19:10:05.000Z', 'event': event}) + '\n', encoding='utf-8')
        if ended:
            (folder / runs_module.ENDED).touch()

    def kept(self) -> list[str]:
        return sorted(path.name for path in (self.home / 'runs').iterdir())

    def test_no_ended_run_is_removed_for_how_many_there_are_and_the_log_says_so_once(self) -> None:
        # nothing of an owner's is removed without their own press: past the number, the service warns
        said = io.StringIO()
        with mock.patch.object(runs_module, 'MAX_REMEMBERED', 2), contextlib.redirect_stdout(said):
            for n in range(4):
                self.runs.accept(ask(str(n)))
            self.finish(4)
        self.assertEqual(self.kept(), ['0', '1', '2', '3'])
        self.assertEqual(said.getvalue().count('ended runs are kept, more than 2'), 1, said.getvalue())

    def test_a_restart_removes_no_ended_folder_for_their_number(self) -> None:
        for run_id, accepted_at in (('9', 1.0), ('10', 2.0), ('11', 3.0), ('12', 4.0)):
            self.folder(run_id, accepted_at, 'succeeded', ended=True)
        with mock.patch.object(runs_module, 'MAX_REMEMBERED', 2), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.service().recover(), 0)
        self.assertEqual(self.kept(), ['10', '11', '12', '9'])

    def test_a_restart_reads_only_the_folders_of_runs_whose_end_was_never_noted(self) -> None:
        self.folder('1', 1.0, 'succeeded', ended=True)
        self.folder('2', 2.0, 'succeeded')  # it ended before ends were noted on disk
        self.folder('3', 3.0, 'running')  # a restart cut it short
        read: list[str] = []
        really = runs_module._events

        def reading(folder: Path) -> list[dict[str, object]]:
            read.append(folder.name)
            return really(folder)

        with mock.patch.object(runs_module, '_events', reading):
            self.assertEqual(self.service().recover(), 1)
            self.finish()
            self.assertEqual(sorted(read), ['2', '3'])
            read.clear()
            self.assertEqual(self.service().recover(), 0)
        self.assertEqual(read, [], 'every end is noted now: the next restart reads no log at all')

    def test_an_id_used_again_is_not_passed_over_at_a_restart_as_the_run_that_ended_under_it(self) -> None:
        # an engine installed afresh numbers its runs from the start again, while the folders kept here remain
        self.folder('41', 1.0, 'succeeded', ended=True)
        self.steps.go.clear()
        self.runs.accept(ask('41'))
        self.assertTrue(self.steps.working.wait(5))

        restarted = self.service()
        self.assertEqual(restarted.recover(), 1, 'the run working under the id is ended like any run a restart cut short')
        ended = self.finish()
        self.assertEqual((ended.id, ended.status, ended.error), ('41', 'failed', 'render: interrupted'))
        self.steps.go.set()
        self.finish(2)  # the service that was cut short is, in this test, still alive: let it finish writing

    def test_a_restart_says_at_once_what_it_cut_short_and_wakes_its_workflow_while_the_service_listens(self) -> None:
        self.folder('3', 3.0, 'running')
        engine_answers = threading.Event()
        self.addCleanup(engine_answers.set)
        woken: list[Run] = []

        def ended(run: Run) -> None:
            engine_answers.wait(10)  # an engine slow to take the end, as after a reboot
            woken.append(run)

        restarted = Runs(self.home, {'steps': self.steps}, lambda run: self.events.append(run.event()), ended)
        recovered: list[int] = []
        recovering = threading.Thread(target=lambda: recovered.append(restarted.recover()), daemon=True)
        recovering.start()
        recovering.join(2)
        self.assertEqual(recovered, [1], 'recovery returned while the engine had not yet taken the end')
        self.assertEqual((self.events[-1]['runId'], self.events[-1]['status']), ('3', 'failed'), 'and the end was said before it returned')
        self.assertEqual(woken, [])
        engine_answers.set()
        deadline = time.monotonic() + 5
        while not woken and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual([(run.id, run.status, run.error) for run in woken], [('3', 'failed', 'render: interrupted')], 'the cut-short run still ends')

    def test_a_log_whose_last_line_a_crash_cut_inside_a_letter_is_still_read(self) -> None:
        self.folder('3', 3.0, 'running')
        with open(self.home / 'runs' / '3' / 'events.jsonl', 'ab') as log:
            log.write('{"at":"2026-11-11T19:10:06.000Z","event":{"workflowName":"تجربة'.encode('utf-8')[:-1])
        self.assertEqual(self.service().recover(), 1, 'the lines before it are read, and the run is ended')
        ended = self.finish()
        self.assertEqual((ended.id, ended.error), ('3', 'render: interrupted'))

    def test_an_end_said_after_a_cut_line_is_on_a_line_of_its_own_and_is_read_back(self) -> None:
        self.folder('3', 3.0, 'running')
        with open(self.home / 'runs' / '3' / 'events.jsonl', 'ab') as log:
            log.write(b'{"at":"2026-11-11T19:10:06.000Z","event":{"runId":"3","sta')  # a crash cut this line: it has no end
        self.assertEqual(self.service().recover(), 1)
        self.finish()

        again = self.service()  # and the service starts a second time
        self.assertEqual(again.recover(), 0)
        view = again.view('3')
        self.assertIsNotNone(view, 'joined to the cut line, the end could not be read and the run would not be found')
        self.assertEqual((view['status'], view['error']), ('failed', 'render: interrupted'))

    def test_a_restart_acts_on_a_folder_only_under_its_own_name(self) -> None:
        self.folder('3', 3.0, 'running')
        self.folder('5', 5.0, 'running')
        about_file = self.home / 'runs' / '5' / 'run.json'
        about = json.loads(about_file.read_text(encoding='utf-8'))
        # the id a run.json holds would name the folder its end is written into and its working files removed from
        about_file.write_text(json.dumps({**about, 'id': '../outside'}), encoding='utf-8')

        self.assertEqual(self.service().recover(), 1, 'only the folder that holds its own run is ended')
        self.assertEqual(self.finish().id, '3')
        self.assertFalse((self.home / 'outside').exists(), 'and nothing is written outside the runs folder')
        self.assertFalse((self.home / 'runs' / '5' / runs_module.ENDED).exists())

    def test_a_restart_removes_the_working_files_of_a_run_it_cut_short_and_keeps_its_clips(self) -> None:
        self.steps.go.clear()
        self.runs.accept(ask('77'))
        self.assertTrue(self.steps.working.wait(5))
        folder = self.home / 'runs' / '77'
        (folder / runs_module.WORK / 'clip-1').mkdir(parents=True)
        (folder / runs_module.WORK / 'clip-1' / 'section.mkv').write_bytes(b'\x1aE\xdf\xa3' * 1000)
        (folder / 'out').mkdir()
        (folder / 'out' / 'clip-1.mp4').write_bytes(b'a finished clip')

        self.assertEqual(self.service().recover(), 1)
        self.finish()
        self.assertFalse((folder / runs_module.WORK).exists(), 'its working files went with it')
        self.assertTrue((folder / 'out' / 'clip-1.mp4').is_file(), 'a finished clip stays')
        self.steps.go.set()
        self.finish(2)  # the service that was cut short is, in this test, still alive: let it finish writing

    # The dashboard lists a past run's clips, and asks about a run long after it ended. A restart forgets every run it
    # held in mind, so a run that ended before it is read back from its folder: its log's last event and its result.

    def test_a_run_that_ended_before_a_restart_is_still_answered_with_its_result(self) -> None:
        self.runs.accept(ask('41', clips=2))
        self.finish()
        before = self.runs.view('41')

        restarted = self.service()  # a second service over the same home, as a restart is
        self.assertEqual(restarted.recover(), 0)
        after = restarted.view('41')
        self.assertIsNotNone(after, 'a run that ended before the restart is found')
        self.assertEqual((after['status'], after['error'], after['kind'], after['result']), ('succeeded', None, 'steps', {'clips': 2}))
        for name in ('runId', 'workflowId', 'workflowName', 'startedAt', 'finishedAt'):
            self.assertEqual(after[name], before[name], name)
        self.assertEqual(after['progress']['stages'], before['progress']['stages'])
        self.assertEqual(restarted.view('41'), after, 'and it reads the same every time')

    def test_a_failed_run_and_one_a_restart_cut_short_are_read_back_as_they_ended(self) -> None:
        self.steps.fail_with = Failed('low-space')
        self.runs.accept(ask('41'))
        self.finish()
        self.steps.fail_with = None
        self.steps.go.clear()
        self.steps.working.clear()
        self.runs.accept(ask('42'))
        self.assertTrue(self.steps.working.wait(5))
        self.assertEqual(self.service().recover(), 1)
        self.finish(2)

        again = self.service()  # and the service starts a second time
        self.assertEqual(again.recover(), 0)
        ended = {run_id: {name: again.view(run_id)[name] for name in ('status', 'error', 'result')} for run_id in ('41', '42')}
        self.assertEqual(ended, {
            '41': {'status': 'failed', 'error': 'render: low-space', 'result': {}},
            '42': {'status': 'failed', 'error': 'render: interrupted', 'result': {}},
        })
        self.steps.go.set()
        self.finish(3)  # the service that was cut short is, in this test, still alive: let it finish writing

    def test_a_runs_result_is_on_disk_whole_before_its_end_is_noted(self) -> None:
        noted: list[object] = []
        really = Runs._mark_ended

        def noting(runs: Runs, run_id: str) -> None:
            noted.append(json.loads((self.home / 'runs' / run_id / runs_module.RESULT).read_text(encoding='utf-8')))
            really(runs, run_id)

        with mock.patch.object(Runs, '_mark_ended', noting):
            self.runs.accept(ask('41', clips=3))
            self.finish()
        self.assertEqual(noted, [{'clips': 3}])
        self.assertEqual(sorted(path.name for path in (self.home / 'runs' / '41').iterdir()),
                         sorted([runs_module.ENDED, 'events.jsonl', runs_module.RESULT, 'run.json']), 'nothing half-written is left beside it')

    def test_an_id_used_again_never_shows_the_result_of_the_run_that_ended_under_it(self) -> None:
        self.folder('41', 1.0, 'succeeded', ended=True)
        (self.home / 'runs' / '41' / runs_module.RESULT).write_text('{"clips": 9}', encoding='utf-8')
        self.steps.go.clear()
        self.runs.accept(ask('41'))
        self.assertTrue(self.steps.working.wait(5))
        self.assertFalse((self.home / 'runs' / '41' / runs_module.RESULT).exists(), 'it went with the earlier run\'s mark')
        self.steps.go.set()
        self.finish()

    def test_an_id_used_again_hands_out_and_reads_back_nothing_the_earlier_run_left(self) -> None:
        self.folder('41', 1.0, 'succeeded', ended=True)
        folder = self.home / 'runs' / '41'
        (folder / runs_module.OUT).mkdir()
        (folder / runs_module.OUT / 'clip-3.mp4').write_bytes(b'a clip the earlier run kept')
        (folder / runs_module.WORK / 'clip-3').mkdir(parents=True)
        self.assertIsNotNone(self.runs.finished_file('41', 'clip-3.mp4'))

        self.runs.accept(ask('41'))  # this run keeps no clip 3
        self.finish()
        self.assertIsNone(self.runs.finished_file('41', 'clip-3.mp4'), 'the earlier run\'s clip is not handed out as this one\'s')
        self.assertFalse((folder / runs_module.WORK).exists())
        log = (folder / 'events.jsonl').read_text(encoding='utf-8')
        self.assertNotIn('2026-11-11T19:10:05.000Z', log, 'and its log begins with this run: no line of the earlier one is left to be read as its own')
        self.assertEqual(self.service().view('41')['status'], 'succeeded')

    def test_a_past_run_whose_folder_cannot_be_read_back_is_not_found(self) -> None:
        runs_folder = self.home / 'runs'
        self.folder('1', 1.0, 'succeeded', ended=True)  # it ended before results were kept on disk
        self.folder('2', 2.0, 'succeeded', ended=True)
        (runs_folder / '2' / runs_module.RESULT).write_text('{"clips": ', encoding='utf-8')
        self.folder('3', 3.0, 'succeeded', ended=True)
        (runs_folder / '3' / runs_module.RESULT).write_text('{}', encoding='utf-8')
        (runs_folder / '3' / 'run.json').write_text('not a run', encoding='utf-8')
        self.folder('4', 4.0, 'running', ended=True)  # its last event that can be read is no end
        (runs_folder / '4' / runs_module.RESULT).write_text('{}', encoding='utf-8')
        self.folder('5', 5.0, 'succeeded')  # its end was never noted
        (runs_folder / '5' / runs_module.RESULT).write_text('{}', encoding='utf-8')
        self.folder('6', 6.0, 'succeeded', ended=True)
        (runs_folder / '6' / runs_module.RESULT).write_text('[]', encoding='utf-8')

        restarted = self.service()
        for run_id in ('1', '2', '3', '4', '5', '6', '7', '../runs/1', '1\n'):
            self.assertIsNone(restarted.view(run_id), repr(run_id))
        self.folder('7', 7.0, 'succeeded', ended=True)
        (runs_folder / '7' / runs_module.RESULT).write_text('{"clips": []}', encoding='utf-8')
        self.assertEqual(restarted.view('7')['result'], {'clips': []}, 'and one that can be read is found')

    def test_a_past_run_is_read_back_only_from_the_folder_that_is_its_own(self) -> None:
        runs_folder = self.home / 'runs'
        self.folder('7', 7.0, 'succeeded', ended=True)
        (runs_folder / '7' / runs_module.RESULT).write_text('{"clips": []}', encoding='utf-8')
        restarted = self.service()
        self.assertIsNotNone(restarted.view('7'))
        # an id is matched whole before any folder is looked in: no other spelling of a path reaches folder 7
        for run_id in ('./7', '7/', '../runs/7', '7\n'):
            self.assertIsNone(restarted.view(run_id), repr(run_id))
        # a folder holding another run's facts answers for neither: its name is not that run's id
        shutil.copytree(runs_folder / '7', runs_folder / '8')
        self.assertIsNone(restarted.view('8'))
        # and a run whose log ends on another run's event is not read back as having ended that way
        self.folder('9', 9.0, 'succeeded', ended=True)
        (runs_folder / '9' / runs_module.RESULT).write_text('{"clips": []}', encoding='utf-8')
        self.assertIsNotNone(restarted.view('9'))
        shutil.copyfile(runs_folder / '7' / 'events.jsonl', runs_folder / '9' / 'events.jsonl')
        self.assertIsNone(restarted.view('9'))


if __name__ == '__main__':
    unittest.main()
