"""The interim install (`install/install.sh`), run for real by bash on a folder of its own. docker, the engine
inside it and the tools only root may use are stand-ins, so no image is built and no engine is reached.

What is held: the run key the dashboard's "Set up" wrote into the engine stays there when the install runs again
(ADR-105), and only `--new-keys` puts run.key back; what the engine exports of a credential never reaches the
install's output; and the bought address an earlier install wrote stays when an install is given none.
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

INSTALL = Path(__file__).resolve().parents[1] / 'install' / 'install.sh'
HOME_LINE = 'HOME_DIR=/opt/uwu/media'
RUN_KEY_ID, MEDIA_KEY_ID, RESUME_KEY_ID = 'uwuRunKey0000001', 'uwuMediaKey00001', 'uwuResumeKey0001'
DASHBOARD_KEY = 'the run key the dashboard derived'
SEALED = 'sealed-copy-of-the-credential'
"""What the stand-in engine exports of a credential, as n8n exports its encrypted copy: never to be printed."""
PROXY = 'http://203.0.113.7:12323'

# Started by bash -c: the stand-ins go first on the path, and nothing runs unless the stand-in docker is the one
# found, because the real one would build an image and could reach a real engine.
START = r'''
set -eu
if command -v cygpath >/dev/null 2>&1; then shims=$(cygpath -u "$UWU_TEST_SHIMS"); else shims=$UWU_TEST_SHIMS; fi
export PATH="$shims:$PATH"
[ "$(docker --uwu-test-stand-in 2>/dev/null)" = stand-in ] || { echo "the stand-in docker is not first on the path" >&2; exit 99; }
exec bash "$UWU_TEST_INSTALL" "$@"
'''

SHIMS = {
    'docker': r'''#!/usr/bin/env bash
# docker as install.sh calls it, answered inside the test's folder
[ "${1:-}" = --uwu-test-stand-in ] && { echo stand-in; exit 0; }
printf '%s\n' "$*" >> "$UWU_TEST_DIR/docker.log"
case " $* " in
  *" run "*" media python3 -m uwu_media.kept /var/lib/uwu-media "*)
    # the look install.sh takes: the file the add-on brought, over the test's own media home
    while [ "$1" != /var/lib/uwu-media ]; do shift; done
    shift
    [ -f "$UWU_TEST_DIR/look.breaks" ] && { echo 'no such file'; exit 1; }
    cd "$UWU_TEST_ADDON" && exec python3 -m uwu_media.kept "$UWU_TEST_DIR/media-home" "$@" ;;
esac
case ${1:-} in
  compose|logs) exit 0 ;;
  inspect) echo healthy; exit 0 ;;
  exec) shift ;;
  *) echo "the stand-in docker does not know: $1" >&2; exit 97 ;;
esac
while [ $# -gt 0 ]; do
  case $1 in -i) shift ;; -u) shift 2 ;; *) break ;; esac
done
shift  # the engine's container
case ${1:-} in
  n8n) shift; exec python3 "$UWU_TEST_DIR/n8n.py" "$@" ;;
  mktemp) exec mktemp "$UWU_TEST_DIR/in-engine.XXXXXXXXXXXX" ;;
  sh|rm) exec "$@" ;;
  node) shift 2; exec python3 "$UWU_TEST_DIR/doors.py" "$@" ;;
  *) echo "the stand-in engine does not know: $1" >&2; exit 98 ;;
esac
''',
    'install': r'''#!/bin/sh
# install -d [-m MODE] [-o USER] [-g GROUP] FOLDER...: the folders alone, as the test's own user
while [ $# -gt 0 ]; do
  case $1 in
    -d) shift ;;
    -m|-o|-g) shift 2 ;;
    *) mkdir -p "$1"; shift ;;
  esac
done
''',
    'sleep': '#!/bin/sh\n# the engine of a test takes no time: its doors count looks, not seconds\nexit 0\n',
    'chown': '#!/bin/sh\n# only root gives a file away: the test\'s files stay its own\nexit 0\n',
    'openssl': '#!/bin/sh\n# openssl rand -hex 32\nod -An -N32 -tx1 /dev/urandom | tr -d " \\n"\necho\n',
}

ENGINE = '''"""n8n's command line as install.sh uses it, over a file of the credentials the engine holds and one of
its workflows: each workflow's webhook paths, and whether it is published."""
import json
import os
import sys
from pathlib import Path

