"""The n8n engines go along in every copy: python3 -m unittest discover -s tests (as root, with gpg; docker is a stand-in)."""
import json
import os
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import unittest

COPIES = pathlib.Path(__file__).resolve().parent.parent / 'copies.py'
DOCKER = r'''#!/bin/sh
case "$1 $2" in
  "exec test-db-1") printf 'the database' ;;
  "volume inspect") echo "$FAKE/volume" ;;
  "inspect one") printf '[{"Mounts":[{"Source":"%s/one","Destination":"/home/node/.n8n"}],"State":{"Running":true}}]' "$FAKE" ;;
  "inspect stopped") printf '[{"Mounts":[{"Source":"%s/stopped","Destination":"/home/node/.n8n"}],"State":{"Running":false}}]' "$FAKE" ;;
  *) echo "no such container" >&2; exit 1 ;;
esac
'''


# as n8n 2.47.3 lays them out under its own folder: in `storage`, or in `binaryData` where an older n8n left that one
OF_RUNS = ('storage/workflows/flow/executions/12/binary_data/sound', 'storage/workflows/flow/executions/temp/binary_data/piece',
           'binaryData/workflows/flow/executions/12/binary_data/sound')
# what an engine holds beside its database, and needs to come back whole
ITS_OWN = ('storage/chat-hub/sessions/1/messages/2/binary_data/attached', 'storage/workflows/flow/executions/12/execution_data/bundle.json',
           'nodes/package.json')


def engine(folder, workflows):
    for name in (*OF_RUNS, *ITS_OWN):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(name, encoding='utf-8')
    (folder / 'config').write_text('{"encryptionKey":"made-up"}', encoding='utf-8')
    (folder / 'config').chmod(0o600)
    at_work = sqlite3.connect(folder / 'database.sqlite')
    at_work.execute('pragma journal_mode=wal')
    for table in ('workflow_entity', 'credentials_entity', 'execution_entity'):
        at_work.execute(f'create table {table} (id integer primary key)')
    at_work.executemany('insert into workflow_entity values (?)', [(one,) for one in range(workflows)])
    at_work.commit()
    for one in (folder, *folder.rglob('*')):
        os.chown(one, 1000, 1000)
    return at_work


