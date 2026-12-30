"""The Long to Shorts contract, driven through a throwaway engine's own doors as the dashboard drives them (run.sh).

Each scenario starts a run with a token signed with the run key (as `run-key.ts` signs one), follows it through the
run door until it ends, and then reads what the engine kept in its own database: the executions it saved and the
ledger's lines; and, of runs that failed after their sound was lent, looks through everything the engine holds for
that sound and those words. Python's standard library only; run as root on the engine's server, beside run.sh.

    scenarios.py <run.key> <the engine's database.sqlite>
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ENGINE = 'http://127.0.0.1:5679'
DOOR = f'{ENGINE}/webhook/uwu/content-repost'
SOUND_MARK = b'uwu-the-owners-sound-7f3a'
"""What every sound the stand-in lends holds (stand_in.py), and every word of it: neither may stay in the engine."""
FRAME_MARK, SCENE_MARK = b'uwu-the-presenters-face-7f3a', b'uwu-a-painted-face-7f3a'
"""What every frame it lends and every scene its model paints holds: no picture may stay in the engine either."""
WORD_MARK = b'uwuSpokenByTheOwner7f3a'
MODEL = {'url': 'https://gateway.invalid/api/engine-model', 'pass': 'v2.contract-pass'}
"""A gateway no engine can reach: a run's asks of the model are made by the service, which the stand-in plays."""
LEDGER_COLUMN = 'seconds_render'
FOLLOW_SECONDS = 180
STAGES = ('fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store')
TIMED = ('seconds_read', 'seconds_choose', 'seconds_fetch', 'seconds_words', 'seconds_presenter', 'seconds_render',
         'seconds_check', 'seconds_keep')

ENDS = ('succeeded', 'failed', 'cancelled')
failures: list[str] = []


def check(ok: bool, what: str) -> None:
    print(f'{"ok  " if ok else "FAIL"} {what}', flush=True)
    if not ok:
        failures.append(what)


def _part(value: object) -> str:
    return base64.urlsafe_b64encode(json.dumps(value, separators=(',', ':')).encode()).rstrip(b'=').decode()


def token(key: str, purpose: str) -> str:
    issued = int(time.time())
    signing = f"{_part({'alg': 'HS256', 'typ': 'JWT'})}.{_part({'sub': purpose, 'iat': issued, 'exp': issued + 60})}"
    signature = hmac.new(key.encode(), signing.encode(), hashlib.sha256).digest()
    return f'{signing}.{base64.urlsafe_b64encode(signature).rstrip(b"=").decode()}'


def door(key: str, path: str, body: dict[str, object], purpose: str) -> tuple[int, bytes, float]:
    request = urllib.request.Request(f'{DOOR}{path}', data=json.dumps(body).encode(), method='POST',
                                     headers={'content-type': 'application/json', 'authorization': f'Bearer {token(key, purpose)}'})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=30) as answer:
            return answer.status, answer.read(), time.monotonic() - started
    except urllib.error.HTTPError as error:
        return error.code, error.read(), time.monotonic() - started


def said(body: bytes) -> dict[str, object]:
    try:
        value = json.loads(body)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def follow(key: str, run_id: str) -> dict[str, object]:
    """The run as the run door tells it, once it has ended, asked once a second as the dashboard asks."""
    deadline = time.monotonic() + FOLLOW_SECONDS
    view: dict[str, object] = {}
    while time.monotonic() < deadline:
        status, body, _ = door(key, '/run', {'runId': run_id}, 'view')
        view = said(body) if status == 200 else {}
        if view.get('status') in ENDS:
            return view
        time.sleep(1)
    return view


