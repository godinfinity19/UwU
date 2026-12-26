#!/usr/bin/python3 -I
"""Copies of the data services, and the way back from one. Runs as root on the server they live on.

  copies.py take                       a sealed copy here: the whole database, the vault's root key, the list of files
  copies.py hourly                     take and push the database, with the files that came since the last nightly copy
  copies.py nightly                    take, stand a second database up from it, and push it with every file
  copies.py list                       the copies here and in the bucket
  copies.py bring <copy>               one back from the bucket, its files with it
  copies.py check <copy> [--same]      a second database stands up from it, with no network, and is compared with the one
                                       at work; --same: anything different is a failure
  copies.py restore <copy> --replace   puts it in place of the one at work, after a copy of that one
                                       --without-lost-files: a copy that lacks files is laid back without them, names
                                       them and ends with 3
  copies.py engine <copy> <container> <empty folder>
                                       the n8n engine's own folder as it was then, laid out there (README.md: putting it back)

The n8n engines named in COPIED_ENGINES (settings.env) go along: the database and the encryption key every hour, and in
every copy but the hourly their added nodes and what they store beside their runs' files. No copy holds a run's files: they
are a customer's material, and no engine needs one to come back. An engine that cannot be copied never holds the database's
copy back: that one is pushed, and the run then ends as failed.

Everything is sealed with gpg (AES-256) under BACKUP_KEY before it leaves this machine.

No copy lives longer than 5 days, here or there. In the bucket that is for the bucket's own rules, set in Cloudflare's
dashboard: daily/ is locked for 4 days and expires after 4, hourly/ is locked for 1 and expires after 2, and an expired
object is gone within a day. The key on this machine may delete in the bucket, so nothing here ever does, and a lock stops
one who takes the key. Here it is drop_here, and units/uwu-copies.conf should the timers ever stand still.
"""
import contextlib
import fcntl
import hashlib
import json
import os
import pathlib
import re
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree

HOME = pathlib.Path(__file__).resolve().parent
STACK = os.environ.get('UWU_STACK', 'uwu-data')
COPIES = pathlib.Path(os.environ.get('UWU_COPIES', HOME.parent / 'data-backups'))
KEEP_HERE = 3
KINDS = ('daily', 'hourly')
SENT = pathlib.Path(os.environ.get('UWU_SENT', '/var/lib/uwu-copies'))
NAMED = 20  # of the files a brought copy lacks, how many are named
NOT_WHOLE = 3  # how a restore that left files out ends: neither well nor as one that failed
STAMP = re.compile(r'\d{8}T\d{6}Z')
SEALED = ('database.tar.gz.gpg', 'vault-key.tar.gpg', 'files.json.gpg')
ROLES = '/docker-entrypoint-initdb.d/init-scripts/99-roles.sql'
ENGINES = 'engines.tar.gz.gpg'
# in memory, where the key lies while a run works; made once this run is the only one, or the next could clear it
room = pathlib.Path(f'/run/uwu-copies.{os.getpid()}')
alone = open('/run/uwu-copies.lock', 'w', encoding='ascii')


def run(*command, **more):
    return subprocess.run(command, check=True, **more)


def said(*command, **more):
    return run(*command, stdout=subprocess.PIPE, text=True, **more).stdout.strip()


def held(name):
    """A secret from the environment, else sealed to this machine."""
    if os.environ.get(name):
        return os.environ[name]
    sealed = pathlib.Path('/etc/uwu-secrets', name)
    if not sealed.exists():
        sys.exit(f'{name} is not on this machine')
    return said('systemd-creds', 'decrypt', '--quiet', f'--name={name}', sealed, '-', stderr=subprocess.DEVNULL)


def gpg(*asked):
    key = room / 'key'
    if not key.exists():
        key.write_text(held('BACKUP_KEY'), encoding='ascii')
    return ['gpg', '--batch', '--quiet', '--yes', '--homedir', str(room), '--pinentry-mode', 'loopback', '--passphrase-file', str(key), *map(str, asked)]


