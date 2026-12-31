import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import termios
import unittest
import urllib.error
import urllib.parse
import urllib.request
from unittest import mock

DEPLOY = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(DEPLOY.parents[2] / 'infra/database/stack/tests'))
from server import run_script  # noqa: E402

SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
API = 'https://api.contabo.com'
READER, ORDERER = 'reader@company.example', 'orderer@company.example'
SECRETS = ('client-s3cret', 'reader-p4ss-made-long', 'orderer-p4ss-made-long')
TYPED = ['client', SECRETS[0], READER, SECRETS[1], ORDERER, SECRETS[2]]
SHOWS = termios.ECHO | termios.ICANON


def refused(number):
    return urllib.error.HTTPError(SIGN_IN, number, 'no', {}, None)


class SealUsers(unittest.TestCase):
    """seal-users.py whole, with a stand-in for the terminal, the provider and systemd-creds."""

    def setUp(self):
        self.folder = pathlib.Path(tempfile.mkdtemp()) / 'credstore.encrypted'
        self.addCleanup(shutil.rmtree, self.folder.parent)
        self.typed, self.shown, self.sent, self.root = list(TYPED), [], [], 0
        self.terminal = [0, 0, 0, SHOWS, 0, 0, []]
        self.answers = {}
        # what each may read there: the reader the servers alone, the orderer nothing
        self.may = {(READER, '/v1/compute/instances')}
        self.cannot_seal = None

    def answer(self, _):
        self.shown.append(bool(self.terminal[3] & termios.ECHO))
        letters = self.typed.pop(0)
        if isinstance(letters, BaseException):
            raise letters
        return letters

    def set_terminal(self, _, when, how):
        self.assertEqual(when, termios.TCSAFLUSH)
        self.terminal = list(how)

    def open(self, _, request, **how):
        self.assertIn('timeout', how)
        form = dict(urllib.parse.parse_qsl((request.data or b'').decode()))
        self.sent.append((request.full_url, form))
        if request.full_url == SIGN_IN:
            answer = self.answers.get(form['username'], json.dumps({'access_token': form['username']}).encode())
        else:
            who = request.get_header('Authorization').removeprefix('Bearer ')
            path = urllib.parse.urlsplit(request.full_url).path
            answer = self.answers.get((who, path), b'{}' if (who, path) in self.may else refused(403))
        if isinstance(answer, Exception):
            raise answer
        given = io.BytesIO(answer)
        given.status = 200
        return given

    def encrypt(self, command, *, input, check, timeout):
        self.assertEqual(command[:2], ['/usr/bin/systemd-creds', 'encrypt'])
        self.assertFalse(any(secret in ' '.join(command) for secret in SECRETS))
        name = re.fullmatch('--name=(.+)', command[2])[1]
        if name == self.cannot_seal:
            raise subprocess.CalledProcessError(1, command)
        pathlib.Path(command[4]).write_bytes(b'sealed as ' + name.encode() + b'\n' + input)

    def seal(self):
        script = self.folder.parent / 'seal-users.py'
        whole = (DEPLOY / 'seal-users.py').read_text(encoding='utf-8')
        script.write_text(whole.replace('/etc/credstore.encrypted', str(self.folder)), encoding='utf-8')
        with mock.patch('builtins.input', self.answer), \
                mock.patch.object(termios, 'tcgetattr', lambda _: list(self.terminal)), \
                mock.patch.object(termios, 'tcsetattr', self.set_terminal), \
                mock.patch.object(urllib.request.OpenerDirector, 'open', lambda *a, **how: self.open(*a, **how)), \
                mock.patch.object(subprocess, 'run', self.encrypt), \
                mock.patch.object(os, 'geteuid', lambda: self.root):
            left, said = run_script(script, [])
        for secret in SECRETS:
            self.assertNotIn(secret, f'{left} {said}')
        self.assertEqual(self.terminal[3], SHOWS)
        return left

    def sealed(self):
        if not self.folder.exists():
            return {}
        return {file.name: file.read_bytes().split(b'\n', 1) for file in self.folder.iterdir()}

    def test_each_user_is_sealed_under_its_own_name_as_the_gateway_reads_it(self):
        self.assertEqual(self.seal(), 0)
        client = {'clientId': 'client', 'clientSecret': SECRETS[0]}
        users = {'contabo-reader': {**client, 'user': READER, 'password': SECRETS[1]},
                 'contabo-orderer': {**client, 'user': ORDERER, 'password': SECRETS[2]}}
        self.assertEqual({name: (head, json.loads(body)) for name, (head, body) in self.sealed().items()},
                         {name: (b'sealed as ' + name.encode(), user) for name, user in users.items()})
        self.assertEqual(self.folder.stat().st_mode & 0o777, 0o700)

    def test_nothing_typed_is_shown_whatever_the_question(self):
        self.seal()
        self.assertEqual(self.shown, [False] * len(TYPED))

    def test_where_there_is_no_terminal_nothing_is_asked(self):
        done = subprocess.run([sys.executable, '-I', DEPLOY / 'seal-users.py'], input='client\n', capture_output=True,
                              text=True, timeout=30)
        self.assertEqual((done.returncode, done.stdout), (1, ''))
        self.assertIn('no terminal', done.stderr)

    def test_both_sign_in_at_the_provider_before_anything_is_sealed(self):
        self.answers[ORDERER] = refused(401)
        self.assertIn('did not let the user that orders in (401)', self.seal())
        self.assertEqual([form['username'] for url, form in self.sent if url == SIGN_IN], [READER, ORDERER])
        self.assertEqual(self.sealed(), {})

    def test_a_sign_in_that_may_do_more_or_less_than_its_user_is_never_sealed(self):
        servers, users = '/v1/compute/instances', '/v1/users'
        whole = {(who, path) for who in (READER, ORDERER) for path in (servers, users)}
        for what, may in {'the owner typed for both': whole,
                          'the owner typed for the orderer': {(READER, servers), (ORDERER, servers), (ORDERER, users)},
                          'the two the wrong way round': {(ORDERER, servers)},
                          'an orderer who reads the servers': {(READER, servers), (ORDERER, servers)},
                          'a reader who sees the users': {(READER, servers), (READER, users)},
                          'a reader who sees nothing': set()}.items():
            with self.subTest(what):
                self.typed, self.may = list(TYPED), may
                self.assertIn('Nothing was sealed', self.seal())
                self.assertEqual(self.sealed(), {})

    def test_no_answer_about_what_a_user_may_do_seals_nothing(self):
        for answer in (refused(500), refused(404), refused(302), urllib.error.URLError('down'), TimeoutError()):
            with self.subTest(answer=answer):
                self.typed, self.answers = list(TYPED), {(ORDERER, '/v1/users'): answer}
                self.assertIn('Nothing was sealed', self.seal())
                self.assertEqual(self.sealed(), {})

    def test_a_sealing_that_fails_leaves_both_as_they_were(self):
        self.seal()
        before = self.sealed()
        self.typed = [*TYPED[:3], 'another-p4ss-made-long', *TYPED[4:]]
        self.cannot_seal = 'contabo-orderer'
        self.assertIn('as it was', self.seal())
        self.assertEqual(self.sealed(), before)

    def test_a_short_password_is_refused_before_the_provider_is_asked(self):
        self.typed[5] = 'fifteen-letters'
        self.assertIn('shorter than 16', self.seal())
        self.assertEqual(self.sent, [])

    def test_what_is_no_letter_is_refused_without_repeating_it(self):
        self.typed[3] = SECRETS[1] + '\udcff'
        self.assertIn('no letter', self.seal())
        self.assertEqual(self.sent, [])

    def test_whoever_stops_it_at_a_question_is_told_that_nothing_was_sealed(self):
        for stop in (KeyboardInterrupt(), EOFError()):
            with self.subTest(stop=stop):
                self.typed = [*TYPED[:3], stop]
                self.assertIn('Nothing was sealed', self.seal())

    def test_an_answer_that_is_no_sign_in_seals_nothing(self):
        for answer in (b'<html>', b'{}', urllib.error.URLError('down'), TimeoutError()):
            with self.subTest(answer=answer):
                self.typed, self.answers[READER] = list(TYPED), answer
                self.assertIn('Nothing was sealed', self.seal())
                self.assertEqual(self.sealed(), {})

    def test_a_password_is_never_sent_on_to_another_address(self):
        handler = next(kind for kind in self.kinds() if issubclass(kind, urllib.request.HTTPRedirectHandler))
        moved = handler().redirect_request(urllib.request.Request(SIGN_IN), None, 307, 'moved', {}, 'https://elsewhere.example')
        self.assertIsNone(moved)

    def kinds(self):
        kinds = []
        real = urllib.request.build_opener
        with mock.patch.object(urllib.request, 'build_opener', lambda *given: kinds.extend(given) or real(*given)):
            self.seal()
        return kinds

    def test_the_same_address_twice_is_refused_before_the_provider_is_asked(self):
        self.typed[4] = 'Reader@company.example'
        self.assertIn('two different addresses', self.seal())
        self.assertEqual(self.sent, [])

    def test_nothing_typed_or_nobody_but_root_seals_nothing(self):
        self.typed[3] = ' '
        self.assertIn('Nothing was typed', self.seal())
        self.typed, self.root = list(TYPED), 1000
        self.assertIn('Only Root', self.seal())
        self.assertEqual((self.sent, self.sealed()), ([], {}))


if __name__ == '__main__':
    unittest.main()
