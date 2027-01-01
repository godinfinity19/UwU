# What a person is mailed of the gateway's work, and how the gateway's units hold together.
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

# The programs stand a folder above their tests, and the stand-in for a server is the database stack's.
DEPLOY = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(DEPLOY.parents[2] / 'infra/database/stack/tests'))
from server import run_script  # noqa: E402

# The two programs it starts: the one that reads the record, and the server's own that sends a mail.
GATEWAY, MAIL = '/usr/local/bin/uwu-provider', '/opt/uwu/data/trouble.py'


class Tell(unittest.TestCase):
    """tell.py whole, with a stand-in for every program it starts."""

    def setUp(self):
        """A mark of this test's own, and a mail program that works until it is told not to."""
        self.folder = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)
        self.mark = self.folder / 'mark'
        self.says, self.mails, self.started, self.mail_works = '', [], [], True

    def run_it(self, command, **how):
        """Every program it starts lands here: the mail is kept, and the rest say what the test wrote in `says`."""
        self.started.append((command, how))
        if command[0] == MAIL:
            if not self.mail_works:
                raise subprocess.CalledProcessError(1, command)
            self.mails.append((command[1], how['input']))
        return subprocess.CompletedProcess(command, 0, self.says(command) if callable(self.says) else self.says)

    def tell(self, *argv, environment=None):
        """Runs the whole program with these words."""
        with mock.patch.object(subprocess, 'run', self.run_it), mock.patch.dict(os.environ, environment or {}):
            return run_script(DEPLOY / 'tell.py', list(argv))[0]

    def tell_record(self):
        """Tells the record as its timer does."""
        return self.tell('record', '/record', str(self.mark))

    def test_a_new_line_is_mailed_and_the_mark_moves(self):
        self.says = '7-2\nThe record was opened.\nAn order.\n'
        self.assertEqual(self.tell_record(), 0)
        self.assertEqual(self.mails, [('Provider gateway: what it did', 'The record was opened.\nAn order.\n')])
        self.assertEqual(self.mark.read_text(), '7-2\n')
        self.says = '7-2\n'
        self.tell_record()
        self.assertEqual(len(self.mails), 1)
        self.assertEqual([command[3] for command, _ in self.started if command[0] == GATEWAY], ['-', '7-2'])

    def test_the_record_is_read_with_the_gateways_rights_and_nothing_of_roots(self):
        self.says = '7-1\n'
        self.tell_record()
        how = self.started[0][1]
        self.assertEqual((how['user'], how['group'], how['extra_groups'], how['env']), ('uwu-provider', 'uwu-provider', [], {}))

    def test_what_could_not_be_mailed_is_told_the_next_time(self):
        self.says, self.mail_works = '7-2\nAn order.\n', False
        with self.assertRaises(subprocess.CalledProcessError):
            self.tell_record()
        self.assertFalse(self.mark.exists())

    def test_no_line_is_lost_to_the_length_of_a_mail(self):
        lines = [f'{n} {"x" * 150}\n' for n in range(400)]
        self.says = '7-400\n' + ''.join(lines)
        self.tell_record()
        self.assertEqual(''.join(text for _, text in self.mails), ''.join(lines))
        self.assertLessEqual(max(len(text) for _, text in self.mails), 20_000)

    def failed(self, unit, run, journal):
        """`journal` answers what journalctl finds under each set of fields."""
        self.says = lambda command: journal.get(tuple(command[4:]), '')
        self.assertEqual(self.tell('failed', unit, environment={'MONITOR_INVOCATION_ID': run}), 0)
        (subject, text), = self.mails
        self.assertEqual(subject, f'Server: {unit} failed')
        return text

    def test_a_unit_that_failed_is_told_with_the_words_of_that_run_alone(self):
        itself, run = '_SYSTEMD_UNIT=uwu-provider-compare.service', 'a' * 32
        journal = {(itself, f'_SYSTEMD_INVOCATION_ID={run}'): 'server 42\n', (itself,): 'Everything is well.\nserver 42\n'}
        self.assertEqual(self.failed('uwu-provider-compare.service', run, journal), 'server 42\n')

    def test_a_unit_tried_too_often_is_told_with_what_it_wrote_before(self):
        journal = {('_SYSTEMD_UNIT=uwu-provider-gate.service',): 'the journal: Connect\n'}
        self.assertEqual(self.failed('uwu-provider-gate.service', 'b' * 32, journal), 'the journal: Connect\n')

    def test_a_run_that_nobody_named_is_not_asked_for(self):
        self.assertEqual(self.failed('uwu-provider-gate.service', '--file=/etc/shadow', {}), 'It left no words.\n')
        self.assertNotIn('--file=/etc/shadow', str(self.started))

    def test_any_other_word_starts_nothing(self):
        self.assertIn('tell.py record', self.tell('everything'))
        self.assertEqual(self.started, [])


