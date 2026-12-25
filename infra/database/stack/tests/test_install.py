"""What install.sh refuses before it has changed anything, run for real with a docker that only writes down what it is asked."""
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest

STACK = pathlib.Path(__file__).resolve().parent.parent
CLIENT = 'the-client-id.apps.example'


class SignInWithGoogle(unittest.TestCase):
    def install(self, settings):
        folder = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        for name in ('install.sh', 'lib.sh'):
            shutil.copy(STACK / name, folder / name)
        (folder / 'settings.env').write_text(settings, encoding='utf-8')
        docker = folder / 'docker'
        docker.write_text(f'#!/bin/sh\necho "$*" >> {folder}/asked\nexit 1\n', encoding='utf-8')
        docker.chmod(0o755)
        env = {'PATH': f'{folder}:{os.environ["PATH"]}'}
        said = subprocess.run(['bash', str(folder / 'install.sh')], env=env, capture_output=True, text=True, timeout=60)
        return folder, said

    def refused(self, settings, named):
        folder, said = self.install(settings)
        self.assertEqual(said.returncode, 2, said.stderr)
        for name in named:
            self.assertIn(name, said.stderr)
        self.assertEqual(sorted(one.name for one in folder.iterdir()), ['docker', 'install.sh', 'lib.sh', 'settings.env'])
        return said.stdout + said.stderr

    def test_the_button_is_refused_with_no_client_id_to_sign_in_with(self):
        for settings in ('GOOGLE_SIGN_IN=true\n', 'GOOGLE_SIGN_IN=true\nGOOGLE_CLIENT_ID=\n'):
            self.refused(settings, ['GOOGLE_SIGN_IN', 'GOOGLE_CLIENT_ID'])

    def test_a_word_that_is_no_truth_is_refused_and_not_repeated(self):
        for word in ('yes', 'True', '1', "'true '"):
            said = self.refused(f'GOOGLE_SIGN_IN={word}\nGOOGLE_CLIENT_ID={CLIENT}\n', ['GOOGLE_SIGN_IN'])
            self.assertNotIn(CLIENT, said)
        self.assertNotIn('yes', self.refused('GOOGLE_SIGN_IN=yes\n', ['GOOGLE_SIGN_IN']))

    def test_on_with_a_client_id_off_and_unsaid_all_go_on(self):
        for settings in (f'GOOGLE_SIGN_IN=true\nGOOGLE_CLIENT_ID={CLIENT}\n', 'GOOGLE_SIGN_IN=false\n', '# nothing said\n', 'GOOGLE_SIGN_IN=\n'):
            folder, said = self.install(settings)
            self.assertTrue((folder / 'secrets.env').exists(), f'{settings!r}: {said.stderr}')


if __name__ == '__main__':
    unittest.main()
