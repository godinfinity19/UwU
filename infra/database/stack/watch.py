#!/usr/bin/python3 -I
"""A look every minute at what this server serves, and one mail when something has stopped and stays so.

  watch.py            one look; what it found is kept beside the last ones in STATE
  watch.py --say      one look, every line printed and nobody told

One bad look is no news: a service may be starting. A mail goes when a thing has been bad LASTING looks in a row, once for
each fault and one for all that stop together. It is a new fault only after CALM well looks, so that a thing that comes and
goes sends one mail and not twenty. A copy that stays old alone is said again every day. A server that is gone sends none: that watch belongs outside it.
"""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time

HOME = pathlib.Path(__file__).resolve().parent
STACK = os.environ.get('UWU_STACK', 'uwu-data')
STATE = pathlib.Path(os.environ.get('UWU_WATCH_STATE', '/var/lib/uwu-watch/state.json'))
LASTING, CALM = 5, 60
LEAST_FREE = 8 * 1024 ** 3
NEWEST = {'hourly': 2.5, 'nightly': 27}  # hours: one copy may fail and the next mend it
# copies end by the clock after four days, so one mail that was missed would leave none anywhere
SAID_AGAIN = tuple(f'{kind} copy' for kind in NEWEST)
AGAIN_AFTER = 24 * 3600


def said(*command, seconds=20):
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=seconds).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return ''


def setting(name):
    found = re.search(rf"^{name}=(.*)$", (HOME / 'settings.env').read_text(encoding='utf-8'), re.M)
    return found.group(1).strip("'\"") if found else ''


def services():
    """Each service of the stack, and the containers named in WATCHED beside it: running, and healthy where it can tell."""
    names = [f'{STACK}-{service}-1' for service in ('db', 'auth', 'rest', 'storage', 'gateway', 'redis')] + setting('WATCHED').split()
    states = dict(line.strip().split(' ', 1) for line in said('docker', 'inspect', *names, '--format', '{{slice .Name 1}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}').splitlines())
    for name in names:
        state = states.get(name, 'missing')
        yield name, state in ('running healthy', 'running'), state


def database():
    """It answers, takes writes, and has room for more connections."""
    answer = said('docker', 'exec', f'{STACK}-db-1', 'psql', '-U', 'supabase_admin', '-h', '/var/run/postgresql', '-d', 'postgres', '-XqAt', '-c',
                  "select pg_is_in_recovery(), count(*), current_setting('max_connections')::int from pg_stat_activity where backend_type = 'client backend'")
    if not answer:
        yield 'database', False, 'no answer'
        return
    recovering, used, most = answer.split('|')
    yield 'database', recovering == 'f', 'read only' if recovering != 'f' else 'answers'
    yield 'connections', int(used) < 0.8 * int(most), f'{used} of {most}'


def ways_in():
    """The outer name, asked from this server through Cloudflare: shut, and by our own gateway."""
    outer = setting('OUTER_URL')
    if outer:
        answer = said('curl', '-s', '-m', '12', '-w', ' %{http_code}', f'{outer}/healthz')
        yield 'outer name', answer == 'closed 403', answer[-60:] or 'no answer'
    for url in setting('WATCHED_SITES').split():
        try:
            health = json.loads(said('curl', '-s', '-m', '15', url))
            if not isinstance(health, dict):  # JSON, and no health: it must not end the whole look
                raise ValueError
            yield url, health.get('status') == 'ok' and health.get('databaseAnswers', True) is True, f"{health.get('status')}, its database answers: {health.get('databaseAnswers')}"
        except ValueError:
            yield url, False, 'no answer'
    for unit in setting('WATCHED_UNITS').split():
        yield unit, said('systemctl', 'is-active', unit) == 'active', said('systemctl', 'is-active', unit) or 'unknown'


def machine():
    free = shutil.disk_usage('/').free
    yield 'disk', free > LEAST_FREE, f'{free / 1024 ** 3:.0f} GB free'
    memory = int(re.search(r'MemAvailable: +(\d+)', pathlib.Path('/proc/meminfo').read_text(encoding='ascii')).group(1)) / 1024
    yield 'memory', memory > 700, f'{memory:.0f} MB can be used'


def copies():
    """How old the last copy of each kind is that reached the bucket (copies.py leaves its hour)."""
    for kind, most in NEWEST.items():
        try:
            age = (time.time() - (pathlib.Path('/var/lib/uwu-copies') / kind).stat().st_mtime) / 3600
            yield f'{kind} copy', age < most, f'{age:.1f} hours old'
        except OSError:
            yield f'{kind} copy', False, 'none has reached the bucket'


