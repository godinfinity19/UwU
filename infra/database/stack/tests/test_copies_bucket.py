"""The bucket refusing, and files the product removes while they are copied: as test_engine_copies.py (as root)."""
import importlib.util
import os
import pathlib
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

COPIES = pathlib.Path(__file__).resolve().parent.parent / 'copies.py'
DOCKER = r'''#!/bin/sh
echo "$*" >> "$FAKE/asked"
case "$*" in
  "volume inspect "*) echo "$FAKE/volume/$3" ;;
  *pg_basebackup*) tar -C "$FAKE/volume/test_pg" -cf - . ;;
  *psql*) echo 'rows public.notes 1 abc' ;;
  "run -d "*) eval "$AS_IT_STANDS_UP" ;;
  "inspect "*) echo healthy ;;
esac
'''
# a bucket that is a folder: takes, gives and lists what curl is asked for
CURL = r'''#!/usr/bin/python3 -I
import os, pathlib, sys, urllib.parse
asked, url = sys.argv[1:], urllib.parse.urlsplit(sys.argv[-1])
fake = pathlib.Path(os.environ['FAKE'])
bucket, into = fake / 'bucket', pathlib.Path(asked[asked.index('-o') + 1])
if os.environ.get('REFUSES'):
    sys.exit(print('403', end=''))
if '-T' in asked:
    if (gone := fake / 'removed-as-it-uploads').exists():
        pathlib.Path(gone.read_text()).unlink(missing_ok=True)
    target = bucket / url.path.strip('/')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(pathlib.Path(asked[asked.index('-T') + 1]).read_bytes())
    into.write_bytes(b'')
elif prefix := urllib.parse.parse_qs(url.query).get('prefix'):
    names = sorted(str(one.relative_to(bucket)) for one in bucket.rglob('*') if one.is_file())
    into.write_text('<r>%s</r>' % ''.join(f'<Contents><Key>{name}</Key></Contents>' for name in names if name.startswith(prefix[0])))
else:
    into.write_bytes((bucket / url.path.strip('/')).read_bytes())
print('200', end='')
'''
OLD = ('20200101T000000Z', '20200102T000000Z', '20200103T000000Z')


class Copies(unittest.TestCase):
    def setUp(self):
        kept = tempfile.TemporaryDirectory()
        self.addCleanup(kept.cleanup)
        self.at = pathlib.Path(kept.name)
        self.copies, self.files = self.at / 'copies', self.at / 'volume' / 'test_files'
        for volume in ('test_pg', 'test_pg-custom', 'test_files'):
            (self.at / 'volume' / volume).mkdir(parents=True)
        (self.at / 'bin').mkdir()
        for name, text in (('docker', DOCKER), ('curl', CURL)):
            (self.at / 'bin' / name).write_text(text, encoding='utf-8')
            (self.at / 'bin' / name).chmod(0o755)
        for name in ('one', 'two'):
            (self.files / name).write_text(f'the file {name}', encoding='utf-8')

    def environment(self, **more):
        return {'PATH': f"{self.at / 'bin'}:{os.environ['PATH']}", 'FAKE': str(self.at), 'UWU_STACK': 'test', 'UWU_COPIES': str(self.copies),
                'BACKUP_KEY': 'made-up', 'COPIED_ENGINES': '', 'COPIES_URL': 'https://bucket.invalid', 'R2_ACCESS_KEY_ID': 'a',
                'R2_SECRET_ACCESS_KEY': 'b', 'AS_IT_STANDS_UP': 'true', 'UWU_SENT': str(self.at / 'sent'), **more}

    def run_copies(self, *asked, **more):
        done = subprocess.run([sys.executable, '-I', str(COPIES), *asked], capture_output=True, text=True, timeout=60, env=self.environment(**more))
        return done.returncode, done.stdout + done.stderr

    def taken(self):
        return sorted(one.name for one in self.copies.iterdir())

    def older(self):
        for name in OLD:
            (self.copies / name).mkdir(parents=True)
            (self.copies / name / 'SHA256SUMS').touch()


class RefusingBucket(Copies):
    def test_the_hourly_copy_leaves_no_more_on_the_disk_than_a_well_one(self):
        self.older()
        code, said = self.run_copies('hourly', REFUSES='1')
        self.assertEqual(code, 1, said)
        self.assertEqual(self.taken()[:2], list(OLD[1:]))
        self.assertEqual(len(self.taken()), 3)


