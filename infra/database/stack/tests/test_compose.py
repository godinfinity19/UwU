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


if __name__ == '__main__':
    unittest.main()