def kept_runs():
    """What each media service keeps, read once an hour: a warning when it passes its ceiling, for nothing removes it then."""
    for container in setting('WATCHED_KEPT').split():
        kept = STATE.parent / f'kept.{container}'
        if not kept.exists() or time.time() - kept.stat().st_mtime > 3600:
            # asked, whatever comes of it: a minute's wait at every look could outlast the unit, and then nobody is told
            kept.touch()
            line = said('docker', 'exec', container, 'python3', '-m', 'uwu_media.kept', '/var/lib/uwu-media', seconds=60)
            if line:
                kept.write_text(line, encoding='utf-8')
        found = re.search(r'kept ([\d.]+) GB .*ceiling ([\d.]+) GB', kept.read_text(encoding='utf-8') if kept.exists() else '')
        if found:  # a service that does not answer is another look's word
            yield f'{container}, kept runs', float(found[1]) <= float(found[2]), f'{found[1]} GB, and {found[2]} GB was to be the most'


def engine_stores():
    """What each engine keeps in its own folder: its database, its logs, its files. A warning past the most; nothing is removed."""
    most = int(setting('ENGINE_STORE_MOST_MB') or 1024)
    for container in setting('WATCHED_STORES').split():
        folder = said('docker', 'inspect', container, '--format', '{{range .Mounts}}{{if eq .Destination "/home/node/.n8n"}}{{.Source}}{{end}}{{end}}')
        if folder:  # an engine that is not there is another look's word
            held = held_in(folder) / 1024 ** 2
            yield f'{container}, its store', held <= most, f'{held:.0f} MB, and {most} MB is to be the most'


def held_in(folder):
    """The disk a folder takes. One that cannot be read is a fault of the look, never an empty folder."""
    def unread(error):
        raise error
    held = 0
    for parent, _, names in os.walk(folder, onerror=unread):
        for name in names:
            try:
                held += os.lstat(os.path.join(parent, name)).st_blocks * 512
            except FileNotFoundError:
                pass  # gone since it was listed: it takes no room
    return held


def everything():
    """Every look, and the watch itself: one that breaks is told like any other fault, and the rest go on."""
    broken = []
    for look in (services, database, ways_in, machine, copies, kept_runs, engine_stores):
        try:
            yield from look()
        except Exception as trouble:  # whatever it is: a watch that dies tells nobody
            broken.append(f'{look.__name__} broke with {type(trouble).__name__}')
    yield 'the watch', not broken, ', '.join(broken) or 'whole'


def counted(before, well):
    """One thing's count after one more look: bad looks in a row, well looks in a row, and whether its fault was told."""
    bad, calm, told = before
    bad, calm = (0, calm + 1) if well else (bad + 1, 0)
    return [bad, calm, told if calm < CALM else False]


def due(name, told):
    """`told` is when its mail went, or False."""
    return not told or name in SAID_AGAIN and time.time() - told >= AGAIN_AFTER


def tell(news):
    subject = f'Server: {news[0][0]} is down' + (f', and {len(news) - 1} more' if len(news) > 1 else '')
    again = ', but a copy that stays old is said again every day' if any(name in SAID_AGAIN for name, _ in news) else ''
    text = ''.join(f'{name}: {what}\n' for name, what in news) + f'\nFor {LASTING} minutes or more now. This is the one mail about it{again}.\n'
    done = subprocess.run([str(HOME / 'trouble.py'), subject], input=text, capture_output=True, text=True)
    print(f'{subject}; {done.stdout.strip() or done.stderr.strip()[-200:]}', flush=True)
    return done.returncode == 0


def main(asked):
    STATE.parent.mkdir(mode=0o700, exist_ok=True)
    looks = list(everything())
    if asked == ['--say']:
        for name, well, what in looks:
            print(f"{'ok ' if well else 'BAD'}  {name}: {what}")
        return 0 if all(well for _, well, _ in looks) else 1
    try:
        before = json.loads(STATE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        before = {}
    # what could not be looked at this time keeps its count, or a fault already told would be told again
    after = before | {name: counted(before.get(name, [0, 0, False]), well) for name, well, _ in looks}
    news = [(name, what) for name, _, what in looks if after[name][0] >= LASTING and due(name, after[name][2])]
    if news and tell(news):
        for name, _ in news:
            after[name][2] = time.time()
    fresh = STATE.with_suffix('.new')
    fresh.write_text(json.dumps(after), encoding='utf-8')
    fresh.replace(STATE)
    return 0


if sys.argv[1:] not in ([], ['--say']):
    sys.exit(__doc__)
sys.exit(main(sys.argv[1:]))