HERE = Path(os.environ['UWU_TEST_DIR'])
HELD = HERE / 'engine.json'
WORKFLOWS = HERE / 'workflows.json'
WORKFLOW_COMMANDS = ('export:workflow', 'import:workflow', 'publish:workflow', 'unpublish:workflow', 'list:workflow')
# n8n 2.47.3's own words (packages/cli/src/commands/cli-workflow-publisher.ts): what a publish or an unpublish ends with
RESTART = 'Restart n8n to apply this change to a running instance.'
APPLIES = 'A running n8n applies this change shortly. If n8n is stopped, it applies the change when it starts.'
REPUBLISH = ('Republishing a published workflow from the CLI is not supported when the publication service is off. '
             'Unpublish it first, or use the public API on the running instance.')


def workflows(command, options):
    held = json.loads(WORKFLOWS.read_text(encoding='utf-8')) if WORKFLOWS.exists() else {}
    if command == 'import:workflow':
        given = json.loads(Path(options['input']).read_text(encoding='utf-8'))
        for document in given:  # an import leaves what it imports unpublished (import.service.ts)
            paths = [node['parameters']['path'] for node in document['nodes'] if node.get('type') == 'n8n-nodes-base.webhook']
            held[document['id']] = {'name': document['name'], 'paths': paths, 'published': False, 'document': document}
        with open(HERE / 'workflows.log', 'a', encoding='utf-8') as log:
            log.write(json.dumps([document['id'] for document in given]) + '\\n')
        print(f'Successfully imported {len(given)} workflow' + ('s' if len(given) != 1 else ''))
    elif command == 'export:workflow':
        workflow = held.get(options['id'])
        if '--published' not in sys.argv or not workflow or not workflow['published']:
            print('Error exporting workflows. See log messages for details.')
            return 1
        # what n8n 2.47.3 hands back: a line of its own first, then every member it was given among the ones it adds
        added = {'updatedAt': '2026-12-25T22:33:43.511Z', 'versionId': 'b3b310d4', 'nodeGroups': [], 'pinData': None}
        given = workflow.get('document', {})
        print('Error tracking disabled because this release is older than 6 weeks.')
        print(json.dumps([{**added, **dict(reversed(list(given.items()))), 'id': options['id'], 'active': True}]))
    elif command == 'list:workflow':
        for workflow_id, workflow in held.items():
            if options.get('active') is None or workflow['published'] == (options['active'] == 'true'):
                print(workflow_id)
    elif command == 'publish:workflow':
        wanted = options['id']
        print(f'Publishing workflow with ID: {wanted} (current version)')
        if wanted not in held:
            print(f'Workflow "{wanted}" not found.')
            return 1
        if held[wanted]['published']:
            print(REPUBLISH)
            return 1
        taken = {path for other, workflow in held.items() if other != wanted and workflow['published'] for path in workflow['paths']}
        if taken & set(held[wanted]['paths']):
            print('There is a conflict with one of the webhooks.')
            return 1
        held[wanted]['published'] = True
        print(APPLIES if (HERE / 'engine.live').exists() else RESTART)
    else:
        wanted = options['id']
        print(f'Unpublishing workflow with ID: {wanted}')
        if wanted not in held:
            print(f'Workflow "{wanted}" not found.')
            return 1
        held[wanted]['published'] = False
        print('Workflow unpublished successfully')
        print(RESTART)
    WORKFLOWS.write_text(json.dumps(held), encoding='utf-8')
    return 0


