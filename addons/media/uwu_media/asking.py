"""An ask of the model's gateway, made here for the run's workflow, so that nothing a run lends passes through its engine.

n8n keeps every byte its nodes hand out for as long as it keeps a failed run, and its nightly copies with it. So a
workflow names what it wants sent (`POST /v1/runs/<id>/ask`), and this service reads the lent file, sends it to the
gateway with the run's pass, and hands the workflow the answer alone. Two answers are not the workflow's to hold: what a
chunk of an owner's file was heard as (the whole video's words) and a painted scene (a face). Each is kept with the run,
as a handed file is, and the workflow is told its name and its count or size. `SENT` and `KEPT` name the kinds.
"""

from __future__ import annotations

import json
import random
import secrets
import time
from typing import Callable, Mapping, Pattern

from .runs import HANDED_FILE, HANDED_PICTURES, HANDED_WORDS, Refused, Runs
from .sending import ASK_SECONDS, Answer, is_https_address, send_form

LONGEST_FIELD, MOST_FIELDS = 16 * 1024, 6
SENT = {'.ogg': ('sound', 'audio/ogg'), '.mp3': ('sound', 'audio/mpeg'), '.jpg': ('frame', 'image/jpeg')}
"""What a run may have sent, by the ending of the lent file's name: the form's part it goes as, and its type."""

Send = Callable[[str, bytes, str, float], Answer]
"""Send a body of a content type to an address within so many seconds (`sending.send_form`)."""
AGAIN_AFTER = (5, 15, 30)
"""The waits before a chunk that never arrived is asked for again: a swap of the gateway takes seconds to minutes. Each
is drawn up to a quarter longer, so that a run's chunks do not come back together."""
KNOCKS_WINDOW = 60
"""The wait after a knock turned away, which names none: the gateway counts its knocks by the minute."""
HEARD_AGAIN_WITHIN = 120
"""A chunk whose answer was lost is asked for once more only when that was known within these seconds: a hearing takes
up to two minutes."""
NOT_AGAIN = ('timeout', 'too-long')

def _fields(said: object) -> dict[str, str]:
    if not (isinstance(said, Mapping) and len(said) <= MOST_FIELDS
            and all(name.isascii() and name.isalpha() and len(name) <= 16 and isinstance(value, str)
                    and len(value) <= LONGEST_FIELD for name, value in said.items())):
        raise Refused('bad-request')
    return dict(said)


def _lent(runs: Runs, run_id: str, name: object, suffixes: tuple[str, ...]) -> tuple[str, bytes]:
    """A file the run lends, by its name, of one of these kinds: its name and its bytes."""
    if not (isinstance(name, str) and name.endswith(suffixes)):
        raise Refused('bad-request')
    path = runs.lent_file(run_id, name)
    if path is None:
        raise Refused('not-found')
    try:
        return name, path.read_bytes()
    except OSError:
        raise Refused('not-found') from None  # the run ended meanwhile, and what it lent with it


def form_of(fields: Mapping[str, str], file: tuple[str, bytes]) -> tuple[bytes, str]:
    """The form an ask is sent as, and its type: its fields, and the file as the part `SENT` names for its ending."""
    boundary = f'uwu-{secrets.token_hex(16)}'
    name, data = file
    part, mime = SENT[name[name.rindex('.'):]]
    heads = [(f'name="{field}"', value.encode('utf-8')) for field, value in fields.items()]
    heads.append((f'name="{part}"; filename="{name}"\r\nContent-Type: {mime}', data))
    body = b''.join(f'--{boundary}\r\nContent-Disposition: form-data; {head}\r\n\r\n'.encode('utf-8') + value + b'\r\n'
                    for head, value in heads)
    return body + f'--{boundary}--\r\n'.encode('ascii'), f'multipart/form-data; boundary={boundary}'


def object_of(data: bytes) -> dict[str, object] | None:
    """The JSON object an answer holds, or None for anything else."""
    try:
        said = json.loads(data)
    except ValueError:
        return None
    return said if isinstance(said, dict) else None


def _heard(data: bytes) -> dict[str, object] | None:
    said = object_of(data)
    if said is None:
        return None
    words = said.get('words')
    return {'words': len(words) if isinstance(words, list) else 0}


def _painted(data: bytes) -> dict[str, object] | None:
    return {'bytes': len(data)} if data.startswith(tuple(HANDED_PICTURES)) else None


Told = Callable[[bytes], 'dict[str, object] | None']
KEPT: tuple[tuple[Pattern[str], Told], ...] = ((HANDED_WORDS, _heard), (HANDED_FILE, _painted))
"""What is kept with the run, by the name it is kept under: what the workflow is told of it, None for another kind."""