class RemovedWhileCopied(Copies):
    def restorable(self, kind):
        """The copy as the bucket holds it, brought to a machine that never had it."""
        name = next((self.at / 'bucket' / kind).iterdir()).name
        for part in (self.copies / name).iterdir():
            part.unlink()
        return name, *self.run_copies('bring', name)

    def test_before_it_is_listed_to_the_end_it_is_passed_over_and_said(self):
        spec = importlib.util.spec_from_file_location('copies_in_process', COPIES)
        copies = importlib.util.module_from_spec(spec)
        with mock.patch.dict(os.environ, {'UWU_STACK': 'test'}):
            spec.loader.exec_module(copies)
        read = copies.digest

        def removed_under_it(path):
            if path.name == 'one':
                path.unlink()
            return read(path)

        with mock.patch.object(copies, 'digest', removed_under_it), mock.patch.object(copies, 'volume', lambda _: self.files), \
                mock.patch('builtins.print') as said:
            listed = copies.stored()
        self.assertEqual([one['path'] for one in listed], ['two'])
        self.assertIn('one', str(said.call_args_list))

    def test_as_the_files_go_up_the_copy_still_ends_well_and_names_no_file_it_lacks(self):
        (self.at / 'removed-as-it-uploads').write_text(str(self.files / 'two'), encoding='utf-8')
        code, said = self.run_copies('hourly')
        self.assertIn('removed while it was copied: two', said)
        (self.at / 'removed-as-it-uploads').unlink()
        name, code, said = self.restorable('hourly')
        self.assertEqual(code, 0, said)
        self.assertIn('back with its 1 files', said)

    def test_as_the_second_database_stands_up_the_nightly_copy_is_pushed(self):
        code, said = self.run_copies('nightly', AS_IT_STANDS_UP=f'rm -f {self.files / "one"}')
        self.assertIn('removed while it was copied: one', said)
        name, code, said = self.restorable('daily')
        self.assertEqual(code, 0, said)
        self.assertIn('back with its 1 files', said)


class BroughtShort(Copies):
    def test_the_database_comes_and_the_last_lines_name_what_it_lacks(self):
        self.assertIn('pushed hourly/', self.run_copies('hourly')[1])
        name = next((self.at / 'bucket' / 'hourly').iterdir()).name
        stored = sorted((self.at / 'bucket' / 'hourly' / name / 'files').iterdir())
        stored[0].unlink()
        for part in (self.copies / name).iterdir():
            part.unlink()
        code, said = self.run_copies('bring', name)
        self.assertEqual(code, 1, said)
        self.assertTrue((self.copies / name / 'database.tar.gz.gpg').exists())
        self.assertEqual(len(list((self.copies / name / 'files').iterdir())), 1)
        last = said.strip().splitlines()[-2:]
        self.assertIn('NOT the whole: 1 of its 2 files', last[0])
        self.assertIn(last[1].strip(), ('one', 'two'))


class LaidBackWithoutWhatIsLost(Copies):
    """The server is gone, and the bucket no longer holds one file of the copy."""

    def setUp(self):
        super().setUp()
        self.run_copies('hourly')
        self.name = next((self.at / 'bucket' / 'hourly').iterdir()).name
        sorted((self.at / 'bucket' / 'hourly' / self.name / 'files').iterdir())[0].unlink()
        self.files.rename(self.at / 'gone-with-the-server')
        self.files.mkdir()
        self.new = {'UWU_COPIES': str(self.at / 'new')}
        self.run_copies('bring', self.name, **self.new)

    def restore(self, *more):
        return self.run_copies('restore', self.name, '--replace', *more, **self.new)

    def test_without_the_word_it_is_refused_as_before(self):
        code, said = self.restore()
        self.assertEqual(code, 1, said)
        self.assertIn(f'1 of its files are not here: copies.py bring {self.name}', said)
        self.assertEqual(list(self.files.iterdir()), [])

    def test_with_the_word_all_that_is_there_is_laid_and_the_rest_named_and_nothing_calls_it_whole(self):
        code, said = self.restore('--without-lost-files')
        self.assertEqual(code, 3, said)
        (laid,) = [one.name for one in self.files.iterdir()]
        (lacking,) = {'one', 'two'} - {laid}
        self.assertEqual((self.files / laid).read_text(encoding='utf-8'), f'the file {laid}')
        self.assertNotIn('restored ', said)
        last = said.strip().splitlines()[-3:]
        self.assertIn('NOT a whole restore', last[0])
        self.assertIn('without 1 of its 2 files', last[0])
        self.assertEqual(last[2].strip(), lacking)
        self.assertIn('start test-auth-1 test-rest-1 test-storage-1', (self.at / 'asked').read_text(encoding='utf-8'))


class WholeCopyWithTheWord(Copies):
    def test_it_is_an_ordinary_restore(self):
        self.run_copies('take')
        name = self.taken()[0]
        (self.copies / name).rename(self.copies / '20200101T000000Z')
        code, said = self.run_copies('restore', '20200101T000000Z', '--replace', '--without-lost-files')
        self.assertEqual(code, 0, said)
        self.assertIn('restored 20200101T000000Z', said)


class StoppedAtTheSecondDatabase(Copies):
    def test_neither_its_opened_folder_nor_its_container_stays(self):
        self.assertEqual(self.run_copies('take')[0], 0)
        name = self.taken()[0]
        (self.at / 'asked').unlink()
        running = subprocess.Popen([sys.executable, '-I', str(COPIES), 'check', name], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   env=self.environment(AS_IT_STANDS_UP=f'touch {self.at}/standing; exec sleep 20'))
        self.addCleanup(running.kill)
        for _ in range(200):
            if (self.at / 'standing').exists():
                break
            time.sleep(0.05)
        self.assertTrue(list(self.copies.glob('uwu-return.*')))
        running.send_signal(signal.SIGTERM)
        running.communicate(timeout=30)
        self.assertEqual(self.taken(), [name])
        self.assertIn('rm -f test-return', (self.at / 'asked').read_text(encoding='utf-8').splitlines()[-1])


if __name__ == '__main__':
    unittest.main()
