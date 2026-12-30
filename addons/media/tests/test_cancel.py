"""A run stopped at a person's word (`Runs.cancel`): where it stops, what goes with it, and who hears of it."""
import json
import unittest

from tests.run_lifetime import release
from tests.test_steps import MAY_PASS, SteppedService, opening, waiting
from uwu_media.runs import ENDED, HANDED, LENT, OUT, WORK, Failed, Refused, Run, Work


class CancelTest(SteppedService):
    def worked_to_its_render(self, run_id: str = '41') -> None:
        """A stepped run held in its second stage, its workflow waiting for that stage."""
        self.kind.hold.clear()
        self.runs.accept(opening(run_id))
        self.runs.ask_step(run_id, 'fetch-info', waiting(run_id, 1))
        self.woken_at(1)
        self.runs.ask_step(run_id, 'render', waiting(run_id, 2))
        self.assertTrue(self.kind.in_render.wait(5))

    def assert_cancelled(self, run: Run, run_id: str = '41') -> None:
        self.assertEqual((run.id, run.status, run.error, run.result), (run_id, 'cancelled', None, {}))

    def refused(self, run_id: str) -> str:
        with self.assertRaises(Refused) as refusal:
            self.runs.cancel(run_id)
        return refusal.exception.code

    def test_a_run_waiting_to_be_asked_on_ends_at_its_gate(self) -> None:
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1))
        self.woken_at(1)
        self.runs.cancel('41')
        self.assert_cancelled(self.finish())
        with self.assertRaises(Refused) as refusal:
            self.runs.ask_step('41', 'render', waiting('41', 2))
        self.assertEqual(refusal.exception.code, 'ended', 'its workflow learns of it when it asks for the next stage')
        self.assertFalse(self.kind.in_render.is_set())

    def test_a_stage_at_work_wakes_its_wait_with_the_end_and_never_as_done(self) -> None:
        self.worked_to_its_render()
        self.assertEqual(self.runs.cancel('41').status, 'running')
        self.assertTrue(self.runs.view('41')['stopping'])
        self.kind.hold.set()
        ended = self.finish()
        self.assert_cancelled(ended)
        self.assertEqual(self.woken_at(1), ['fetch-info'], 'the stage that finished late says nothing of itself')
        step, body = ended.end_call()[:2]
        self.assertEqual((step, body['outcome'], body['ended']), ('render', 'cancelled', True))
        self.assertNotIn('stopping', self.runs.view('41'))

    def test_a_long_stage_stops_at_its_next_word_and_what_it_made_goes(self) -> None:
        folder = self.home / 'runs' / '41'

        def encode(work: Work) -> dict[str, object]:
            for name in (OUT, WORK, LENT, HANDED):
                (folder / name).mkdir(parents=True, exist_ok=True)
                (folder / name / 'clip-1.mp4').write_bytes(b'a clip')
            work.skip('fetch-info')
            with work.stage('render'):
                self.kind.in_render.set()
                self.kind.hold.wait(5)
                work.at(0.5)
                self.fail('the stage went on after the run was asked to stop')

        self.kind.do = encode
        self.kind.hold.clear()
        self.runs.accept(opening(stepped=False))
        self.assertTrue(self.kind.in_render.wait(5))
        self.runs.cancel('41')
        self.kind.hold.set()
        self.assert_cancelled(self.finish())
        self.assertEqual([name for name in (OUT, WORK, LENT, HANDED) if (folder / name).exists()], [])

    def test_a_failure_met_on_the_way_to_a_stop_is_still_a_cancel(self) -> None:
        self.worked_to_its_render()
        self.kind.fail_with = Failed('no-room')
        self.runs.cancel('41')
        self.kind.hold.set()
        self.assert_cancelled(self.finish())

    def test_a_stage_that_may_be_asked_again_is_not_waited_for(self) -> None:
        self.kind.refusals = [MAY_PASS]
        self.runs.accept(opening())
        self.runs.ask_step('41', 'fetch-info', waiting('41', 1), last=False)
        self.woken_at(1)
        self.runs.cancel('41')
        self.assert_cancelled(self.finish())

    def test_a_run_is_stopped_by_the_key_it_was_started_under(self) -> None:
        key = 'start-' + 'ab' * 16
        self.runs.accept({**opening('41'), 'input': {'start': key}})
        self.assertEqual(self.runs.cancel(key).id, '41')
        self.assertEqual(self.finish().status, 'cancelled')

    def test_a_run_in_line_ends_at_once_and_is_never_worked(self) -> None:
        self.worked_to_its_render()
        self.runs.accept(opening('42', stepped=False))
        self.assert_cancelled(self.runs.cancel('42'), '42')
        self.assert_cancelled(self.finish(), '42')
        self.runs.cancel('41')
        self.kind.hold.set()
        self.finish(2)
        self.runs.accept(opening('77', stepped=False))
        self.assertEqual((self.finish(3).id, self.finish(3).status), ('77', 'succeeded'), 'the line goes on')
        self.assertFalse(self.ended[0].started_at, 'it was never begun')
        self.assertEqual([run.id for run in self.ended], ['42', '41', '77'], 'each end is said once')
        self.assertEqual(self.service().recover(), 0, 'a restart finds nothing left to end')

    def test_only_a_run_that_can_still_stop_is_stopped(self) -> None:
        self.assertEqual(self.refused('404'), 'not-found')
        self.runs.accept(opening('77', stepped=False))
        self.assertEqual(self.finish().status, 'succeeded')
        self.assertEqual(self.refused('77'), 'ended')
        outside = self.home / '41'
        outside.mkdir()
        (outside / ENDED).touch()
        self.assertEqual(self.refused('../41'), 'not-found', 'a name that is no run’s is looked for nowhere')
        self.runs.accept(opening())
        first = self.runs.cancel('41')
        self.finish(2)
        self.assertIs(self.runs.cancel('41'), first, 'asked twice, it is answered twice')

    def test_a_restart_after_the_word_ends_the_run_as_cancelled(self) -> None:
        self.worked_to_its_render('77')
        self.runs.cancel('77')
        self.assertTrue(json.loads((self.home / 'runs' / '77' / 'run.json').read_text(encoding='utf-8'))['cancelled'])
        made = self.home / 'runs' / '77' / OUT
        made.mkdir(exist_ok=True)

        restarted = self.service()
        self.addCleanup(release, restarted, '77')
        self.assertEqual(restarted.recover(), 1)
        self.assert_cancelled(self.finish(), '77')
        self.assertFalse(made.exists())

    def test_a_file_still_coming_in_for_it_is_taken_no_more(self) -> None:
        self.worked_to_its_render()
        ended = self.runs.file_end_check('41')
        self.assertFalse(ended())
        self.runs.cancel('41')
        self.assertTrue(ended())


if __name__ == '__main__':
    unittest.main()