def _kept_kind(keep: object) -> Told | None:
    """How an answer kept under `keep` is told, or None when none is kept; a name of no kind is refused."""
    if keep is None:
        return None
    told = next((told for name, told in KEPT if isinstance(keep, str) and name.fullmatch(keep)), None)
    if told is None:
        raise Refused('bad-request')
    return told


def _never_taken(answer: Answer) -> bool:
    """Whether nothing was heard, so asking again pays for nothing twice: no connection, a 503 that is not the gateway's
    own word (our server away), or a knock turned away. A spent allowance does not come back within the ask's time."""
    if answer.status == 0:
        return not answer.reached
    if answer.status not in (429, 503):
        return False
    return (object_of(answer.body) or {}).get('refused') in (None, 'knocks')


def _may_be_heard(answer: Answer) -> bool:
    """Whether an answer was lost after the chunk may have been heard, and paid for. Our server says 502 when its
    answer was cut on the way. What the gateway refuses in its own word, it has already asked the model again for."""
    if answer.status == 0:
        return answer.reached and answer.cause not in NOT_AGAIN
    return answer.status >= 500 and not (object_of(answer.body) or {}).get('refused')


def send_ask(send: Send, url: str, form: tuple[bytes, str], who: str, again: bool, *, seconds: float = ASK_SECONDS,
             pause: Callable[[float], object] | None = None) -> Answer:
    """The ask, sent once, or where `again` allows for as long as it is worth it within the ask's one time, `seconds`:
    what was never taken after each of `AGAIN_AFTER`, what may have been heard once more. `pause` is how the wait
    between two tries is spent, and a true answer from it ends them: whoever asked is gone. Why nothing answered and
    every new try are logged, never the address: the pass is in it."""
    began = time.monotonic()
    answer = send(url, *form, seconds)
    waits, heard_again = list(AGAIN_AFTER), False
    while True:
        if answer.status == 0:
            print(f'{who} got no answer: {answer.cause} ({answer.fault})', flush=True)
        if again and waits and _never_taken(answer):
            wait = waits.pop(0) * (1 + random.random() / 4)
            wait = max(wait, answer.retry_after or (KNOCKS_WINDOW if answer.status == 429 else 0))
        elif again and not heard_again and _may_be_heard(answer) and time.monotonic() - began < HEARD_AGAIN_WITHIN:
            heard_again = True
            wait = max(AGAIN_AFTER[0], answer.retry_after)
        else:
            return answer
        left = seconds - (time.monotonic() - began) - wait
        if left <= 0:
            return answer
        print(f'{who}: asked again in {wait:.0f} s, after {answer.status or answer.cause}', flush=True)
        if (pause or time.sleep)(wait):
            return answer
        answer = send(url, *form, left)


def ask(runs: Runs, run_id: str, said: object, send: Send) -> tuple[int, dict[str, object]]:
    """What the workflow asked for, `{url, fields, file, lines?, keep?}`: `file` and `lines` name files the run lends,
    and `keep` the name the answer is kept under. The gateway's status comes back with its answer, or, for an answer
    kept, with what `KEPT` tells of it; a refusal keeps nothing, and no answer at all is a 502 with its cause."""
    asked = said if isinstance(said, Mapping) else {}
    url, fields, keep = asked.get('url'), _fields(asked.get('fields')), asked.get('keep')
    if not is_https_address(url):
        raise Refused('bad-request')
    told_of = _kept_kind(keep)
    file = _lent(runs, run_id, asked.get('file'), tuple(SENT))
    if asked.get('lines') is not None:
        fields['lines'] = _lent(runs, run_id, asked.get('lines'), ('.json',))[1].decode('utf-8')
    shape = fields.get('shape', '')
    who = f'run {run_id}: the ask for {shape if shape.isalpha() else "another kind"}'
    answer = send_ask(send, url, form_of(fields, file), who, again=told_of is _heard)
    status, data = answer.status, answer.body
    if status == 0:
        return 502, {'error': 'unreachable', 'cause': answer.cause}
    if told_of is not None and status < 400:  # what was to be kept and is not goes back without its body
        told = told_of(data) if status == 200 else None
        if told is None:
            return 502, {'error': 'bad-answer'}
        runs.hand(run_id, keep, data)
        return 200, {'kept': keep, **told}
    said_back = object_of(data)
    if said_back is None:
        return status if status >= 400 else 502, {'error': 'bad-answer'}
    return status, said_back