class Engine:
    """What the engine kept, read from its database as it runs (read-only)."""

    def __init__(self, path: str) -> None:
        self._home = Path(path).parent
        self._db = sqlite3.connect(f'file:{path}?mode=ro', uri=True, timeout=10)

    def _ledger_table(self) -> str | None:
        for (name,) in self._db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'data_table_user_%'"):
            columns = [row[1] for row in self._db.execute(f'PRAGMA table_info("{name}")')]
            if LEDGER_COLUMN in columns:
                return name
        return None

    def line(self, run_id: str) -> dict[str, object] | None:
        table = self._ledger_table()
        if table is None:
            return None
        cursor = self._db.execute(f'SELECT * FROM "{table}" WHERE run = ?', (int(run_id),))
        row = cursor.fetchone()
        return dict(zip([c[0] for c in cursor.description], row)) if row else None

    def record(self, run_id: str) -> str:
        """What the engine keeps of an execution's nodes: what each handed out, and its error."""
        row = self._db.execute('SELECT data FROM execution_data WHERE executionId = ?', (int(run_id),)).fetchone()
        return str(row[0]) if row else ''

    def holding(self, mark: bytes) -> list[str]:
        """The files of the engine's data folder that hold `mark`, as it is or in base64: its database, its log of
        changes and every file it keeps a node's bytes in."""
        forms = [mark, *(base64.b64encode((mark * 4)[start:start + 36]) for start in range(3))]
        found = []
        for path in sorted(self._home.rglob('*')):
            if path.is_file():
                held = path.read_bytes()
                if any(form in held for form in forms):
                    found.append(str(path.relative_to(self._home)))
        return found

    def execution(self, run_id: str) -> tuple[str, int] | None:
        """An execution the engine keeps. n8n 2.47.3 marks one it will not keep with `deletedAt` the moment it ends
        (`ExecutionPersistence.deleteInFlightExecution`) and its pruner removes it at its next look."""
        row = self._db.execute('SELECT status, finished FROM execution_entity WHERE id = ? AND deletedAt IS NULL',
                               (int(run_id),)).fetchone()
        return (row[0], row[1]) if row else None


def settled(engine: Engine, run_id: str, wants_line: bool) -> dict[str, object] | None:
    """The run's line, once the engine has written it (the error workflow writes a failed run's a moment later)."""
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        line = engine.line(run_id)
        if line is not None or (not wants_line and time.monotonic() > deadline - 20):
            return line
        time.sleep(1)
    return engine.line(run_id)


def start(key: str, kind: str, given: dict[str, object], model: dict[str, str] | None = None) -> tuple[int, dict[str, object], float]:
    status, body, took = door(key, '', {'kind': kind, 'input': given, **({'model': model} if model else {})}, 'run')
    return status, said(body), took


def scenario_succeeds(key: str, engine: Engine) -> None:
    status, answer, took = start(key, 'clips', {'stage_seconds': 1, 'quality': 'fhd', 'count': 2})
    run_id = str(answer.get('runId', ''))
    check(status == 202 and run_id.isdigit(), f'a clips run is started: {status} {answer}')
    check(took < 3, f'the start door answers before the run\'s waits ({took:.1f} s)')
    check(answer.get('stages') == list(STAGES), 'the start door names the eight stages in order')
    view = follow(key, run_id)
    check(view.get('status') == 'succeeded', f'it succeeds: {view.get("status")} {view.get("error")}')
    stages = view.get('progress', {}).get('stages', []) if isinstance(view.get('progress'), dict) else []
    check([s.get('state') for s in stages] == ['done'] * 8, 'every stage is done')
    status, body, _ = door(key, '/clip', {'runId': run_id, 'name': 'clip-1.mp4'}, 'clip')
    check(status == 200 and body == b'stand-in clip 1', f'the clip door hands over clip 1 whole ({status}, {len(body)} bytes)')
    status, body, _ = door(key, '/clip', {'runId': run_id, 'name': 'clip-9.mp4'}, 'clip')
    check(status == 404 and said(body).get('error') == 'not-found', f'a clip the run did not make is not found ({status})')
    line = settled(engine, run_id, True)
    check(line is not None, 'the run is written in the ledger')
    if line:
        check(line.get('outcome') == 'succeeded' and line.get('stopped_at') == '', f'as succeeded: {line.get("outcome")}')
        check(line.get('clips') == 2 and line.get('dropped') == 0, f'with its clips: {line.get("clips")} made, {line.get("dropped")} dropped')
        check(line.get('quality') == 'fhd' and line.get('asked') == 2, f'with what it was asked: {line.get("quality")}, {line.get("asked")}')
        check(all(isinstance(line.get(c), (int, float)) for c in TIMED), 'with each stage\'s seconds')
        check(isinstance(line.get('seconds'), (int, float)) and line['seconds'] >= 8, f'and its whole time: {line.get("seconds")} s')
    check(engine.execution(run_id) is None, 'its execution is not kept')


