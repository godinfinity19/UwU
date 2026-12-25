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
