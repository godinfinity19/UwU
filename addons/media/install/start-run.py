#!/usr/bin/env python3
"""Start a run of the content-repost workflow from the engine's own server, and follow it to its end.

The operator's stand-in for the dashboard's "run now" until the control plane can reach the engine
(ISSUES INF-13). Run as root on the engine's server:

    start-run.py check
    start-run.py clips <YouTube link>

It asks the engine, as the control plane will: with a token signed with the run key that expires in a
minute. The key is read from its file, never from a command line, and is never sent. Then it prints each
report the media service wrote for that run until the run ends.

That key, `run.key`, opens the doors only until the dashboard's "Set up" writes its own run key into the
engine (ADR-105); after that the engine refuses this tool's token, and runs are started from the dashboard.
`install.sh --new-keys` puts run.key back into the engine, and the dashboard's Set up is then needed again.

The engine's container is read as `install.sh` reads it: `UWU_ENGINE_CONTAINER`, or `n8n-n8n-1` without
it. An install given another container needs the same variable here.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# the add-on's own folder is put on the path first
from uwu_media.runs import FINISHED  # noqa: E402
from uwu_media.settings import DEFAULT_HOME  # noqa: E402
from uwu_media.token import bearer  # noqa: E402

RUN_KEY_FILE = '/opt/uwu/media/run.key'
DEFAULT_ENGINE_CONTAINER = 'n8n-n8n-1'
SERVICE_CONTAINER = 'uwu-media-media-1'
WEBHOOK_PATH = '/webhook/uwu/content-repost'
GIVE_UP_AFTER_SECONDS = 3 * 60 * 60


def engine_container() -> str:
    return os.environ.get('UWU_ENGINE_CONTAINER') or DEFAULT_ENGINE_CONTAINER


def engine_address() -> str:
    """The engine's address on its Docker network: its port is not published on the host."""
    template = '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}'
    found = subprocess.run(['docker', 'inspect', '-f', template, engine_container()], capture_output=True, text=True, check=True)
    return f'http://{found.stdout.split()[0]}:5678'


def request_body(kind: str, link: str | None) -> bytes:
    """What the engine is sent: the kind of run, and for clips the link the customer pasted."""
    return json.dumps({'kind': kind, **({'input': {'link': link}} if link else {})}).encode()


def ask(kind: str, link: str | None = None) -> dict[str, object]:
    key = open(RUN_KEY_FILE, encoding='ascii').read().strip()
    body = request_body(kind, link)
    request = urllib.request.Request(engine_address() + WEBHOOK_PATH, data=body, method='POST')
    request.add_header('content-type', 'application/json')
    for name, value in bearer(key, 'run').items():
        request.add_header(name, value)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=30) as answer:
            return json.loads(answer.read())
    except urllib.error.HTTPError as error:
        raise SystemExit(f'the engine answered {error.code}: {error.read()[:300].decode(errors="replace")}')


def events(run_id: str) -> list[dict[str, object]]:
    """The run's log so far. The service may be writing its last line right now: a line that cannot be read yet
    is passed over, and shown once it is whole."""
    path = f'{DEFAULT_HOME}/runs/{run_id}/events.jsonl'
    read = subprocess.run(['docker', 'exec', SERVICE_CONTAINER, 'cat', path], capture_output=True, text=True, check=False)
    entries = []
    for line in read.stdout.splitlines():
        try:
            entries.append(json.loads(line))
        except ValueError:
            continue
    return entries


def line(entry: dict[str, object]) -> str:
    event = entry['event']
    stages = ' '.join(
        f"{stage['id']}:{stage['state']}" + (f"@{stage['fraction']:.2f}" if 'fraction' in stage else '')
        for stage in event['progress']['stages']
    )
    return f"{entry['at']} seq {event['progress']['seq']:>3} {event['status']:<9} {stages}" + (f"  error: {event['error']}" if event['error'] else '')


def main() -> int:
    kind = sys.argv[1] if len(sys.argv) > 1 else 'check'
    answer = ask(kind, sys.argv[2] if len(sys.argv) > 2 else None)
    run_id = str(answer.get('runId'))
    print(f'run {run_id} accepted: {json.dumps(answer)}', flush=True)
    shown, began = 0, time.monotonic()
    while time.monotonic() - began < GIVE_UP_AFTER_SECONDS:
        entries = events(run_id)
        for entry in entries[shown:]:
            print(line(entry), flush=True)
        shown = len(entries)
        if entries and entries[-1]['event']['status'] in FINISHED:
            return 0 if entries[-1]['event']['status'] == 'succeeded' else 1
        time.sleep(1)
    print('gave up waiting for the run to end', file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())
