import getpass
import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
import urllib.request
from unittest import mock

DEPLOY = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(DEPLOY.parents[2] / 'infra/database/stack/tests'))
from server import run_script  # noqa: E402

SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
TYPED = ['client', 'client-s3cret', 'reader@company.example', 'reader-p4ss', 'orderer@company.example', 'orderer-p4ss']
SECRETS = ('client-s3cret', 'reader-p4ss', 'orderer-p4ss')


class SealUsers(unittest.TestCase):
    """seal-users.py whole, with a stand-in for the terminal, the provider and systemd-creds."""

    def setUp(self):
        self.folder = pathlib.Path(tempfile.mkdtemp()) / 'credstore.encrypted'
        self.addCleanup(shutil.rmtree, self.folder.parent)
        self.typed, self.hidden, self.sent, self.root = list(TYPED), [], [], 0
        self.answers = {}

    def hide(self, prompt):
        self.hidden.append(prompt)
        return self.typed.pop(0)

    def open(self, _, request, **how):
        form = dict(urllib.parse.parse_qsl(request.data.decode()))
        self.sent.append((request.full_url, form))
        answer = self.answers.get(form['username'], b'{"access_token": "a token"}')
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(answer)

    def encrypt(self, command, *, input, check, timeout):
        self.assertEqual(command[:2], ['/usr/bin/systemd-creds', 'encrypt'])
        self.assertFalse(any(secret in ' '.join(command) for secret in SECRETS))
        name = re.fullmatch('--name=(.+)', command[2])[1]
        pathlib.Path(command[4]).write_bytes(b'sealed as ' + name.encode() + b'\n' + input)

    def seal(self):
        script = self.folder.parent / 'seal-users.py'
        whole = (DEPLOY / 'seal-users.py').read_text(encoding='utf-8')
        script.write_text(whole.replace('/etc/credstore.encrypted', str(self.folder)), encoding='utf-8')
        with mock.patch.object(getpass, 'getpass', self.hide), \
                mock.patch('builtins.input', lambda _: self.typed.pop(0)), \
                mock.patch.object(urllib.request.OpenerDirector, 'open', lambda *a, **how: self.open(*a, **how)), \
                mock.patch.object(subprocess, 'run', self.encrypt), \
                mock.patch.object(os, 'geteuid', lambda: self.root):
            left, said = run_script(script, [])
        for secret in SECRETS:
            self.assertNotIn(secret, f'{left} {said}')
        return left

    def sealed(self):
        if not self.folder.exists():
            return {}
        return {file.name: file.read_bytes().split(b'\n', 1) for file in self.folder.iterdir()}

    def test_each_user_is_sealed_under_its_own_name_as_the_gateway_reads_it(self):
        self.assertEqual(self.seal(), 0)
        client = {'clientId': 'client', 'clientSecret': 'client-s3cret'}
        users = {'contabo-reader': {**client, 'user': 'reader@company.example', 'password': 'reader-p4ss'},
                 'contabo-orderer': {**client, 'user': 'orderer@company.example', 'password': 'orderer-p4ss'}}
        self.assertEqual({name: (head, json.loads(body)) for name, (head, body) in self.sealed().items()},
                         {name: (b'sealed as ' + name.encode(), user) for name, user in users.items()})
        self.assertEqual(self.folder.stat().st_mode & 0o777, 0o700)

    def test_every_secret_is_typed_unseen(self):
        self.seal()
        self.assertEqual(len(self.hidden), len(SECRETS))

    def test_both_sign_in_at_the_provider_before_anything_is_sealed(self):
        self.answers['orderer@company.example'] = urllib.error.HTTPError(SIGN_IN, 401, 'no', {}, None)
        self.assertIn('the user that orders', self.seal())
        self.assertEqual([(url, form['username']) for url, form in self.sent],
                         [(SIGN_IN, 'reader@company.example'), (SIGN_IN, 'orderer@company.example')])
        self.assertEqual(self.sealed(), {})

    def test_an_answer_that_is_no_sign_in_seals_nothing(self):
        for answer in (b'<html>', b'{}', urllib.error.URLError('down'), TimeoutError()):
            with self.subTest(answer=answer):
                self.typed, self.answers['reader@company.example'] = list(TYPED), answer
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