def main() -> int:
    command = sys.argv[1]
    options = dict(arg[2:].split('=', 1) for arg in sys.argv[2:] if arg.startswith('--') and '=' in arg)
    held = json.loads(HELD.read_text(encoding='utf-8')) if HELD.exists() else {}
    if command == 'import:credentials':
        given = json.loads(Path(options['input']).read_text(encoding='utf-8'))
        held.update({credential['id']: credential for credential in given})
        HELD.write_text(json.dumps(held), encoding='utf-8')
        with open(HERE / 'imports.log', 'a', encoding='utf-8') as log:
            log.write(json.dumps([credential['id'] for credential in given]) + '\\n')
        print(f'Successfully imported {len(given)} credentials')
    elif command == 'export:credentials':
        if (HERE / 'engine.down').exists():  # its database is away: it fails, and not because the credential is missing
            print('Error exporting credentials. See log messages for details.')
            print('connect ECONNREFUSED 127.0.0.1:5432')
            return 1
        if options.get('id') not in held:  # n8n 2.47.3's own words, read on customer zero
            print('Error exporting credentials. See log messages for details.')
            print('No credentials found with specified filters')
            return 1
        print(json.dumps([{'id': options['id'], 'name': held[options['id']]['name'], 'data': %r}]))
    elif command in WORKFLOW_COMMANDS:
        return workflows(command, options)
    else:
        print(f'the stand-in engine does not know {command}', file=sys.stderr)
        return 3
    return 0


sys.exit(main())
''' % SEALED


DOORS_SEEN = '''"""A look at the engine's doors: a door answers once its workflow is published and the engine has had `deaf`
looks to take it up, the first of them after `stale` looks that the doors from before still answer. What does
not answer is printed, and the look ends with 1."""
import json
import os
import sys
from pathlib import Path

HERE = Path(os.environ['UWU_TEST_DIR'])
with open(HERE / 'looks.log', 'a', encoding='utf-8') as log:
    log.write(' '.join(sys.argv[1:]) + '\\n')
looks = len((HERE / 'looks.log').read_text(encoding='utf-8').splitlines())
deaf = int((HERE / 'deaf').read_text()) if (HERE / 'deaf').exists() else 0
stale = int((HERE / 'stale').read_text()) if (HERE / 'stale').exists() else 0
held = json.loads((HERE / 'workflows.json').read_text(encoding='utf-8'))
open_paths = {path for workflow in held.values() if workflow['published'] for path in workflow['paths']}
closed = [path for path in sys.argv[2::2] if stale < looks <= stale + deaf or path not in open_paths]
if closed:
    print(', '.join(closed))
    sys.exit(1)