class EngineCopies(unittest.TestCase):
    def setUp(self):
        kept = tempfile.TemporaryDirectory()
        self.addCleanup(kept.cleanup)
        self.at = pathlib.Path(kept.name)
        (self.at / 'bin').mkdir()
        (self.at / 'volume').mkdir()
        (self.at / 'bin' / 'docker').write_text(DOCKER, encoding='utf-8')
        (self.at / 'bin' / 'docker').chmod(0o755)
        # held open, so that what was written last is in its journal and not yet in its file
        self.one = engine(self.at / 'one', 3)
        self.addCleanup(self.one.close)

    def copies(self, *asked, engines='one'):
        return subprocess.run([sys.executable, '-I', str(COPIES), *map(str, asked)], capture_output=True, text=True, env={
            'PATH': f"{self.at / 'bin'}:{os.environ['PATH']}", 'FAKE': str(self.at), 'UWU_STACK': 'test', 'UWU_COPIES': str(self.at / 'copies'),
            'BACKUP_KEY': 'made-up', 'COPIED_ENGINES': engines})

    def newest(self):
        return max((self.at / 'copies').iterdir())

    def laid(self, name):
        empty = self.at / f'laid-{name}'
        empty.mkdir()
        done = self.copies('engine', self.newest().name, name, empty)
        self.assertEqual(done.returncode, 0, done.stderr)
        return empty, done.stdout

    def test_an_engine_comes_back_as_it_was_with_its_key_and_its_owner(self):
        done = self.copies('take')
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)
        empty, told = self.laid('one')
        self.assertIn('3 workflows, 0 credentials, 0 runs', told)
        self.assertEqual(json.loads((empty / 'config').read_text(encoding='utf-8')), {'encryptionKey': 'made-up'})
        self.assertEqual([(empty / name).read_text(encoding='utf-8') for name in ITS_OWN], list(ITS_OWN))
        self.assertEqual({(one.stat().st_uid, one.stat().st_gid) for one in (empty, *empty.rglob('*'))}, {(1000, 1000)})
        self.assertEqual((empty / 'config').stat().st_mode & 0o777, 0o600)

    def test_the_whole_copy_holds_no_file_of_a_run(self):
        self.assertEqual(self.copies('take').returncode, 0)
        empty = self.laid('one')[0]
        self.assertEqual([name for name in OF_RUNS if (empty / name).exists()], [])

    def test_the_hourly_copy_holds_the_database_and_the_key_alone(self):
        # no bucket here: the push is refused once the copy is taken
        self.copies('hourly')
        empty = self.laid('one')[0]
        self.assertEqual(sorted(one.name for one in empty.iterdir()), ['config', 'database.sqlite'])

    def test_a_copy_holds_nothing_the_engine_has_deleted(self):
        # SQLite leaves a deleted row's bytes in the file, and n8n lets a run's record go by deleting its row. Ubuntu
        # builds it to wipe them, GitHub's machines included, so the engine's way is asked for by name.
        said = 'what a customer said'
        self.one.execute('pragma secure_delete = off')
        self.one.execute('create table execution_data (id integer primary key, data text)')
        self.one.executemany('insert into execution_data (data) values (?)', [(f'{said} ' * 2000,)] * 20)
        self.one.commit()
        self.one.execute('delete from execution_data')
        self.one.commit()
        self.one.execute('pragma wal_checkpoint(truncate)')
        self.assertIn(said.encode(), (self.at / 'one' / 'database.sqlite').read_bytes())
        self.copies('hourly')
        self.assertFalse(said.encode() in (self.laid('one')[0] / 'database.sqlite').read_bytes(), 'the copy still holds it')

    def test_an_engine_that_is_stopped_goes_along_too(self):
        engine(self.at / 'stopped', 2).close()
        self.assertEqual(self.copies('take', engines='one stopped').returncode, 0)
        self.assertIn('2 workflows', self.laid('stopped')[1])

    def test_one_that_is_gone_holds_neither_the_database_nor_the_other_back(self):
        done = self.copies('take', engines='gone one')
        self.assertEqual(done.returncode, 1)
        self.assertIn('gone is not in it', done.stdout)
        self.assertTrue((self.newest() / 'database.tar.gz.gpg').exists())
        self.assertIn('3 workflows', self.laid('one')[1])

    def test_one_whose_database_is_broken_is_told_of(self):
        self.one.close()
        (self.at / 'one' / 'database.sqlite').write_bytes(b'not a database at all' * 100)
        done = self.copies('take')
        self.assertEqual(done.returncode, 1)
        self.assertIn('one is not in it', done.stdout)

    def test_nothing_open_is_left_behind(self):
        self.copies('take')
        self.assertEqual([one.name for one in (self.at / 'copies').iterdir() if one.name.startswith('uwu-')], [])
        self.assertNotIn(b'made-up', b''.join(one.read_bytes() for one in self.newest().iterdir()))

    def test_it_is_laid_over_nothing(self):
        self.copies('take')
        done = self.copies('engine', self.newest().name, 'one', self.at / 'one')
        self.assertEqual(done.returncode, 1)
        self.assertIn('not an empty folder', done.stderr)

    def test_a_server_without_engines_is_copied_as_before(self):
        self.assertEqual(self.copies('take', engines='').returncode, 0)
        self.assertEqual(sorted(one.name for one in self.newest().iterdir()), ['SHA256SUMS', 'database.tar.gz.gpg', 'files.json.gpg', 'vault-key.tar.gpg'])


if __name__ == '__main__':
    unittest.main()