@unittest.skipUnless(shutil.which('systemd-analyze'), 'systemd reads its own units, and this machine has none')
class Units(unittest.TestCase):
    """The units as systemd itself reads them, laid out as README.md installs them."""

    @classmethod
    def setUpClass(cls):
        """Lays the units in a root of their own, with empty stand-ins for the programs they start."""
        cls.root = pathlib.Path(tempfile.mkdtemp())
        cls.addClassCleanup(shutil.rmtree, cls.root)
        cls.units = cls.root / 'etc/systemd/system'
        cls.units.mkdir(parents=True)
        for unit in sorted(DEPLOY.glob('uwu-*.*')):
            if unit.suffix in ('.service', '.timer', '.path'):
                shutil.copy(unit, cls.units)
        (cls.units / 'uwu-provider-.service.d').mkdir()
        shutil.copy(DEPLOY / 'sandbox.conf', cls.units / 'uwu-provider-.service.d')
        for target in ('sysinit', 'basic', 'shutdown', 'network-online', 'multi-user', 'timers', 'paths'):
            (cls.units / f'{target}.target').write_text('[Unit]\nDefaultDependencies=no\n', encoding='ascii')
        for program in (GATEWAY, '/usr/local/bin/uwu-provider-exit', '/opt/uwu/provider/tell.py', '/usr/bin/sleep'):
            place = cls.root / program[1:]
            place.parent.mkdir(parents=True, exist_ok=True)
            place.write_text('#!/bin/sh\n', encoding='ascii')
            place.chmod(0o755)

    def analyze(self, verb, *words):
        """Asks systemd about the units in that root."""
        return subprocess.run(['systemd-analyze', f'--root={self.root}', '--man=no', verb, *words], capture_output=True, text=True, timeout=60)

    def test_systemd_finds_nothing_to_say(self):
        names = [unit.name.replace('@.', '@a.') for unit in self.units.glob('uwu-*.*') if unit.is_file()]
        self.assertEqual(len(names), 9)
        said = self.analyze('verify', *names)
        about_ours = [line for line in said.stderr.splitlines() if 'uwu-' in line]
        self.assertEqual(about_ours, [])

    def test_a_person_hears_of_every_unit_that_fails_by_itself(self):
        """Opening a record is left out: a person starts it and sees how it ends."""
        by_themselves = {unit.name: unit.read_text(encoding='ascii') for unit in self.units.glob('uwu-*.service')}
        for name in ('uwu-provider-open-record.service', 'uwu-tell-failed@.service'):
            by_themselves.pop(name)
        self.assertEqual(len(by_themselves), 4)
        for name, words in by_themselves.items():
            self.assertIn('\nOnFailure=uwu-tell-failed@%n.service\n', words, name)

    def test_a_unit_that_goes_on_failing_does_not_fill_the_mailbox(self):
        """The record is told every ten minutes, so a failure of that would be a mail each time."""
        words = (self.units / 'uwu-tell-failed@.service').read_text(encoding='ascii')
        self.assertIn('\nStartLimitIntervalSec=6h\nStartLimitBurst=3\n', words)

    def test_a_try_that_will_be_made_again_is_not_told_of(self):
        """Without it, systemd 255 tells of every try: a journal away for ten minutes would be ten mails."""
        for unit in self.units.glob('uwu-*.service'):
            words = unit.read_text(encoding='ascii')
            if '\nOnFailure=' in words and '\nRestart=' in words:
                self.assertIn('\nRestartMode=direct\n', words, unit.name)

    def test_a_group_the_machine_has_not_is_told_at_once(self):
        """Starting again makes no group, and in `direct` mode whoever started the unit waits as long as the tries last."""
        gate = (self.units / 'uwu-provider-gate.service').read_text(encoding='ascii')
        self.assertIn('\nSupplementaryGroups=', gate)
        kept_down = next(line for line in gate.splitlines() if line.startswith('RestartPreventExitStatus='))
        self.assertIn('216', kept_down.partition('=')[2].split())

    def test_no_secret_lies_where_rust_ops_keeps_its_own(self):
        """Both are installed on one machine and share its credstore: `systemd-creds encrypt` writes over what is there."""
        def kept_at(units):
            """The places in the credstore that these units read."""
            loads = [line.split('=', 1)[1] for unit in units for line in unit.read_text(encoding='utf-8').splitlines()
                     if line.startswith('LoadCredentialEncrypted=')]
            return {pathlib.PurePosixPath(load.partition(':')[2] or load).name for load in loads}

        ours, theirs = kept_at(DEPLOY.glob('*.service')), kept_at((DEPLOY.parents[1] / 'ops/deploy').glob('*.service'))
        self.assertTrue(ours and theirs)
        self.assertEqual(ours & theirs, set())

    def test_whoever_holds_a_key_or_the_way_out_is_held_to_the_sandbox(self):
        # what each is for: its caller, the journal's socket, the way out or the provider
        needed = {'PrivateNetwork', 'IPAddressDeny', 'RestrictAddressFamilies_AF_INET_INET6', 'RestrictAddressFamilies_AF_UNIX'}
        for name in ('gate', 'exit', 'compare', 'open-record'):
            said = self.analyze('security', '--offline=true', '--json=short', '--no-pager', f'uwu-provider-{name}.service')
            found = {row['json_field']: row for row in json.loads(said.stdout)}
            open_to = {field for field, row in found.items() if row['set'] is False}
            # the gateway alone speaks to the journal, whose socket opens to one group
            journal = {'SupplementaryGroups'} if name == 'gate' else set()
            self.assertEqual(open_to - needed, {'DeviceAllow', 'PrivateUsers', 'RootDirectoryOrRootImage'} | journal, name)
            only_here = 'allow list with only localhost entries' in found['IPAddressDeny']['description']
            self.assertEqual(only_here, name != 'exit', name)


if __name__ == '__main__':
    unittest.main()