'''


WORKFLOW_ID, OLD_FILES_WORKFLOW_ID = 'uwuContentRepost', 'uwuContentRepostClips'
DOORS = ('uwu/content-repost', 'uwu/content-repost/run', 'uwu/content-repost/clip')


def workflow(name: str, *paths: str) -> dict:
    """A workflow document whose only nodes are its doors: what the stand-in engine reads of one."""
    door = {'httpMethod': 'POST', 'authentication': 'jwtAuth'}
    return {'name': name, 'nodes': [{'type': 'n8n-nodes-base.webhook', 'parameters': {'path': path, **door}} for path in paths]}


def find_bash() -> str | None:
    """A bash that runs the script as a server's does. On Windows, the one Git for Windows starts its shell with, found
    from where git or bash is: the bash on the path may be WSL's, which cannot run this Python's stand-ins."""
    if os.name != 'nt':
        return shutil.which('bash')
    for tool in ('git', 'bash'):
        found = shutil.which(tool)
        for folder in Path(found).resolve().parents if found else ():
            if (folder / 'usr' / 'bin' / 'bash.exe').is_file() and (folder / 'bin' / 'bash.exe').is_file():
                return str(folder / 'bin' / 'bash.exe')
    return None


@unittest.skipUnless(find_bash(), 'needs bash: any Linux, or Git for Windows')
class InstallTest(unittest.TestCase):
    def setUp(self) -> None:
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.root = Path(made.name)
        self.home = self.root / 'opt' / 'uwu' / 'media'
        self.shims = self.root / 'shims'
        self.shims.mkdir()
        python = f'#!/bin/sh\nexec {shlex.quote(Path(sys.executable).as_posix())} "$@"\n'
        for name, text in {**SHIMS, 'python3': python}.items():
            self.write(self.shims / name, text).chmod(0o755)
        self.write(self.root / 'n8n.py', ENGINE)
        self.write(self.root / 'doors.py', DOORS_SEEN)
        script = INSTALL.read_bytes().decode('utf-8')
        self.assertEqual(script.count(f'\n{HOME_LINE}\n'), 1, 'the install keeps its home on one line, which the test moves')
        self.write(self.root / 'install.sh', script.replace(f'\n{HOME_LINE}\n', f'\nHOME_DIR={shlex.quote(self.home.as_posix())}\n'))
        self.source = self.root / 'addon'
        for name in ('uwu_media/__init__.py', 'fonts/OFL.txt', 'Dockerfile', 'compose.yaml', 'requirements.txt'):
            (self.source / name).parent.mkdir(parents=True, exist_ok=True)
            self.write(self.source / name, '')
        (self.root / 'media-home').mkdir()
        self.workflow = self.write(self.root / 'templates' / 'n8n-workflow.json', json.dumps(workflow('Long to Shorts', *DOORS)))

    @staticmethod
    def write(path: Path, text: str) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode('utf-8'))  # bytes: a line end Windows adds would break a script
        return path

    def install(self, *extra: str, proxy: str | None = None, stops: bool = False, given: dict[str, str] | None = None) -> str:
        """Run the install as an operator would, and answer what it printed. `stops`: it is expected to stop with an error;
        `given`: more of the operator's settings (UWU_MEDIA_STACK, UWU_ENGINE_NETWORK)."""
        env = {name: value for name, value in os.environ.items() if not name.upper().startswith('UWU_')}
        env.update(UWU_TEST_DIR=self.root.as_posix(), UWU_TEST_SHIMS=self.shims.as_posix(),
                   UWU_TEST_INSTALL=(self.root / 'install.sh').as_posix(), UWU_ENGINE_CONTAINER='uwu-test-engine',
                   UWU_TEST_ADDON=INSTALL.parent.parent.as_posix())
        env.update(given or {})
        if proxy is not None:
            env['UWU_EGRESS_PROXY'] = proxy
        done = subprocess.run([find_bash(), '-c', START, 'install', self.source.as_posix(), self.workflow.as_posix(), *extra],
                              env=env, capture_output=True, encoding='utf-8', errors='replace', timeout=300, check=False)
        said = done.stdout + done.stderr
        if stops:
            self.assertNotIn(done.returncode, (0, 97, 98, 99), said)  # stopped by the install itself, not by a stand-in
        else:
            self.assertEqual(done.returncode, 0, said)
        return said

    def held(self) -> dict:
        return json.loads((self.root / 'engine.json').read_text(encoding='utf-8'))

    def secret(self, credential_id: str) -> str:
        data = self.held()[credential_id]['data']
        return data['value'] if 'value' in data else data['secret']

    def key(self, name: str) -> str:
        return (self.home / name).read_text(encoding='ascii').strip()

    def imported(self) -> list[list[str]]:
        return [json.loads(line) for line in (self.root / 'imports.log').read_text(encoding='utf-8').splitlines()]

    def set_up_from_the_dashboard(self) -> None:
        """What the dashboard's Set up does to the engine: its own run key into the run key credential (`setRunKey`)."""
        held = self.held()
        held[RUN_KEY_ID]['data']['secret'] = DASHBOARD_KEY
        (self.root / 'engine.json').write_text(json.dumps(held), encoding='utf-8')

    def env_file(self) -> dict[str, str]:
        lines = (self.home / 'app' / '.env').read_text(encoding='utf-8').splitlines()
        return dict(line.split('=', 1) for line in lines if '=' in line)

    def engine_workflows(self) -> dict:
        return json.loads((self.root / 'workflows.json').read_text(encoding='utf-8'))

    def engine_runs(self, workflows: dict[str, tuple[bool, tuple[str, ...]]]) -> None:
        """The workflows the engine holds before the install: whether each is published, and its doors."""
        held = {workflow_id: {'name': workflow_id, 'paths': list(paths), 'published': published}
                for workflow_id, (published, paths) in workflows.items()}
        (self.root / 'workflows.json').write_text(json.dumps(held), encoding='utf-8')

    def test_one_workflow_is_installed_and_published_with_all_three_doors(self) -> None:
        said = self.install()
        held = self.engine_workflows()
        self.assertEqual(list(held), [WORKFLOW_ID], 'one workflow, and no other is imported')
        self.assertEqual((held[WORKFLOW_ID]['published'], held[WORKFLOW_ID]['paths']), (True, list(DOORS)))
        self.assertIn(f'installed: workflow {WORKFLOW_ID}', said)

    def test_the_old_second_workflow_is_unpublished_before_the_one_takes_its_doors_and_is_kept(self) -> None:
        # an engine installed before ADR-163: the run's workflow, and a second one answering at /run and /clip
        self.engine_runs({WORKFLOW_ID: (True, DOORS[:1]), OLD_FILES_WORKFLOW_ID: (True, DOORS[1:])})
        self.install()
        held = self.engine_workflows()
        self.assertTrue(held[WORKFLOW_ID]['published'], 'the one workflow holds all three doors')
        self.assertFalse(held[OLD_FILES_WORKFLOW_ID]['published'], 'n8n lets one published workflow hold a path')
        self.assertIn(OLD_FILES_WORKFLOW_ID, held, 'unpublished and kept: deleting it waits for the owner\'s word')
        self.assertEqual([json.loads(line) for line in (self.root / 'workflows.log').read_text(encoding='utf-8').splitlines()], [[WORKFLOW_ID]])

    def asked_of_the_engine(self, command: str) -> int:
        return (self.root / 'docker.log').read_text(encoding='utf-8').count(f'n8n {command}')

    def looks(self) -> list[str]:
        log = self.root / 'looks.log'
        return log.read_text(encoding='utf-8').splitlines() if log.exists() else []

    def test_a_workflow_that_says_what_the_published_one_says_shuts_no_door(self) -> None:
        self.install()
        said = self.install()
        self.assertEqual(self.asked_of_the_engine('import:workflow'), 1, 'an import unpublishes what it replaces')
        self.assertEqual(self.asked_of_the_engine('publish:workflow'), 1)
        self.assertTrue(self.engine_workflows()[WORKFLOW_ID]['published'])
        self.assertIn('not imported again', said)

    def test_a_changed_workflow_is_imported_and_published_again(self) -> None:
        self.install()
        self.write(self.workflow, json.dumps(workflow('Long to Shorts, changed', *DOORS)))
        self.install()
        self.assertEqual(self.engine_workflows()[WORKFLOW_ID]['name'], 'Long to Shorts, changed')
        self.assertTrue(self.engine_workflows()[WORKFLOW_ID]['published'], 'the import unpublishes it, so the publish is never a republish')

    def test_a_change_to_one_step_alone_is_imported(self) -> None:
        self.install()
        document = workflow('Long to Shorts', *DOORS)
        document['nodes'][0]['parameters']['options'] = {'timeout': 5}
        self.write(self.workflow, json.dumps(document))
        self.install()
        self.assertEqual(self.asked_of_the_engine('import:workflow'), 2)

    def test_a_workflow_someone_switched_off_is_imported_and_published(self) -> None:
        self.install()
        self.engine_runs({WORKFLOW_ID: (False, DOORS)})
        self.install()
        self.assertTrue(self.engine_workflows()[WORKFLOW_ID]['published'])

    def test_after_a_change_the_install_ends_once_the_doors_have_stayed_answered(self) -> None:
        (self.root / 'engine.live').touch()
        (self.root / 'deaf').write_text('3')
        said = self.install()
        self.assertIn("the engine answers at the workflow's doors", said)
        self.assertNotIn('does not answer yet', said)
        self.assertEqual(len(self.looks()), 12)  # three looks find them shut, then nine in a row find them open
        self.assertEqual(self.looks()[0], ' '.join(f'POST {path}' for path in DOORS))

    def test_doors_from_before_the_change_are_not_believed(self) -> None:
        (self.root / 'engine.live').touch()
        # the engine reads what its command line left every 15 s: eight looks two seconds apart may all come before it
        (self.root / 'stale').write_text('8')
        (self.root / 'deaf').write_text('2')
        self.install()
        self.assertEqual(len(self.looks()), 19)  # 8 answered, 2 shut, then 9 in a row from the start of the count

    def test_doors_that_stay_shut_are_named(self) -> None:
        (self.root / 'engine.live').touch()
        (self.root / 'deaf').write_text('1000')
        said = self.install()
        self.assertIn(f"does not answer yet at the workflow's doors: {', '.join(DOORS)}", said)
        self.assertNotIn("the engine answers at", said)

    def test_an_unchanged_workflow_is_looked_at_once(self) -> None:
        (self.root / 'engine.live').touch()
        self.install()
        before = len(self.looks())
        self.install()
        self.assertEqual(len(self.looks()) - before, 1)

    def test_a_door_that_asks_for_no_key_is_never_knocked_on(self) -> None:
        (self.root / 'engine.live').touch()
        document = workflow('Long to Shorts', *DOORS)
        del document['nodes'][0]['parameters']['authentication']  # a call to this one would start a run
        self.write(self.workflow, json.dumps(document))
        self.install()
        self.assertEqual(self.looks()[0], ' '.join(f'POST {path}' for path in DOORS[1:]))

    def test_a_publish_the_engine_refuses_stops_the_install_with_the_engines_words(self) -> None:
        self.engine_runs({'someoneElses': (True, DOORS[:1])})  # another workflow already answers at the start door
        said = self.install(stops=True)
        self.assertIn('There is a conflict with one of the webhooks.', said)
        self.assertNotIn('installed:', said)

    def test_the_install_says_when_the_engine_applies_the_workflow_only_once_restarted(self) -> None:
        said = self.install()
        self.assertIn('restart uwu-test-engine when no run is in progress', said)

    def test_an_install_run_again_leaves_the_run_key_the_dashboard_wrote(self) -> None:
        said = self.install()
        self.assertEqual(self.imported(), [[MEDIA_KEY_ID, RESUME_KEY_ID, RUN_KEY_ID]], 'the first install gives the engine all three')
        self.assertEqual(self.secret(RUN_KEY_ID), self.key('run.key'))

        self.set_up_from_the_dashboard()
        said += self.install()
        self.assertEqual(self.secret(RUN_KEY_ID), DASHBOARD_KEY, "the dashboard's key is not taken back")
        self.assertEqual(self.imported()[1], [MEDIA_KEY_ID, RESUME_KEY_ID], 'the other two are imported every time')
        self.assertEqual(self.secret(MEDIA_KEY_ID), self.key('secrets/media.key'))
        self.assertEqual(self.secret(RESUME_KEY_ID), self.key('secrets/media.key'))
        self.assertIn(f'export:credentials --id={RUN_KEY_ID}', (self.root / 'docker.log').read_text(encoding='utf-8'), 'the engine was asked')
        self.assertNotIn(SEALED, said, 'what the engine exported is never printed')

    def test_new_keys_put_run_key_back_into_the_engine(self) -> None:
        self.install()
        first_run_key, first_media_key = self.key('run.key'), self.key('secrets/media.key')
        self.set_up_from_the_dashboard()
        self.install('--new-keys')
        self.assertNotIn(self.key('run.key'), (first_run_key, DASHBOARD_KEY))
        self.assertEqual(self.secret(RUN_KEY_ID), self.key('run.key'))
        self.assertNotEqual(self.key('secrets/media.key'), first_media_key)
        self.assertEqual(self.secret(MEDIA_KEY_ID), self.key('secrets/media.key'))

    def test_an_engine_that_cannot_be_asked_stops_the_install_and_keeps_the_key_it_holds(self) -> None:
        self.install()
        self.set_up_from_the_dashboard()
        (self.root / 'engine.down').touch()
        said = self.install(stops=True)
        self.assertIn('did not say whether it holds a run key', said)
        self.assertEqual(self.secret(RUN_KEY_ID), DASHBOARD_KEY, 'a failure to ask is not taken for an engine without a run key')
        self.assertEqual(len(self.imported()), 1, 'and the install that stopped imported nothing')
        self.assertNotIn(SEALED, said)

    def test_an_install_given_no_bought_address_keeps_the_one_the_last_install_wrote(self) -> None:
        self.install(proxy=PROXY)
        self.assertEqual(self.env_file()['UWU_EGRESS_PROXY'], PROXY)
        self.install()
        self.assertEqual(self.env_file()['UWU_EGRESS_PROXY'], PROXY, 'kept')
        self.install(proxy='http://198.51.100.9:8080')
        self.assertEqual(self.env_file()['UWU_EGRESS_PROXY'], 'http://198.51.100.9:8080', 'and replaced when one is given')

    def test_an_install_run_again_keeps_the_report_address_written_by_hand(self) -> None:
        self.install()
        self.assertEqual((self.env_file()['UWU_REPORT_URL'], self.env_file()['UWU_REPORT_SECRET_FILE']), ('', ''), 'empty until the connection exists')
        env = self.home / 'app' / '.env'
        by_hand = {'UWU_REPORT_URL': 'https://dashboard.example.com/api/runs/report', 'UWU_REPORT_SECRET_FILE': '/run/uwu/report.secret'}
        lines = [line for line in env.read_text(encoding='utf-8').splitlines() if line.split('=', 1)[0] not in by_hand]
        self.write(env, '\n'.join([*lines, *(f'{name}={value}' for name, value in by_hand.items())]) + '\n')
        self.install()
        self.assertEqual({name: self.env_file()[name] for name in by_hand}, by_hand, 'an install run again does not drop them')

    def test_the_settings_of_what_ended_runs_may_keep_are_written_and_kept(self) -> None:
        names = ('UWU_KEPT_RUNS_MAX_GB', 'UWU_KEPT_RUNS_MIN_DAYS')
        self.install()
        self.assertEqual([self.env_file()[name] for name in names], ['', ''], 'empty: the service then takes its own')
        self.install(given={'UWU_KEPT_RUNS_MAX_GB': '20', 'UWU_KEPT_RUNS_MIN_DAYS': '45'})
        self.install()
        self.assertEqual([self.env_file()[name] for name in names], ['20', '45'], 'kept')

    def kept_run(self, run_id: str, accepted_at: float) -> None:
        folder = self.root / 'media-home' / 'runs' / run_id
        (folder / 'out').mkdir(parents=True)
        self.write(folder / 'run.json', json.dumps({'id': run_id, 'acceptedAt': accepted_at}))
        with open(folder / 'out' / 'clip-1.mp4', 'wb') as clip:
            clip.truncate(1024**3)
        (folder / 'ended').touch()
        os.utime(folder / 'ended', (0, 0))

    def docker_asked(self) -> list[str]:
        log = self.root / 'docker.log'
        return log.read_text(encoding='utf-8').splitlines() if log.exists() else []

    def replaced(self) -> bool:
        return any(' up -d ' in line for line in self.docker_asked())

    def test_an_install_that_would_remove_kept_runs_stops_before_it_replaces_the_service(self) -> None:
        self.kept_run('1', 1.0)
        self.kept_run('2', 2.0)
        said = self.install(stops=True, given={'UWU_KEPT_RUNS_MAX_GB': '1'})
        self.assertIn('would go now: 1 runs, 1.0 GB', said)
        self.assertIn('UWU_KEPT_RUNS_AGREED=1', said)
        self.assertFalse(self.replaced())

    def test_an_operator_who_agreed_installs_and_is_shown_the_line(self) -> None:
        self.kept_run('1', 1.0)
        self.kept_run('2', 2.0)
        said = self.install(given={'UWU_KEPT_RUNS_MAX_GB': '1', 'UWU_KEPT_RUNS_AGREED': '1'})
        self.assertIn('would go now: 1 runs', said)
        self.assertTrue(self.replaced())
        self.assertNotIn('AGREED', (self.home / 'app' / '.env').read_text(encoding='utf-8'), 'agreed once, not for good')

    def test_a_first_install_says_nothing_of_kept_runs_and_looks_before_it_starts(self) -> None:
        self.assertNotIn('ended runs', self.install())
        asked = self.docker_asked()
        built = next(n for n, line in enumerate(asked) if ' build ' in f'{line} ')
        looked = next(n for n, line in enumerate(asked) if 'uwu_media.kept' in line)
        started = next(n for n, line in enumerate(asked) if ' up -d ' in line)
        self.assertTrue(built < looked < started, asked)

    def test_kept_runs_that_cannot_be_looked_at_stop_the_install(self) -> None:
        (self.root / 'look.breaks').touch()
        said = self.install(stops=True)
        self.assertIn('could not be looked at', said)
        self.assertFalse(self.replaced())

    def test_a_second_stack_has_its_own_folder_project_and_keys_and_leaves_the_first_alone(self) -> None:
        self.install()
        first_env, first_media_key = self.env_file(), self.key('secrets/media.key')
        review = Path(f'{self.home.as_posix()}-review')
        said = self.install(given={'UWU_MEDIA_STACK': 'review', 'UWU_ENGINE_NETWORK': 'n8n_review'})
        docker = (self.root / 'docker.log').read_text(encoding='utf-8')
        self.assertIn('--project-name uwu-media-review up', docker, 'a compose project of its own')
        self.assertIn('uwu-media-review-media-1', docker, 'and its own container is the one awaited')
        self.assertIn('service uwu-media-review on n8n_review', said)
        stack_env = dict(line.split('=', 1) for line in (review / 'app' / '.env').read_text(encoding='utf-8').splitlines() if '=' in line)
        self.assertEqual((stack_env['UWU_ENGINE_NETWORK'], stack_env['UWU_SECRETS_DIR']), ('n8n_review', f'{review.as_posix()}/secrets'))
        self.assertNotEqual((review / 'secrets' / 'media.key').read_text(encoding='ascii').strip(), first_media_key, 'keys of its own')
        self.assertEqual((self.env_file(), self.key('secrets/media.key')), (first_env, first_media_key), 'the first stack is left as it was')

    def test_a_stack_name_that_is_not_a_plain_name_stops_the_install_before_anything_is_made(self) -> None:
        said = self.install(stops=True, given={'UWU_MEDIA_STACK': '../media'})
        self.assertIn('UWU_MEDIA_STACK', said)
        self.assertFalse((self.root / 'docker.log').exists(), 'nothing was asked of docker')
        self.assertFalse(self.home.exists(), 'and no folder was made')


if __name__ == '__main__':
    unittest.main()
