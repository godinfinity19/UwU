import json
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from server import SITE, Server  # noqa: E402

AUTH = 'uwu-data-auth-1'


class OneMail(unittest.TestCase):
    def setUp(self):
        self.server = Server(self)

    def test_a_well_server_says_nothing(self):
        self.assertEqual(self.server.look(times=10)[0], 0)
        self.assertEqual(self.server.mails, [])

    def test_a_fault_is_told_on_the_fifth_look_and_once(self):
        self.server.containers[AUTH] = 'running unhealthy'
        self.server.look(times=4)
        self.assertEqual(self.server.mails, [])
        self.server.look(times=20)
        self.assertEqual([subject for subject, _ in self.server.mails], [f'Server: {AUTH} is down'])
        self.assertIn(f'{AUTH}: running unhealthy', self.server.mails[0][1])

    def test_what_stops_together_is_one_mail(self):
        del self.server.containers[AUTH]
        self.server.free = 1024 ** 3
        self.server.look(times=5)
        self.assertEqual([subject for subject, _ in self.server.mails], [f'Server: {AUTH} is down, and 1 more'])
        self.assertIn(f'{AUTH}: missing\ndisk: 1 GB free', self.server.mails[0][1])

    def test_it_is_a_new_fault_only_after_sixty_well_looks(self):
        for calm, mails in ((59, 1), (60, 2)):
            server = Server(self)
            server.memory_kb = 100_000
            server.look(times=5)
            server.memory_kb = 4_000_000
            server.look(times=calm)
            server.memory_kb = 100_000
            server.look(times=5)
            self.assertEqual(len(server.mails), mails, f'after {calm} well looks')

    def test_a_mail_that_did_not_go_is_tried_again(self):
        self.server.database, self.server.mail_works = '', False
        self.server.look(times=7)
        self.server.mail_works = True
        self.server.look()
        self.assertEqual([subject for subject, _ in self.server.mails], ['Server: database is down'])

    def test_what_cannot_be_looked_at_for_a_while_is_not_told_twice(self):
        self.server.database = 'f|99|100'
        self.server.look(times=5)
        self.server.database = ''
        self.server.look(times=5)
        self.server.database = 'f|99|100'
        self.server.look(times=5)
        self.assertEqual([subject for subject, _ in self.server.mails], ['Server: connections is down', 'Server: database is down'])

    def test_a_health_address_that_answers_something_else_does_not_stop_the_watch(self):
        for answer in ('[]', '7', '"ok"', 'null'):
            server = Server(self)
            server.answers[SITE] = answer
            server.look(times=5)
            self.assertEqual([subject for subject, _ in server.mails], [f'Server: {SITE} is down'], answer)

    def test_a_look_that_breaks_is_told_and_the_others_go_on(self):
        self.server.database = 'an answer nobody expected'
        self.server.containers[AUTH] = 'exited'
        self.server.look(times=5)
        self.assertEqual([subject for subject, _ in self.server.mails], [f'Server: {AUTH} is down, and 1 more'])
        self.assertIn('the watch: database broke with ValueError', self.server.mails[0][1])

    def test_a_look_that_breaks_again_after_an_hour_is_told_again(self):
        for answer, times in (('odd', 5), ('f|5|100', 60), ('odd', 5)):
            self.server.database = answer
            self.server.look(times=times)
        self.assertEqual([subject for subject, _ in self.server.mails], ['Server: the watch is down'] * 2)

    def test_a_media_service_that_does_not_answer_is_asked_once_an_hour(self):
        self.server.settings(WATCHED_KEPT='media')
        self.server.kept = ''
        self.server.look(times=10)
        self.assertEqual(sum('uwu_media.kept' in command for command in self.server.asked), 1)


class SaidAgain(unittest.TestCase):
    def setUp(self):
        self.server = Server(self)

    def a_day_later(self):
        kept = json.loads(self.server.state.read_text(encoding='utf-8'))
        kept = {name: [bad, calm, told and told - 86400] for name, (bad, calm, told) in kept.items()}
        self.server.state.write_text(json.dumps(kept), encoding='utf-8')
        self.server.look()

    def subjects(self):
        return [subject for subject, _ in self.server.mails]

    def test_a_copy_that_stays_old_is_said_again_every_day(self):
        self.server.age('nightly', 30)
        self.server.look(times=20)
        self.assertEqual(self.subjects(), ['Server: nightly copy is down'])
        self.assertIn('said again every day', self.server.mails[0][1])
        for days in (1, 2):
            self.a_day_later()
            self.server.look(times=20)
            self.assertEqual(self.subjects(), ['Server: nightly copy is down'] * (days + 1))

    def test_every_other_look_keeps_its_single_mail(self):
        self.server.containers[AUTH] = 'exited'
        self.server.look(times=5)
        for _ in range(3):
            self.a_day_later()
        self.assertEqual(self.subjects(), [f'Server: {AUTH} is down'])
        self.assertIn('This is the one mail about it.\n', self.server.mails[0][1])


class WhatIsLookedAt(unittest.TestCase):
    def setUp(self):
        self.server = Server(self)

    def bad(self):
        code, said = self.server.look(say=True)
        self.assertEqual(self.server.mails, [])
        found = [line.split('  ', 1)[1].split(':')[0] for line in said.splitlines() if line.startswith('BAD')]
        self.assertEqual(code, 1 if found else 0)
        return found

    def test_say_prints_every_line_and_keeps_nothing(self):
        self.assertEqual(self.bad(), [])
        self.assertFalse(self.server.state.exists())

    def test_the_database_that_reads_only_or_is_full(self):
        self.server.database = 't|80|100'
        self.assertEqual(self.bad(), ['database', 'connections'])

    def test_a_site_that_says_its_database_does_not_answer(self):
        self.server.answers[SITE] = '{"status": "ok", "databaseAnswers": false}'
        self.assertEqual(self.bad(), [SITE.split(':')[0]])

    def test_the_outer_name_must_be_shut_by_our_gateway(self):
        self.server.settings(OUTER_URL='https://door.example.com')
        self.server.answers['https://door.example.com/healthz'] = 'closed 403'
        self.assertEqual(self.bad(), [])
        self.server.answers['https://door.example.com/healthz'] = 'ok 200'
        self.assertEqual(self.bad(), ['outer name'])

    def test_an_old_copy_and_none_at_all(self):
        self.server.age('hourly', 2.6)
        (self.server.sent / 'nightly').unlink()
        self.assertEqual(self.bad(), ['hourly copy', 'nightly copy'])

    def test_kept_runs_past_their_ceiling(self):
        self.server.settings(WATCHED_KEPT='media')
        self.server.kept = 'ended runs: 9, kept 6.5 GB (shared files once), ceiling 5.0 GB'
        self.assertEqual(self.bad(), ['media, kept runs'])


if __name__ == '__main__':
    unittest.main()
