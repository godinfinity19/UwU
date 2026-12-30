"""What install.sh refuses before it has changed anything, and who reaches the database's socket after it: run for real,
with a docker that only answers what it is asked."""
import grp
import os
import pathlib
import pwd
import shutil
import socket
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


@unittest.skipUnless(os.geteuid() == 0, 'it makes users of the machine and speaks as them: root alone does')
class WhoReachesTheDatabasesSocket(unittest.TestCase):
    """Root and the group made for it. A user of the machine with both numbers of the database's own is told of."""

    ITS_OWN_NUMBER = 4100
    ANOTHER = 4200
    GROUP = 'uwu-data-socket'

    def setUp(self):
        self.folder = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)
        self.folder.chmod(0o755)
        self.address = self.folder / 'socket'
        for name in ('install.sh', 'lib.sh', 'compose.yaml'):
            shutil.copy(STACK / name, self.folder / name)
        for name in ('start', 'mail'):
            shutil.copytree(STACK / name, self.folder / name)
        (self.folder / 'settings.env').write_text(f'SOCKET_FOLDER={self.address}\n', encoding='utf-8')
        self.the_database_runs_as(self.ITS_OWN_NUMBER, self.ITS_OWN_NUMBER)
        if self.GROUP not in (one.gr_name for one in grp.getgrall()):
            self.addCleanup(subprocess.run, ['groupdel', self.GROUP], check=True)

    def the_database_runs_as(self, user, group):
        docker = self.folder / 'docker'
        docker.write_text('#!/bin/sh\ncase "$*" in *"--entrypoint getent "*" passwd postgres") '
                          f'echo postgres:x:{user}:{group}:its own:/var/lib/postgresql:/bin/bash ;; esac\n', encoding='utf-8')
        docker.chmod(0o755)

    def install(self):
        """What the installer said beside its work, which it finished."""
        env = {'PATH': f'{self.folder}:{os.environ["PATH"]}', 'SUPPORT_MAIL_PASSWORD': 'p'}
        said = subprocess.run(['bash', str(self.folder / 'install.sh')], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(said.returncode, 0, said.stderr)
        return said.stderr

    def listen(self):
        """As the database does: under its own number, standing in the folder compose hands its container."""
        compose = (self.folder / 'compose.yaml').read_text(encoding='utf-8')
        laid = next(line for line in compose.splitlines() if ':/outside' in line).strip(' -').split(':/outside')[0]
        says = ("import os, socket, sys; os.umask(0); s = socket.socket(socket.AF_UNIX); s.bind('.s.PGSQL.5432'); s.listen(); "
                "print(1, flush=True); sys.stdin.read()")
        database = subprocess.Popen(['python3', '-I', '-c', says], cwd=laid.replace('${SOCKET_FOLDER}', str(self.address)),
                                    user=self.ITS_OWN_NUMBER, group=self.ITS_OWN_NUMBER, extra_groups=[],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(database.communicate)
        self.assertEqual(database.stdout.readline(), b'1\n')

    def reaches(self, number, groups=()):
        """Whether a program of this number comes to the database by the address its settings name."""
        asks = f"import socket; socket.socket(socket.AF_UNIX).connect({str(self.address / '.s.PGSQL.5432')!r})"
        said = subprocess.run(['python3', '-I', '-c', asks], user=number, group=number, extra_groups=list(groups),
                              capture_output=True, text=True, timeout=60)
        self.assertTrue(said.returncode == 0 or 'PermissionError' in said.stderr, said.stderr)
        return said.returncode == 0

    def test_only_the_group_made_for_it_reaches_it_and_another_program_does_not(self):
        self.install()
        self.listen()
        group = grp.getgrnam(self.GROUP).gr_gid
        self.assertTrue(self.reaches(self.ANOTHER, [group]))
        self.assertFalse(self.reaches(self.ANOTHER))
        self.assertFalse(self.reaches(self.ITS_OWN_NUMBER))

    def test_a_socket_from_before_leaves_its_place_and_the_address_stays(self):
        self.address.mkdir(mode=0o755)
        os.chown(self.address, self.ITS_OWN_NUMBER, self.ITS_OWN_NUMBER)
        with socket.socket(socket.AF_UNIX) as before:
            before.bind(str(self.address / '.s.PGSQL.5432'))
        for _ in range(2):  # and an install after it changes nothing of this
            self.install()
        self.listen()
        self.assertTrue(self.reaches(self.ANOTHER, [grp.getgrnam(self.GROUP).gr_gid]))
        self.assertFalse(self.reaches(self.ITS_OWN_NUMBER))

    def test_a_user_of_the_machine_with_both_of_the_databases_numbers_is_told_of_by_name(self):
        nobody = pwd.getpwnam('nobody')
        for user, group, told in ((nobody.pw_uid, nobody.pw_gid, True), (nobody.pw_uid, self.ANOTHER, False),
                                  (self.ANOTHER, nobody.pw_gid, False)):
            with self.subTest(user=user, group=group):
                self.the_database_runs_as(user, group)
                self.assertEqual('warning: nobody ' in self.install(), told)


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
