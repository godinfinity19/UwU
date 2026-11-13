"""What the service says about a run's stages: the producer's half of the progress contract (ADR-098)."""

import json
import re
import unittest
from pathlib import Path

from uwu_media.kinds import KINDS
from uwu_media.progress import Plan, PlanError, Stage

CONTRACT = Path(__file__).resolve().parents[1] / 'stages.json'


class Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


def plan(clock: Clock) -> Plan:
    return Plan([Stage('fetch', 40), Stage('listen', 60), Stage('render', 100)], clock)


class ReportTest(unittest.TestCase):
    def test_a_report_is_the_whole_state_and_each_one_is_newer(self) -> None:
        clock = Clock()
        run = plan(clock)
        first = run.report()
        self.assertEqual(first, {'seq': 1, 'stages': [
            {'id': 'fetch', 'expected': 40, 'state': 'pending'},
            {'id': 'listen', 'expected': 60, 'state': 'pending'},
            {'id': 'render', 'expected': 100, 'state': 'pending'},
        ]})
        self.assertEqual(run.report()['seq'], 2)

    def test_a_running_stage_says_how_far_it_is_and_how_long_it_has_taken(self) -> None:
        clock = Clock()
        run = plan(clock)
        run.start('fetch')
        clock.now += 38
        run.done()
        run.start('listen')
        clock.now += 30
        run.at(0.5)
        self.assertEqual(run.report()['stages'], [
            {'id': 'fetch', 'expected': 40, 'state': 'done', 'elapsed': 38},
            {'id': 'listen', 'expected': 60, 'state': 'running', 'fraction': 0.5, 'elapsed': 30},
            {'id': 'render', 'expected': 100, 'state': 'pending'},
        ])

    def test_a_stage_that_cannot_measure_itself_says_only_its_time(self) -> None:
        clock = Clock()
        run = plan(clock)
        run.start('fetch')
        clock.now += 7
        self.assertEqual(run.report()['stages'][0], {'id': 'fetch', 'expected': 40, 'state': 'running', 'elapsed': 7})

    def test_a_stage_never_goes_back_and_never_passes_its_end(self) -> None:
        run = plan(Clock())
        run.start('fetch')
        run.at(0.6)
        run.at(0.4)
        self.assertEqual(run.report()['stages'][0]['fraction'], 0.6)
        run.at(7)
        self.assertEqual(run.report()['stages'][0]['fraction'], 1)

    def test_a_failed_stage_keeps_how_far_it_got_and_is_the_one_named(self) -> None:
        clock = Clock()
        run = plan(clock)
        run.start('fetch')
        run.at(0.25)
        clock.now += 9
        run.failed()
        self.assertEqual(run.report()['stages'][0], {'id': 'fetch', 'expected': 40, 'state': 'failed', 'fraction': 0.25, 'elapsed': 9})
        self.assertEqual(run.stopped_in(), 'fetch')

    def test_a_stage_working_through_items_says_which_one(self) -> None:
        run = Plan([Stage('render', 30, n=2, of=3)], Clock())
        self.assertEqual(run.report()['stages'][0], {'id': 'render', 'expected': 30, 'state': 'pending', 'n': 2, 'of': 3})

    def test_one_stage_runs_at_a_time_and_only_a_waiting_one_starts(self) -> None:
        run = plan(Clock())
        run.start('fetch')
        for wrong in ('listen', 'fetch', 'upscale'):
            with self.assertRaises(PlanError):
                run.start(wrong)

    def test_a_skipped_stage_is_said_as_skipped(self) -> None:
        run = plan(Clock())
        run.skip('listen')
        self.assertEqual(run.report()['stages'][1]['state'], 'skipped')

    def test_a_plan_refuses_names_the_control_plane_would_refuse(self) -> None:
        for stages in ([], [Stage('Fetch File', 1)], [Stage('fetch\n', 1)], [Stage('fetch', 1), Stage('fetch', 2)], [Stage('fetch', -1)], [Stage(f's{n}', 1) for n in range(41)]):
            with self.assertRaises(PlanError):
                Plan(stages, Clock())

    def test_a_run_picked_up_after_a_restart_goes_on_counting(self) -> None:
        cut = [Stage.cut_short(said) for said in (
            {'id': 'fetch', 'expected': 40, 'state': 'done', 'elapsed': 38},
            {'id': 'listen', 'expected': 60, 'state': 'running', 'fraction': 0.5, 'elapsed': 30},
        )]
        run = Plan(cut, Clock(), seq=17)
        report = run.report()
        self.assertEqual(report['seq'], 18)
        self.assertEqual(report['stages'][1], {'id': 'listen', 'expected': 60, 'state': 'failed', 'fraction': 0.5, 'elapsed': 30})
        self.assertEqual(run.stopped_in(), 'listen')


class ContractTest(unittest.TestCase):
    """`stages.json` is the list both sides read: the control plane names every stage in it (its own test)."""

    def test_every_kind_plans_exactly_the_stages_the_contract_lists_for_it(self) -> None:
        listed = json.loads(CONTRACT.read_text(encoding='utf-8'))
        self.assertEqual(set(listed), set(KINDS))
        for name, kind in KINDS.items():
            self.assertEqual([stage.id for stage in kind.plan({}, {})], listed[name])

    def test_every_listed_name_is_one_the_control_plane_accepts(self) -> None:
        # the control plane's pattern, matched whole as JavaScript matches it: Python's `$` would pass a final line break
        for names in json.loads(CONTRACT.read_text(encoding='utf-8')).values():
            for name in names:
                self.assertIsNotNone(re.fullmatch(r'[a-z][a-z0-9-]{0,31}', name), name)


if __name__ == '__main__':
    unittest.main()