def scenario_fails(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 1, 'fail_at': 'render'})
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('status') == 'failed' and view.get('error') == 'render: injected', f'a run that fails at render ends so: {view.get("error")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'failed' and line.get('stopped_at') == 'render',
          f'its line says where it stopped: {line and (line.get("outcome"), line.get("stopped_at"), line.get("error"))}')
    check(line is not None and line.get('error') == 'render: injected', 'in the service\'s own word')
    check(line is not None and isinstance(line.get('seconds_render'), (int, float)) and line.get('seconds_check') is None,
          'with the seconds of the stages it reached, and none after')
    kept = engine.execution(run_id)
    check(kept is not None and kept[0] == 'error', f'its execution is kept, as failed: {kept}')


def scenario_let_go(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 1, 'refuse_step': 'words'})
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('status') == 'failed' and view.get('error') == 'words: abandoned',
          f'a run whose workflow failed is let go where it waited: {view.get("error")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'failed' and line.get('stopped_at') == 'words',
          f'its line says where it stopped: {line and (line.get("stopped_at"), line.get("error"))}')
    kept = engine.execution(run_id)
    check(kept is not None and kept[0] == 'error', f'its execution is kept, as failed: {kept}')


def send_file(key: str, run_id: str, data: bytes) -> int:
    """A run's whole file in one stretch, through the source door as the dashboard sends it."""
    request = urllib.request.Request(f'{DOOR}/source?runId={run_id}&offset=0&total={len(data)}', data=data, method='POST',
                                     headers={'content-type': 'application/octet-stream', 'authorization': f'Bearer {token(key, "source")}'})
    with urllib.request.urlopen(request, timeout=30) as answer:
        return answer.status


def keeps_nothing_of_the_clips(engine: Engine, run_id: str, stopped: str, ran: tuple[str, ...]) -> None:
    """A run that failed keeps its record and its error, and nothing it lent or had painted: no sound, no word and no
    picture, anywhere."""
    kept = engine.execution(run_id)
    check(kept is not None and kept[0] == 'error', f'its execution is kept, as failed: {kept}')
    record = engine.record(run_id)
    check(stopped in record, f'with its error: {stopped}')
    for node in ran:
        check(node in record, f'and what "{node}" did')
    time.sleep(3)  # what a node handed out is written behind the run
    sound, words = engine.holding(SOUND_MARK), engine.holding(WORD_MARK)
    check(not sound, f'none of its sound is anywhere in the engine\'s data: {sound[:4]}')
    check(not words, f'and none of its words: {words[:4]}')
    pictures = engine.holding(FRAME_MARK) + engine.holding(SCENE_MARK)
    check(not pictures, f'and no frame or painted scene: {pictures[:4]}')


def scenario_failed_clips_keep_no_sound(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'count': 2, 'fail_at': 'store'}, MODEL)
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('error') == 'store: injected', f'a run that lent its clips and failed at the end: {view.get("error")}')
    settled(engine, run_id, True)
    keeps_nothing_of_the_clips(engine, run_id, 'store: injected', ('Write the hook', 'Design the idea', 'Paint the scene', 'clip-2-scene'))


def scenario_failed_hearing_keeps_no_sound(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'source': 'owner-file', 'fail_at': 'pick'}, MODEL)
    run_id = str(answer.get('runId', ''))
    check(status == 202, f'a run on its owner\'s file is started: {status} {answer}')
    check(send_file(key, run_id, b'the whole file of a video' * 40) == 200, 'its file is sent through the source door')
    view = follow(key, run_id)
    check(view.get('error') == 'pick: injected', f'a run whose chunks were heard and that failed: {view.get("error")}')
    settled(engine, run_id, True)
    keeps_nothing_of_the_clips(engine, run_id, 'pick: injected', ('Hear the chunk', 'heard-2'))


def stand_in(view: dict[str, object]) -> dict[str, object]:
    """What the stand-in says back of a clips run that succeeded: what it was given and how often its first stage was tried."""
    result = view.get('result')
    said = result.get('standIn') if isinstance(result, dict) else None
    return said if isinstance(said, dict) else {}


def clips_of(view: dict[str, object]) -> int:
    result = view.get('result')
    clips = result.get('clips') if isinstance(result, dict) else None
    return len(clips) if isinstance(clips, list) else -1