def seal(target, *source):
    """What the commands in source make, one feeding the next, sealed into target. All of them have to end well."""
    line, feed = [], subprocess.DEVNULL
    try:
        for command in (*source, gpg('--symmetric', '--cipher-algo', 'AES256', '--compress-algo', 'none', '-o', target)):
            line.append(subprocess.Popen([*map(str, command)], stdin=feed, stdout=subprocess.PIPE, stderr=subprocess.PIPE))
            if len(line) > 1:
                feed.close()  # the next one alone reads it: when that one ends, this one is told and does not wait for ever
            feed = line[-1].stdout
        # from the end: when the one that writes gives up, those before it fail because of it
        for one in reversed(line):
            trouble = one.stderr.read().decode(errors='replace')
            if one.wait():
                sys.exit(f'{one.args[0]} failed: {trouble[-300:]}')
    finally:
        for one in line:
            if one.poll() is None:
                one.kill()


def unseal(source, *into):
    opened = subprocess.Popen(gpg('--decrypt', source), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    done = subprocess.run([*map(str, into)], stdin=opened.stdout, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    opened.stdout.close()
    if opened.wait():
        sys.exit(f'{source.name} does not open with this key')
    if done.returncode:
        sys.exit(f'{into[0]} failed: {done.stderr.decode(errors="replace")[-300:]}')
    return done.stdout


def volume(name):
    return pathlib.Path(said('docker', 'volume', 'inspect', f'{STACK}_{name}', '--format', '{{.Mountpoint}}'))


def digest(path):
    with open(path, 'rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def stored():
    """Every file the storage service keeps: its content and the notes it leaves on the file itself (type, caching)."""
    top, files = volume('files'), []
    for path in sorted(top.rglob('*')):
        try:
            if path.is_file():
                files.append({'path': str(path.relative_to(top)), 'size': path.stat().st_size, 'digest': digest(path),
                              'notes': {note: os.getxattr(path, note).decode() for note in sorted(os.listxattr(path)) if note.startswith('user.')}})
        except FileNotFoundError:
            passed_over(path.relative_to(top))
    return files


def passed_over(path):
    print(f'removed while it was copied: {path}')


# ---- the n8n engines

def setting(name):
    if name in os.environ:
        return os.environ[name]
    written = HOME / 'settings.env'
    lines = written.read_text(encoding='utf-8').splitlines() if written.exists() else []
    return next((line.split('=', 1)[1].strip().strip("'\"") for line in lines if line.startswith(f'{name}=')), '')


def engine_folder(container):
    """Where an engine keeps what is its own, and whether it runs."""
    told = json.loads(said('docker', 'inspect', container, stderr=subprocess.DEVNULL))[0]
    folder = next(one['Source'] for one in told['Mounts'] if one['Destination'] == '/home/node/.n8n')
    return pathlib.Path(folder), told['State']['Running']


def snapshot(folder, runs, into):
    """The engine's database at one moment, while it goes on writing. One that is stopped left no journal to read beside.
    `vacuum into` writes what is there and nothing else: SQLite leaves a deleted row's bytes in the file, and n8n lets a
    run's record go, with a customer's words in it, by deleting its row."""
    source = sqlite3.connect(f'file:{quoted(str(folder)).replace("%2F", "/")}/database.sqlite?mode=ro{"" if runs else "&immutable=1"}', uri=True, timeout=30)
    with contextlib.closing(source):
        source.execute('vacuum into ?', (str(into),))
    with contextlib.closing(sqlite3.connect(into)) as copy:
        if (found := copy.execute('pragma quick_check').fetchone()[0]) != 'ok':
            raise ValueError(f'its database reads {found[:80]}')


def files_of_runs(folder, names):
    """n8n's storage/workflows/<workflow>/executions/<run or temp>/binary_data: what a run carried (a customer's sound, a
    picture). No engine needs one to come back, so no copy takes them. An engine that has an older n8n's `binaryData`
    folder goes on writing there instead (2.47.3, measured), and that folder is not gathered at all."""
    return ['binary_data'] if pathlib.Path(folder).parent.name == 'executions' and 'binary_data' in names else []


def gather(folder, runs, into, full):
    """What holds one engine together: its database, the key its credentials are sealed with, and, for a full copy, what
    else it needs to come back: its added nodes and what it stores beside its runs' files."""
    into.mkdir()
    snapshot(folder, runs, into / 'database.sqlite')
    shutil.copy2(folder / 'config', into / 'config')
    for beside in ('storage', 'nodes'):
        if full and (folder / beside).is_dir():
            # a run's file may go while the others are read: the copy is made of what stayed
            with contextlib.suppress(shutil.Error):
                shutil.copytree(folder / beside, into / beside, symlinks=True, ignore=files_of_runs)
    owner = folder.stat()
    for one in (into, *into.rglob('*')):
        os.chown(one, owner.st_uid, owner.st_gid, follow_symlinks=False)


def take_engines(copy, full):
    """Seals them into the copy and says what went wrong with any, which is no reason to be without the others."""
    names, troubles = setting('COPIED_ENGINES').split(), []
    if not names:
        return troubles
    # on the disk and not in memory: an engine's database may be large
    laid = pathlib.Path(tempfile.mkdtemp(prefix='uwu-engines.', dir=COPIES))
    try:
        for name in names:
            try:
                gather(*engine_folder(name), laid / name, full)
            except (subprocess.CalledProcessError, StopIteration, OSError, ValueError, sqlite3.Error) as error:
                shutil.rmtree(laid / name, ignore_errors=True)
                troubles.append(f'{name} is not in it: {type(error).__name__} {error}'[:200])
        if there_are := sorted(one.name for one in laid.iterdir()):
            seal(copy / ENGINES, ['tar', '-C', laid, '--numeric-owner', '-cf', '-', *there_are], ['gzip', '-1'])
    finally:
        shutil.rmtree(laid)
    return troubles


def lay_engine(name, container, folder):
    copy, target = here(name), pathlib.Path(folder).resolve()
    if not (copy / ENGINES).exists():
        sys.exit(f'{name} holds no engines')
    if not target.is_dir() or any(target.iterdir()):
        sys.exit(f'{target} is not an empty folder')
    unseal(copy / ENGINES, 'tar', '-xz', '--numeric-owner', '--strip-components=1', '-C', target, container)
    owner = (target / 'config').stat()
    os.chown(target, owner.st_uid, owner.st_gid)
    with contextlib.closing(sqlite3.connect(f'file:{target}/database.sqlite?immutable=1', uri=True)) as laid:
        counts = [f"{laid.execute(f'select count(*) from {table}').fetchone()[0]} {word}" for table, word in (('workflow_entity', 'workflows'), ('credentials_entity', 'credentials'), ('execution_entity', 'runs'))]
    print(f'{container} as it was at {name}: {", ".join(counts)}, in {target}')


def pool_name(one):
    return f"files/{hashlib.sha256(one['path'].encode()).hexdigest()}.gpg"


def take(full=True):
    """The copy's name, and what could not go into it."""
    began, copy = time.monotonic(), COPIES / time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())
    copy.mkdir(parents=True)
    try:
        return fill(copy, full, began)
    except BaseException:
        shutil.rmtree(copy, ignore_errors=True)
        raise


def fill(copy, full, began):
    # as the image's own superuser, over the socket inside its container: no password is spoken
    seal(copy / SEALED[0], ['docker', 'exec', f'{STACK}-db-1', 'pg_basebackup', '-U', 'supabase_admin', '-h', '/var/run/postgresql', '-D', '-', '-Ft', '-X', 'fetch', '-c', 'fast'], ['gzip', '-1'])
    seal(copy / SEALED[1], ['tar', '-C', volume('pg-custom'), '-cf', '-', '.'])
    # after the database, so every file it names is in the list
    files = stored()
    write_list(copy, files)
    troubles = take_engines(copy, full)
    held_in_it = write_sums(copy)
    print(f'taken {copy.name} in {time.monotonic() - began:.0f} s: {sum(one.stat().st_size for one in copy.iterdir()) / 1e6:.1f} MB, naming {len(files)} files{", with the engines" if ENGINES in held_in_it else ""}')
    return copy.name, troubles


def write_list(copy, files):
    listed = room / 'files.json'
    listed.write_text(json.dumps(files), encoding='utf-8')
    seal(copy / SEALED[2], ['cat', listed])


def write_sums(copy):
    """The copy's own list of what it holds, and their digests."""
    held_in_it = [name for name in (*SEALED, ENGINES) if (copy / name).exists()]
    (copy / 'SHA256SUMS').write_text(''.join(f'{digest(copy / name)}  {name}\n' for name in held_in_it), encoding='ascii')
    return held_in_it


def forget(copy, files, gone):
    """A file the product removed since the list was made is not asked of the copy any more."""
    for one in gone:
        passed_over(one['path'])
    kept = [one for one in files if one not in gone]
    write_list(copy, kept)
    write_sums(copy)
    return kept


def parts(copy):
    """What this copy holds, by its own list; one made before the engines went along has three."""
    return [line.split('  ')[1] for line in (copy / 'SHA256SUMS').read_text(encoding='ascii').splitlines()]


# ---- the bucket (S3 API of Cloudflare R2, signed by curl)

def bucket(path, *asked, into=None):
    url = setting('COPIES_URL')
    if not url:
        sys.exit('COPIES_URL is not set')
    # the key goes in over stdin: an argument would show in the list of processes
    done = subprocess.run(['curl', '-sS', '--retry', '4', '--retry-connrefused', '--connect-timeout', '20', '--max-time', '1800', '--aws-sigv4', 'aws:amz:auto:s3', '-K', '-',
                           '-o', str(into or room / 'answer'), '-w', '%{http_code}', *map(str, asked), f'{url}/{path}'],
                          input=f"user = \"{held('R2_ACCESS_KEY_ID')}:{held('R2_SECRET_ACCESS_KEY')}\"\n", capture_output=True, text=True)
    if done.returncode or done.stdout[:1] != '2':
        sys.exit(f'the bucket did not take or give {path.split("?")[0]} ({done.stdout or done.stderr[-200:]})')
    return None if into else (room / 'answer').read_bytes()


def there(prefix):
    names, more = [], ''
    while more is not None:
        page = xml.etree.ElementTree.fromstring(bucket(f'?{more}list-type=2&prefix={quoted(prefix)}'))
        space = page.tag.partition('}')[0] + '}' if page.tag.startswith('{') else ''
        names += [one.findtext(f'{space}Key') for one in page.iter(f'{space}Contents')]
        token = page.findtext(f'{space}NextContinuationToken')
        more = f'continuation-token={quoted(token)}&' if token else None
    return names


def quoted(text):
    return ''.join(letter if letter.isascii() and letter.isalnum() or letter in '-._~' else ''.join(f'%{byte:02X}' for byte in letter.encode()) for letter in text)


def copies_there():
    """The whole copies in the bucket, by kind."""
    return {kind: sorted(key.split('/')[1] for key in there(f'{kind}/') if key.endswith('/SHA256SUMS')) for kind in KINDS}


def files_there(*copies):
    """Where each stored file lies, by the name it has in a copy; the first of the copies that holds it wins."""
    found = {}
    for copy in copies:
        for key in there(f'{copy}/files/'):
            found.setdefault(key.removeprefix(f'{copy}/'), key)
    return found


def push(name, kind):
    copy, top = here(name), volume('files')
    files = json.loads(unseal(copy / SEALED[2], 'cat'))
    held_already = files_there(f'daily/{copies_there()["daily"][-1]}') if kind == 'hourly' and copies_there()['daily'] else {}
    going = [one for one in files if pool_name(one) not in held_already]
    gone = []
    for one in going:
        sealed = room / 'one.gpg'
        try:
            seal(sealed, ['cat', top / one['path']])
        except SystemExit:
            if (top / one['path']).exists():
                raise
            gone.append(one)
            continue
        bucket(f'{kind}/{name}/{pool_name(one)}', '-T', sealed)
        sealed.unlink()
    if gone:
        files = forget(copy, files, gone)
    # the list of digests last: a copy without it never finished
    for part in (*parts(copy), 'SHA256SUMS'):
        bucket(f'{kind}/{name}/{part}', '-T', copy / part)
    print(f'pushed {kind}/{name} with {len(going) - len(gone)} of its {len(files)} files; the last nightly copy holds the rest')


def bring(name):
    kept = copies_there()
    kind = next((kind for kind in KINDS if name in kept[kind]), None)
    if not kind:
        sys.exit(f'{name} is not in the bucket')
    copy = COPIES / name
    (copy / 'files').mkdir(parents=True, exist_ok=True)
    bucket(f'{kind}/{name}/SHA256SUMS', into=copy / 'SHA256SUMS')
    for part in parts(copy):
        if part not in (*SEALED, ENGINES):
            sys.exit(f'{name} names a part nobody made: {part[:60]}')
        bucket(f'{kind}/{name}/{part}', into=copy / part)
    whole(copy)
    files = json.loads(unseal(copy / SEALED[2], 'cat'))
    lie = files_there(f'{kind}/{name}', *(f'daily/{other}' for other in reversed(kept['daily'])))
    lacking = [one['path'] for one in files if pool_name(one) not in lie]
    for one in files:
        if pool_name(one) in lie:
            bucket(lie[pool_name(one)], into=copy / pool_name(one))
    if not lacking:
        print(f'brought {kind}/{name} back with its {len(files)} files')
        return 0
    print(f'brought {kind}/{name} back: the database and {len(files) - len(lacking)} of its files')
    print(f'NOT the whole: {len(lacking)} of its {len(files)} files are nowhere in the bucket:')
    print(*(f'  {path}' for path in lacking[:NAMED]), sep='\n')
    if len(lacking) > NAMED:
        print(f'  and {len(lacking) - NAMED} more')
    return 1


def clear_leftovers():
    """What a run that was killed could not take away. Under the lock nobody is at work, so all of it is stale."""
    for folder in pathlib.Path('/run').glob('uwu-copies.*'):
        if folder.is_dir():
            shutil.rmtree(folder)
    if not COPIES.exists():
        return
    # the second database a check stands up, and the folder it stands on
    subprocess.run(['docker', 'rm', '-f', f'{STACK}-return'], capture_output=True)
    for folder in COPIES.iterdir():
        unfinished = STAMP.fullmatch(folder.name) and not (folder / 'SHA256SUMS').exists()
        if unfinished or folder.name.startswith(('uwu-engines.', 'uwu-return.')):
            shutil.rmtree(folder)


def drop_here():
    for old in sorted(one for one in COPIES.iterdir() if STAMP.fullmatch(one.name))[:-KEEP_HERE]:
        shutil.rmtree(old)


# ---- the way back

def here(name=None):
    found = sorted(one.name for one in COPIES.glob('*') if STAMP.fullmatch(one.name)) if COPIES.exists() else []
    if not found or (name and name not in found):
        sys.exit(f'no such copy here; there are {len(found)}')
    whole(COPIES / (name or found[-1]))
    return COPIES / (name or found[-1])


def whole(copy):
    for line in (copy / 'SHA256SUMS').read_text(encoding='ascii').splitlines():
        kept, name = line.split('  ')
        if digest(copy / name) != kept:
            sys.exit(f'{copy.name} is damaged: {name}')


STATE = r"""
select format('select %L || count(*) || '' '' || coalesce(md5(string_agg(md5(t::text), '''' order by md5(t::text) collate "C")), ''-'') from %I.%I t;', 'rows ' || schemaname || '.' || tablename || ' ', schemaname, tablename)
from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1
\gexec
select 'function ' || p.oid::regprocedure || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '-') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('auth', 'public', 'storage') and p.prokind = 'f';
select 'policy ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || md5(coalesce(qual, '') || coalesce(with_check, '')) from pg_policies;
select 'relation ' || c.oid::regclass || ' ' || c.relrowsecurity::text || ' ' || coalesce(c.relacl::text, '-') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('auth', 'public', 'storage') and c.relkind in ('r', 'v');
"""


def state(container):
    return sorted(said('docker', 'exec', '-i', container, 'psql', '-U', 'supabase_admin', '-h', '/var/run/postgresql', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1', input=STATE).splitlines())


def answers(container, seconds=90):
    for _ in range(seconds):
        if not subprocess.run(['docker', 'exec', container, 'pg_isready', '-q', '-U', 'postgres', '-h', 'localhost'], stderr=subprocess.DEVNULL).returncode:
            return
        time.sleep(1)
    sys.exit(f'{container} did not start')


@contextlib.contextmanager
def second_database(copy):
    """One started from the copy, in a folder of its own and with no network. Nothing of it is left at the end."""
    folder, name = pathlib.Path(tempfile.mkdtemp(prefix='uwu-return.', dir=COPIES)), f'{STACK}-return'
    image = said('docker', 'inspect', f'{STACK}-db-1', '--format', '{{.Config.Image}}')
    try:
        folder.chmod(0o755)
        for part, sealed, more in (('pg', SEALED[0], '-xz'), ('custom', SEALED[1], '-x')):
            (folder / part).mkdir()
            unseal(copy / sealed, 'tar', more, '--numeric-owner', '-C', folder / part)
            shutil.copystat(volume('pg' if part == 'pg' else 'pg-custom'), folder / part)
            owner = volume('pg' if part == 'pg' else 'pg-custom').stat()
            os.chown(folder / part, owner.st_uid, owner.st_gid)
        run('docker', 'run', '-d', '--name', name, '--network', 'none', '--memory', '700m', '--shm-size', '128m', '-v', f'{folder}/pg:/var/lib/postgresql/data', '-v', f'{folder}/custom:/etc/postgresql-custom',
            image, 'postgres', '-c', 'config_file=/etc/postgresql/postgresql.conf', '-c', 'shared_buffers=64MB', stdout=subprocess.DEVNULL)
        answers(name)
        yield name
    finally:
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
        shutil.rmtree(folder, ignore_errors=True)


def check(name, same=False, taken_now=False):
    copy, began = here(name), time.monotonic()
    with second_database(copy) as second:
        then, now = state(second), state(f'{STACK}-db-1')
    apart = set(then) ^ set(now)
    print(f'ok   a second database stood up from it in {time.monotonic() - began:.0f} s: {sum(int(one.split()[2]) for one in then if one.startswith("rows "))} rows in {sum(one.startswith("rows ") for one in then)} tables')
    print(f'{"FAIL" if apart and same else "ok  "} {len(then)} lines about it (rows, functions, rules, rights), {len(apart)} not as in the one at work')
    if apart and same:
        print('\n'.join(sorted(apart))[:1500])
    files = json.loads(unseal(copy / SEALED[2], 'cat'))
    # one taken a moment ago may name a file the product has removed since; an older one is never rewritten
    if taken_now:
        top = volume('files')
        if gone := [one for one in files if not (top / one['path']).exists()]:
            files = forget(copy, files, gone)
    lost = [one for one in files if not kept_somewhere(copy, one)]
    print(f'{"FAIL" if lost else "ok  "} every file it names is kept whole: {len(lost)} are not')
    if ENGINES in parts(copy):
        inside = unseal(copy / ENGINES, 'tar', '-tz').decode().split()
        print('ok   the engines in it:', *sorted({one.split('/')[0] for one in inside if one.endswith('/database.sqlite')}))
    return 1 if lost or (apart and same) else 0


def kept_somewhere(copy, one):
    at_work, brought = volume('files') / one['path'], copy / pool_name(one)
    if brought.exists():
        return hashlib.sha256(unseal(brought, 'cat')).hexdigest() == one['digest']
    return at_work.exists() and digest(at_work) == one['digest']


def set_passwords(database):
    """The database comes back with the passwords of the machine it was copied on, and the services hold this one's.
    What an empty volume runs once says them again, from what the database's container was given."""
    # neither the database's log nor ours may keep a statement that holds one; the file turns the first of them off
    done = subprocess.run(['docker', 'exec', database, 'psql', '-U', 'supabase_admin', '-h', '/var/run/postgresql', '-d', 'postgres', '-Xq', '-v', 'ON_ERROR_STOP=1', '-v', 'later=1',
                           '-c', 'set log_min_error_statement = panic', '-f', ROLES], capture_output=True)
    if done.returncode:
        sys.exit("the copy is laid in, but the database did not take the passwords of this server: sign-in, the data API and storage are left stopped")


def come_up(containers):
    """Started is not up: a service that can not sign in starts and fails for ever."""
    ends = time.monotonic() + int(os.environ.get('UWU_UP_WAIT', '120'))
    while down := [one for one in containers if said('docker', 'inspect', one, '--format', '{{.State.Health.Status}}') != 'healthy']:
        if time.monotonic() > ends:
            sys.exit(f"the copy is laid in, but {', '.join(down)} did not come up: see `docker logs {down[0]}`")
        time.sleep(1)


def restore(name, without_lost=False):
    copy = here(name)
    files = json.loads(unseal(copy / SEALED[2], 'cat'))
    lost = [one for one in files if not kept_somewhere(copy, one)]
    if lost and not without_lost:
        sys.exit(f'{len(lost)} of its files are not here: copies.py bring {name}')
    if not subprocess.run(['docker', 'exec', f'{STACK}-db-1', 'pg_isready', '-q'], stderr=subprocess.DEVNULL).returncode:
        print('first, the one at work:', end=' ')
        take()
    began, others = time.monotonic(), [f'{STACK}-{service}-1' for service in ('auth', 'rest', 'storage')]
    run('docker', 'stop', *others, f'{STACK}-db-1', stdout=subprocess.DEVNULL)
    for part, sealed, more in (('pg', SEALED[0], '-xz'), ('pg-custom', SEALED[1], '-x')):
        for old in volume(part).iterdir():
            shutil.rmtree(old) if old.is_dir() and not old.is_symlink() else old.unlink()
        unseal(copy / sealed, 'tar', more, '--numeric-owner', '-C', volume(part))
    for one in files:
        if one not in lost:
            lay(copy, one)
    run('docker', 'start', f'{STACK}-db-1', stdout=subprocess.DEVNULL)
    answers(f'{STACK}-db-1')
    set_passwords(f'{STACK}-db-1')
    run('docker', 'start', *others, stdout=subprocess.DEVNULL)
    come_up(others)
    took = f'in {time.monotonic() - began:.0f} s; files that came after it are still on the disk, unnamed'
    if not lost:
        print(f'restored {name} {took}')
        return 0
    print(f'NOT a whole restore: {name} is laid back without {len(lost)} of its {len(files)} files, {took}')
    print('the database names these, and they are not here:', *(f"  {one['path']}" for one in lost), sep='\n')
    return NOT_WHOLE


def lay(copy, one):
    target = volume('files') / one['path']
    if target.exists() and digest(target) == one['digest']:
        return
    os.umask(0o022)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(unseal(copy / pool_name(one), 'cat'))
    for note, value in one['notes'].items():
        os.setxattr(target, note, value.encode())
    os.umask(0o077)


def sent(kind):
    """The hour a copy of this kind last reached the bucket whole, for watch.py."""
    SENT.mkdir(mode=0o700, exist_ok=True)
    (SENT / kind).touch()


def hourly():
    name, troubles = take(full=False)
    drop_here()  # before the push: a bucket that refuses must not fill the disk with a copy an hour
    push(name, 'hourly')
    return ended('hourly', troubles)


def ended(kind, troubles):
    """The database's copy is safe by now. One that lacks an engine does not count as sent, so watch.py tells of it."""
    if troubles:
        print(*troubles, sep='\n')
        return 1
    sent(kind)
    return 0


def nightly():
    name, troubles = take()
    if check(name, taken_now=True):
        return 1
    drop_here()
    push(name, 'daily')
    return ended('nightly', troubles)


def main(asked):
    os.umask(0o077)
    # one at a time: a nightly copy that takes long must not meet the hourly one, nor either of them a restore
    fcntl.flock(alone, fcntl.LOCK_EX)
    clear_leftovers()
    room.mkdir()
    match asked:
        case ['take']:
            _, troubles = take()
            print(*troubles, sep='\n', end='\n' if troubles else '')
            return 1 if troubles else 0
        case ['hourly']: return hourly()
        case ['nightly']: return nightly()
        case ['list']:
            print('here:', *sorted(one.name for one in COPIES.glob('*Z')))
            for kind, copies in copies_there().items():
                print(f'{kind}:', *copies)
        case ['bring', name] if STAMP.fullmatch(name): return bring(name)
        case ['check', name]: return check(name)
        case ['check', name, '--same']: return check(name, same=True)
        case ['restore', name, '--replace']: return restore(name)
        case ['restore', name, '--replace', '--without-lost-files']: return restore(name, without_lost=True)
        case ['engine', name, container, folder] if STAMP.fullmatch(name): lay_engine(name, container, folder)
        case _: sys.exit(__doc__)


def stop(*_):
    """Ends the run as an error does, so that what it holds is taken away; a second signal does not cut that short."""
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    sys.exit('stopped')


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, stop)
    try:
        sys.exit(main(sys.argv[1:]))
    finally:
        shutil.rmtree(room, ignore_errors=True)
