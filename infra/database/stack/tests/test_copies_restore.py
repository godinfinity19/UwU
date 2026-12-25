"""A copy laid onto a server with other passwords leaves every service able to sign in: as test_engine_copies.py (as root)."""
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

COPIES = pathlib.Path(__file__).resolve().parent.parent / 'copies.py'
# keeps what was asked of it, and plays a stack whose database takes anything and whose services answer as told
DOCKER = r'''#!/bin/sh
echo "$*" >> "$FAKE/asked"
case "$*" in
  "volume inspect "*) echo "$FAKE/volume/$3" ;;
  *pg_basebackup*) tar -C "$FAKE/volume/test_pg" -cf - . ;;
  *psql*) echo "STATEMENT: ALTER USER authenticator WITH PASSWORD 'the-word'" >&2; exit "${PASSWORDS_END:-0}" ;;
  "inspect "*) if [ "$2" = "$DOWN" ]; then echo starting; else echo healthy; fi ;;
esac
'''
OTHERS = 'test-auth-1 test-rest-1 test-storage-1'


class RestoredCopy(unittest.TestCase):
    def setUp(self):
        kept = tempfile.TemporaryDirectory()
        self.addCleanup(kept.cleanup)
        self.at = pathlib.Path(kept.name)
        for volume in ('test_pg', 'test_pg-custom', 'test_files'):
            (self.at / 'volume' / volume).mkdir(parents=True)
        (self.at / 'volume' / 'test_pg' / 'PG_VERSION').write_text('17\n', encoding='ascii')
        (self.at / 'bin').mkdir()
        (self.at / 'bin' / 'docker').write_text(DOCKER, encoding='utf-8')
        (self.at / 'bin' / 'docker').chmod(0o755)
        self.assertEqual(self.run_copies('take')[0], 0)
        # one taken in the same second as the copy restore takes of what it replaces would have its name
        next((self.at / 'copies').iterdir()).rename(self.at / 'copies' / '20200101T000000Z')
        (self.at / 'asked').unlink()

    def run_copies(self, *asked, **more):
        done = subprocess.run([sys.executable, '-I', str(COPIES), *asked], capture_output=True, text=True, timeout=30, env={
            'PATH': f"{self.at / 'bin'}:{os.environ['PATH']}", 'FAKE': str(self.at), 'UWU_STACK': 'test', 'UWU_UP_WAIT': '2',
            'UWU_COPIES': str(self.at / 'copies'), 'BACKUP_KEY': 'made-up', 'COPIED_ENGINES': '', **more})
        return done.returncode, done.stdout + done.stderr

    def restore(self, **more):
        code, said = self.run_copies('restore', '20200101T000000Z', '--replace', **more)
        return code, said, (self.at / 'asked').read_text(encoding='utf-8').splitlines()

    def test_the_services_passwords_are_set_over_the_socket_before_any_of_them_starts(self):
        code, said, asked = self.restore()
        self.assertEqual(code, 0, said)
        setting = next(line for line in asked if 'psql' in line)
        self.assertIn('-h /var/run/postgresql', setting)
        self.assertIn('-f /docker-entrypoint-initdb.d/init-scripts/99-roles.sql', setting)
        # the file turns statement logging off itself; told it is no first start, it leaves the database's own setting be
        self.assertIn('-v later=1', setting)
        self.assertLess(asked.index('start test-db-1'), asked.index(setting))
        self.assertLess(asked.index(setting), asked.index(f'start {OTHERS}'))
        self.assertIn('restored 20200101T000000Z', said)

    def test_a_password_the_database_does_not_take_starts_no_service_and_prints_no_statement(self):
        code, said, asked = self.restore(PASSWORDS_END='3')
        self.assertEqual(code, 1, said)
        self.assertIn('did not take the passwords', said)
        self.assertNotIn(f'start {OTHERS}', asked)
        self.assertNotIn('the-word', said)
        self.assertNotIn('restored ', said)

    def test_a_service_that_does_not_come_up_is_named_and_nothing_is_called_restored(self):
        code, said, _ = self.restore(DOWN='test-rest-1')
        self.assertEqual(code, 1, said)
        self.assertIn('test-rest-1 did not come up', said)
        self.assertNotIn('test-auth-1', said)
        self.assertNotIn('restored ', said)


if __name__ == '__main__':
    unittest.main()
