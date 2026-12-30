"""What the stack's own files tell a service, where a wrong or missing line would be found only on the server."""
import pathlib
import re
import unittest

STACK = pathlib.Path(__file__).resolve().parent.parent
COMPOSE = (STACK / 'compose.yaml').read_text(encoding='utf-8')


class SignInMails(unittest.TestCase):
    def test_the_hourly_ceiling_is_ours_and_stays_under_what_the_mailbox_allows(self):
        told = re.search(r'^      GOTRUE_RATE_LIMIT_EMAIL_SENT: "(\d+)"', COMPOSE, re.MULTILINE)
        self.assertIsNotNone(told, 'untold, the service stops at 30 mails an hour')
        self.assertEqual(int(told[1]), 40)


class SignInWithGoogle(unittest.TestCase):
    EXAMPLE = (STACK / 'settings.env.example').read_text(encoding='utf-8')

    def test_it_is_off_until_settings_switch_it_on_and_takes_the_client_id_from_them(self):
        self.assertIn('      GOTRUE_EXTERNAL_GOOGLE_ENABLED: ${GOOGLE_SIGN_IN:-false}\n', COMPOSE)
        self.assertIn('      GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID: ${GOOGLE_CLIENT_ID:-}\n', COMPOSE)
        self.assertIn('\nGOOGLE_SIGN_IN=false\n', self.EXAMPLE)
        self.assertIn('\nGOOGLE_CLIENT_ID=\n', self.EXAMPLE)


class NoPasswordInALog(unittest.TestCase):
    ROLES = (STACK / 'start' / '99-roles.sql').read_text(encoding='utf-8')
    INSTALL = (STACK / 'install.sh').read_text(encoding='utf-8')

    def test_the_services_passwords_are_set_with_statement_logging_off(self):
        self.assertLess(self.ROLES.index('\nset log_statement = none;\n'), self.ROLES.index('ALTER USER'))

    def test_the_images_own_start_writes_the_superusers_with_it_off_and_only_the_first_start_does_that(self):
        self.assertIn('\\if :{?later}\n\\else\nalter database postgres set log_statement = none;\n\\endif\n', self.ROLES)

    def test_install_turns_it_on_again_before_any_service_starts(self):
        alone, on_again = self.INSTALL.index('\nup db ||'), self.INSTALL.index('alter database postgres reset log_statement')
        self.assertLess(alone, on_again)
        self.assertLess(on_again, self.INSTALL.index('\nup ||'))


class WhoReachesTheDatabase(unittest.TestCase):
    RULES = (STACK / 'start' / 'pg_hba.conf').read_text(encoding='utf-8').splitlines()
    HOSTS = [line.split()[3:] for line in RULES if line.startswith('host')]

    def test_who_comes_through_the_socket_laid_outside_has_a_password(self):
        # the first line that fits decides, and `all` is let in on its word inside the container alone
        rules = [line.split()[2:4] for line in self.RULES if line.startswith('local all ')]
        before_all = rules[:[who for who, _ in rules].index('all')]
        self.assertEqual([who for who, how in before_all if how == 'scram-sha-256'], ['uwu_ops', 'uwu_provider'])

    def test_its_neighbours_get_in_by_password_whatever_range_docker_gave_their_network(self):
        # its first networks lie in 172.16.0.0/12, and once those are taken the next ones in 192.168.0.0/16
        self.assertEqual([rule for rule in self.HOSTS if rule[1] != 'trust'], [['samenet', 'scram-sha-256']])

    def test_nobody_gets_in_without_one_from_outside_its_own_container(self):
        self.assertEqual([where for where, how in self.HOSTS if how == 'trust'], ['127.0.0.1/32', '::1/128'])


class DoorsWithoutAKey(unittest.TestCase):
    CADDY = (STACK / 'start' / 'Caddyfile').read_text(encoding='utf-8')

    def test_they_listen_on_the_inside_alone(self):
        for port in (8000, 8002):
            block = re.search(rf'^:{port} \{{\n(.*?)^\}}', self.CADDY, re.MULTILINE | re.DOTALL)[1]
            self.assertIn('\tbind uwu-data-inside 127.0.0.1\n', block, port)

    def test_the_name_they_listen_on_is_of_the_data_network_alone(self):
        self.assertEqual(COMPOSE.count('uwu-data-inside'), 1)
        self.assertIn('networks: {data: {aliases: [uwu-data-inside]}, door: {aliases: [uwu-data-gateway]}}', COMPOSE)


if __name__ == '__main__':
    unittest.main()
