"""watch.py on what an engine keeps in its own folder, against a made-up server: programs of our own stand where docker, curl
and systemctl would, and the mail is written down and not sent."""
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest

STACK = pathlib.Path(__file__).resolve().parent.parent
MB = 1024 ** 2


class EngineStores(unittest.TestCase):
    def setUp(self):
        self.room = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.room, True)
        self.store, self.mails = self.room / 'store', self.room / 'mails'
        (self.store / 'nested').mkdir(parents=True)
        shutil.copy(STACK / 'watch.py', self.room / 'watch.py')
        self.program('trouble.py', f'cat - >> "{self.mails}"; echo "== $1" >> "{self.mails}"')
        self.programs = self.room / 'programs'
        self.programs.mkdir()
        # it knows one engine, and where its folder lies
        self.program('programs/docker', f'case "$*" in "inspect engine --format"*Mounts*) echo "{self.store}" ;; *) exit 1 ;; esac')
        self.program('programs/curl', 'exit 1')
        self.program('programs/systemctl', 'exit 1')
        self.settings(WATCHED_STORES='engine', ENGINE_STORE_MOST_MB='5')

    def program(self, name, does):
        path = self.room / name
        path.write_text(f'#!/bin/sh\n{does}\n', encoding='utf-8')
        path.chmod(0o755)

    def settings(self, **given):
        (self.room / 'settings.env').write_text(''.join(f"{name}='{value}'\n" for name, value in given.items()), encoding='utf-8')

    def fill(self, name, megabytes):
        (self.store / name).write_bytes(os.urandom(megabytes * MB))

    def look(self, *asked):
        found = {**os.environ, 'PATH': f"{self.programs}:{os.environ['PATH']}", 'UWU_WATCH_STATE': str(self.room / 'kept' / 'state.json')}
        return subprocess.run(['python3', str(self.room / 'watch.py'), *asked], env=found, capture_output=True, text=True).stdout

    def line(self):
        return next((one for one in self.look('--say').splitlines() if 'its store' in one), None)

    def told(self):
        return self.mails.read_text(encoding='utf-8').count('engine, its store') if self.mails.exists() else 0

    def test_a_store_under_the_most_is_well(self):
        self.fill('database.sqlite', 2)
        self.assertEqual(self.line(), 'ok   engine, its store: 2 MB, and 5 MB is to be the most')

    def test_everything_in_the_folder_counts_and_nothing_of_it_goes(self):
        self.fill('database.sqlite', 3)
        self.fill('nested/file', 4)
        self.assertEqual(self.line(), 'BAD  engine, its store: 7 MB, and 5 MB is to be the most')
        self.assertEqual({path.name for path in self.store.rglob('*')}, {'database.sqlite', 'nested', 'file'})

    def test_the_most_is_a_gigabyte_unless_told(self):
        self.settings(WATCHED_STORES='engine')
        self.assertIn('and 1024 MB is to be the most', self.line())

    def test_one_mail_after_five_looks_and_no_second(self):
        self.fill('database.sqlite', 6)
        for _ in range(4):
            self.look()
        self.assertEqual(self.told(), 0)
        for _ in range(6):
            self.look()
        self.assertEqual(self.told(), 1)

    def test_an_engine_that_is_not_there_is_not_this_looks_word(self):
        self.settings(WATCHED_STORES='another')
        self.assertIsNone(self.line())

    def test_a_folder_that_cannot_be_read_is_a_broken_look_and_not_an_empty_store(self):
        shutil.rmtree(self.store)
        self.assertIsNone(self.line())
        self.assertIn('engine_stores broke with FileNotFoundError', self.look('--say'))

    def test_a_most_that_is_no_number_is_said(self):
        self.settings(WATCHED_STORES='engine', ENGINE_STORE_MOST_MB='much')
        self.assertIn('engine_stores broke with ValueError', self.look('--say'))


if __name__ == '__main__':
    unittest.main()
