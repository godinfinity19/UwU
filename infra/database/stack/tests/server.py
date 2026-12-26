"""A made-up server for the tests of watch.py and trouble.py: the scripts run whole, with fakes where they leave the
process (commands, the mail host, the disk, two files of the machine)."""
import contextlib
import io
import os
import pathlib
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
from unittest import mock

STACK = pathlib.Path(__file__).resolve().parent.parent
SENT = '/var/lib/uwu-copies'
SERVICES = ('db', 'auth', 'rest', 'storage', 'gateway', 'redis')
SITE = 'https://app.example.com/health'


def run_script(path, argv, stdin=''):
    """What `path argv` would do: its exit code, or the words it left with, and what it printed."""
    out = io.StringIO()
    with mock.patch.object(sys, 'argv', [str(path), *argv]), mock.patch.object(sys, 'stdin', io.StringIO(stdin)):
        with contextlib.redirect_stdout(out):
            try:
                runpy.run_path(str(path), run_name='__main__')
                code = 0
            except SystemExit as left:
                code = left.code or 0
    return code, out.getvalue()


class Server:
    """Everything well until a test says otherwise."""

    def __init__(self, test):
        self.folder = pathlib.Path(tempfile.mkdtemp())
        test.addCleanup(shutil.rmtree, self.folder)
        self.home, self.sent = self.folder / 'home', self.folder / 'sent'
        self.state = self.folder / 'watch' / 'state.json'
        self.home.mkdir()
        self.sent.mkdir()
        shutil.copy(STACK / 'watch.py', self.home)
        self.settings(WATCHED_SITES=SITE)
        for kind in ('hourly', 'nightly'):
            (self.sent / kind).touch()
        self.containers = {f'uwu-data-{name}-1': 'running healthy' for name in SERVICES}
        self.database = 'f|5|100'
        self.answers = {SITE: '{"status": "ok"}'}
        self.kept = 'ended runs: 2, kept 1.0 GB (shared files once), ceiling 5.0 GB, would go now: 0 runs'
        self.free, self.memory_kb = 100 * 1024 ** 3, 4_000_000
        self.mails, self.mail_works, self.asked = [], True, []

    def settings(self, **more):
        lines = [f"{name}='{value}'" for name, value in more.items()]
        (self.home / 'settings.env').write_text('\n'.join(lines) + '\n', encoding='utf-8')

    def age(self, kind, hours):
        then = time.time() - hours * 3600
        os.utime(self.sent / kind, (then, then))

    def _command(self, command, **more):
        self.asked.append(command)
        done = lambda out='', code=0: subprocess.CompletedProcess(command, code, out, '')
        if command[0].endswith('trouble.py'):
            if not self.mail_works:
                return done(code=1)
            self.mails.append((command[1], more['input']))
            return done('told box@example.com')
        if command[:2] == ('docker', 'inspect'):
            return done('\n'.join(f'{name} {self.containers[name]}' for name in command[2:] if name in self.containers))
        if command[:2] == ('docker', 'exec'):
            return done(self.kept if 'uwu_media.kept' in command else self.database)
        if command[0] == 'curl':
            return done(self.answers.get(command[-1], ''))
        return done('active')

    @contextlib.contextmanager
    def _machine(self):
        real_stat, real_read = pathlib.Path.stat, pathlib.Path.read_text

        def moved(path):
            return self.sent / path.name if str(path).startswith(SENT + '/') else path

        def read(path, *args, **more):
            if str(path) == '/proc/meminfo':
                return f'MemAvailable:    {self.memory_kb} kB\n'
            return real_read(moved(path), *args, **more)

        with mock.patch.object(pathlib.Path, 'stat', lambda path, **more: real_stat(moved(path), **more)), \
                mock.patch.object(pathlib.Path, 'read_text', read), \
                mock.patch.object(shutil, 'disk_usage', lambda _: shutil._ntuple_diskusage(0, 0, self.free)), \
                mock.patch.object(subprocess, 'run', lambda command, **more: self._command(tuple(command), **more)), \
                mock.patch.dict(os.environ, {'UWU_WATCH_STATE': str(self.state), 'UWU_STACK': 'uwu-data'}):
            yield

    def look(self, times=1, say=False):
        """watch.py run `times` times: the exit code and the print of the last."""
        with self._machine():
            for _ in range(times):
                result = run_script(self.home / 'watch.py', ['--say'] if say else [])
        return result