def scenario_quick(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 0})
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('status') == 'succeeded', f'stages that end before their waits are reached still wake them: {view.get("status")} {view.get("error")}')
    said = stand_in(view)
    check(said.get('quality') == 'max' and clips_of(view) == 3 and said.get('seconds') is None,
          f'a run that names no quality, count or length is given the recipe\'s: {said.get("quality")}, {clips_of(view)} clips, length {said.get("seconds")}')
    check(said.get('tries') == 1, f'and its first stage is asked for once: {said.get("tries")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'succeeded', 'and the run is written as succeeded')
    check(line is not None and line.get('quality') == 'max' and line.get('asked') == 3,
          f'with what it was made with: {line and (line.get("quality"), line.get("asked"))}')


def scenario_asked_again(key: str, engine: Engine) -> None:
    """The contract's engine has its Recipe set to ask again after 5 seconds (run.sh), as often as the document says."""
    status, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'count': 1, 'again': 2, 'seconds': 180})
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('status') == 'succeeded', f'a first stage that may not be read yet is asked for again until it is: {view.get("status")} {view.get("error")}')
    said = stand_in(view)
    check(said.get('tries') == 3, f'once for each time it said so, and once more: {said.get("tries")} tries')
    check(said.get('seconds') == 180, f'and what the request names reaches the service as it came: length {said.get("seconds")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'succeeded', 'the run is written as succeeded')
    check(line is not None and isinstance(line.get('seconds'), (int, float)) and line['seconds'] >= 14,
          f'having waited between its tries, longer each time (5 s, then 10 s): {line and line.get("seconds")} s in all')
    check(engine.execution(run_id) is None, 'its execution is not kept')


def scenario_asked_too_often(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'again': 9})
    run_id = str(answer.get('runId', ''))
    view = follow(key, run_id)
    check(view.get('status') == 'failed' and view.get('error') == 'fetch-info: stand-in-not-yet',
          f'a first stage that is never ready stops the run at the recipe\'s last try, in the service\'s own word: {view.get("error")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'failed' and line.get('stopped_at') == 'fetch-info',
          f'its line says where it stopped: {line and (line.get("stopped_at"), line.get("error"))}')
    check(line is not None and isinstance(line.get('seconds'), (int, float)) and line['seconds'] >= 29,
          f'after four tries, having waited 5, 10 and 15 seconds between them: {line and line.get("seconds")} s in all')
    kept = engine.execution(run_id)
    check(kept is not None and kept[0] == 'error', f'its execution is kept, as failed: {kept}')


def scenario_burn(key: str, engine: Engine) -> None:
    status, answer, took = start(key, 'hooks', {'stage_seconds': 1})
    run_id = str(answer.get('runId', ''))
    check(status == 202 and took < 3, f'a burn is started ({status}, {took:.1f} s)')
    view = follow(key, run_id)
    check(view.get('status') == 'succeeded', f'a burn is worked in one piece: {view.get("status")}')
    check(settled(engine, run_id, False) is None, 'and has no line in the ledger')


def scenario_started_again(key: str, engine: Engine) -> None:
    """A start asked for again under its key, as the dashboard asks after an answer was lost (ADR-202)."""
    for kind in ('clips', 'hooks'):
        name = f'start-{secrets.token_hex(16)}'
        given: dict[str, object] = {'stage_seconds': 1, 'start': name}
        status, answer, _ = start(key, kind, given)
        run_id = str(answer.get('runId', ''))
        check(status == 202 and run_id != '', f'a {kind} start under a key begins a run ({status}, run {run_id})')
        status, answer, _ = start(key, kind, given)
        check(status == 409 and answer.get('error') == 'already-started', f'the same start again begins none: {status} {answer}')
        status, body, _ = door(key, '/run', {'runId': name}, 'view')
        check(status == 200 and said(body).get('runId') == run_id, f'and the run door answers for the key with its run ({status}, {said(body).get("runId")})')
        check(follow(key, run_id).get('status') == 'succeeded', 'which the refusal left at its work')


def cancel(key: str, run_id: str) -> tuple[int, dict[str, object]]:
    """A run asked to stop, through the cancel door as the dashboard asks."""
    status, body, _ = door(key, '/cancel', {'runId': run_id}, 'cancel')
    return status, said(body)


