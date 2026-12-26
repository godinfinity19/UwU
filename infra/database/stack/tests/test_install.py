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


class FilesTheServicesReadAtTheirStart(unittest.TestCase):
    """What compose would make anew, asked of compose itself: a service's hash changing is what makes it."""

    def setUp(self):
        # one folder for both looks: compose names the mounted paths in full
        self.folder = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)
        for name in ('compose.yaml', 'lib.sh'):
            shutil.copy(STACK / name, self.folder / name)
        shutil.copytree(STACK / 'start', self.folder / 'start')
        (self.folder / 'settings.env').write_text('', encoding='utf-8')
        (self.folder / 'secrets.env').write_text(f'DOOR_KEY=k\nSOCKET_FOLDER={self.folder}/socket\n', encoding='utf-8')

    def hashes(self):
        said = subprocess.run(['bash', '-c', f'set -euo pipefail; . {self.folder}/lib.sh; load; compose config --hash db,gateway,rest'],
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(said.returncode, 0, said.stderr)
        return dict(line.split() for line in said.stdout.splitlines())

    def made_anew(self, changed):
        before = self.hashes()
        if changed:
            with open(self.folder / 'start' / changed, 'a', encoding='utf-8') as file:
                file.write('# one more line\n')
        after = self.hashes()
        return sorted(name for name in before if before[name] != after[name])

    def test_a_change_to_who_may_reach_the_database_makes_the_database_anew(self):
        for name in ('pg_hba.conf', 'pg_ident.conf'):
            self.assertEqual(self.made_anew(name), ['db'], name)

    def test_a_change_to_the_gateways_file_makes_the_gateway_anew(self):
        self.assertEqual(self.made_anew('Caddyfile'), ['gateway'])

    def test_an_install_that_changes_none_of_them_makes_nothing_anew(self):
        # another folder and the same files; the roles are read at the volume's first start alone
        self.assertEqual(self.made_anew(''), [])
        self.assertEqual(self.made_anew('99-roles.sql'), [])


if __name__ == '__main__':
    unittest.main()
