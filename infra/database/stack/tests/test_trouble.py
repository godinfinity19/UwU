import pathlib
import shutil
import smtplib
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from server import STACK, run_script  # noqa: E402


class Trouble(unittest.TestCase):
    def setUp(self):
        self.home = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home)
        shutil.copy(STACK / 'trouble.py', self.home)
        self.settings('MAIL_HOST=mail.example.com\nMAIL_USER=box@example.com\n')

    def settings(self, text):
        (self.home / 'settings.env').write_text(text, encoding='utf-8')

    def send(self, *argv, stdin='what stopped\n'):
        password = subprocess.CompletedProcess([], 0, 'made-up', '')
        with mock.patch.object(subprocess, 'run', return_value=password), mock.patch.object(smtplib, 'SMTP_SSL') as post:
            code, said = run_script(self.home / 'trouble.py', list(argv), stdin)
        return code, said, post

    def test_one_mail_from_the_box_to_itself(self):
        code, said, post = self.send('Server: disk is down')
        letter = post.return_value.__enter__.return_value.send_message.call_args[0][0]
        self.assertEqual((letter['Subject'], letter['From'], letter['To']), ('Server: disk is down', 'box@example.com', 'box@example.com'))
        self.assertEqual(letter.get_content(), 'what stopped\n')
        self.assertEqual((code, said, post.call_args.kwargs['timeout']), (0, 'told box@example.com\n', 30))

    def test_the_text_is_cut(self):
        post = self.send('long', stdin='x' * 30000)[2]
        letter = post.return_value.__enter__.return_value.send_message.call_args[0][0]
        self.assertEqual(len(letter.get_content().strip()), 20000)

    def test_the_alert_host_goes_first(self):
        self.settings('ALERT_HOST=alerts.example.com\nMAIL_HOST=mail.example.com\nMAIL_USER=box@example.com\n')
        self.assertEqual(self.send('s')[2].call_args[0], ('alerts.example.com', 465))

    def test_without_a_mail_host_it_fails_and_says_so(self):
        self.settings('MAIL_HOST=\nMAIL_USER=box@example.com\n')
        code, _, post = self.send('s')
        self.assertEqual(code, 'no mail host in the settings: nobody was told')
        post.assert_not_called()

    def test_a_subject_it_will_not_send(self):
        for argv in ((), ('',), ('x' * 151,), ('two\nlines',), ('one', 'two')):
            code, _, post = self.send(*argv)
            self.assertTrue(code, argv)
            post.assert_not_called()


if __name__ == '__main__':
    unittest.main()