def scenario_cancelled(key: str, engine: Engine) -> None:
    _, answer, _ = start(key, 'clips', {'stage_seconds': 3, 'count': 2})
    run_id = str(answer.get('runId', ''))
    time.sleep(4)  # its second stage is at work, and its workflow waits for that stage
    status, answer = cancel(key, run_id)
    check(status == 202 and answer.get('status') == 'stopping', f'a run at work is asked to stop: {status} {answer}')
    check(said(door(key, '/run', {'runId': run_id}, 'view')[1]).get('stopping') is True, 'and is stopping until it has')
    view = follow(key, run_id)
    check(view.get('status') == 'cancelled' and not view.get('error'), f'it ends as cancelled: {view.get("status")} {view.get("error")}')
    check(view.get('result') == {}, f'with nothing it made: {view.get("result")}')
    status, answer = cancel(key, run_id)
    check(status == 200 and answer.get('status') == 'cancelled', f'asked again it says so: {status} {answer}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'cancelled' and line.get('error') == '',
          f'its line says cancelled, with no error: {line and (line.get("outcome"), line.get("error"))}')
    kept = engine.execution(run_id)
    check(kept is not None and kept[0] == 'error', f'its execution stopped at once, which the engine calls an error: {kept}')


def scenario_cancelled_before_its_file(key: str, engine: Engine) -> None:
    _, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'source': 'owner-file'}, MODEL)
    run_id = str(answer.get('runId', ''))
    check(cancel(key, run_id)[0] in (200, 202), 'a run that waits for its owner\'s file is asked to stop')
    view = follow(key, run_id)
    check(view.get('status') == 'cancelled', f'it ends as cancelled: {view.get("status")}')
    line = settled(engine, run_id, True)
    check(line is not None and line.get('outcome') == 'cancelled', f'its line says so: {line and line.get("outcome")}')


def scenario_not_to_cancel(key: str, engine: Engine) -> None:
    status, answer = cancel(key, '999999')
    check(status == 404 and answer.get('error') == 'not-found', f'a run nobody started cannot be stopped: {status} {answer}')
    _, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'count': 1})
    run_id = str(answer.get('runId', ''))
    check(follow(key, run_id).get('status') == 'succeeded', 'a run that finished')
    status, answer = cancel(key, run_id)
    check(status == 409 and answer.get('error') == 'ended', f'cannot be stopped any more: {status} {answer}')


def scenario_spelling_is_handed_over(key: str, engine: Engine) -> None:
    _, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'count': 1}, MODEL)
    handed = stand_in(follow(key, str(answer.get('runId', '')))).get('spell')
    check(handed == {'url': MODEL['url'], 'pass': MODEL['pass']}, 'the words stage is handed the gateway\'s address and the run\'s pass')
    _, answer, _ = start(key, 'clips', {'stage_seconds': 0, 'count': 1})
    check(stand_in(follow(key, str(answer.get('runId', '')))).get('spell') is None, 'and nothing for a run without a pass')


def scenario_unknown(key: str, engine: Engine) -> None:
    status, answer, _ = start(key, 'nonsense', {})
    check(400 <= status < 500 and answer.get('error') == 'unknown-kind', f'a kind the service does not know is refused: {status} {answer}')
    status, body, _ = door(key, '/run', {'runId': '999999'}, 'view')
    check(status == 404 and said(body).get('error') == 'not-found', f'a run nobody started is not found ({status})')


def main() -> int:
    key = Path(sys.argv[1]).read_text(encoding='ascii').strip()
    engine = Engine(sys.argv[2])
    for scenario in (scenario_succeeds, scenario_fails, scenario_let_go, scenario_quick, scenario_asked_again, scenario_asked_too_often,
                     scenario_burn, scenario_started_again, scenario_unknown,
                     scenario_cancelled, scenario_cancelled_before_its_file, scenario_not_to_cancel, scenario_spelling_is_handed_over,
                     scenario_failed_clips_keep_no_sound, scenario_failed_hearing_keeps_no_sound):
        print(f'== {scenario.__name__.removeprefix("scenario_")}', flush=True)
        scenario(key, engine)
    print(f'{len(failures)} failed' if failures else 'every check passed', flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
