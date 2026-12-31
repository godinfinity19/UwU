"""The spelling of a run's caption lines, asked of the model's gateway while the run goes on with its own work.

What is burned into a clip is what the recogniser heard, and it misspells about seven spoken Egyptian words in a
hundred: the right word in the wrong letters. The model that writes a clip's words hears the same sound and is asked
for the letters alone. Which of its answers is a respelling and which is another word is the gateway's to judge; a
line comes back here whole, under the number it was sent with, and keeps the times it was heard at.

The service asks by itself, as it does for a file (`handover`): nothing that is said passes through the workflow, which
only hands the words stage an address and a sealed pass. An ask runs beside the run on a thread of its own, touches the
network and never the run's folder, and has until its own deadline: a clip whose answer is late, wrong or missing is
burned as it was heard."""

import json
import threading
import time
from concurrent.futures import CancelledError, Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Mapping

from .asking import Send, form_of, object_of, send_ask
from .sending import is_https_address, send_form

SHAPE = 'spelling'
"""What the gateway is asked for."""
ASK_SECONDS = 120.0
"""How long after it was asked a clip's correction is still waited for, its tries and its turn in the queue included."""
AT_ONCE = 3
"""How many clips' corrections are asked for at the same moment."""
LONGEST_PASS = 2000
LONGEST_LINE = 400
"""The longest a line may come back, in letters: as long as the gateway takes one."""


@dataclass(frozen=True)
class Gateway:
    """Where a run's corrections are asked for, and the pass that lets this run ask. The pass is never printed."""

    url: str
    sealed: str = field(repr=False)


@dataclass(frozen=True)
class Corrected:
    """What a clip's correction came to: the lines it changed by their numbers, and how many corrections were made and
    how many the gateway refused."""

    texts: Mapping[int, str]
    corrected: int
    refused: int


def gateway_of(handed: Mapping[str, object]) -> Gateway | None:
    """The gateway a stage was handed for the spelling, as `{spell: {url, pass}}`, or None. Anything else there asks
    for nothing: captions as they were heard are a finished clip, so it is never the run's failure."""
    spell = handed.get('spell')
    if not isinstance(spell, Mapping):
        return None
    url, sealed = spell.get('url'), spell.get('pass')
    if not is_https_address(url) or not isinstance(sealed, str) or not 0 < len(sealed) <= LONGEST_PASS:
        return None
    return Gateway(str(url), sealed)


class Corrections:
    """The corrections of one run's clips, each asked for once with `ask` and read once with `of`."""

    def __init__(self, run_id: str, send: Send = send_form) -> None:
        self._run_id, self._send = run_id, send
        self._closed = threading.Event()
        self._asks = ThreadPoolExecutor(max_workers=AT_ONCE, thread_name_prefix='clip-spelling')
        self._asked: dict[int, tuple[float, Future[Corrected | None]]] = {}

    def ask(self, n: int, gateway: Gateway, sound: bytes, said: Mapping[str, object]) -> None:
        """Ask for clip `n`'s correction from its `sound` (an Ogg file) and its lines (`captions.spoken`)."""
        deadline = time.monotonic() + ASK_SECONDS
        self._asked[n] = deadline, self._asks.submit(self._answer, n, gateway, sound, said, deadline)

    def of(self, n: int) -> Corrected | None:
        """Clip `n`'s correction, waited for until its deadline; None when none was asked for or none came."""
        if n not in self._asked:
            return None
        deadline, answer = self._asked[n]
        try:
            return answer.result(timeout=max(0.0, deadline - time.monotonic()))
        except (TimeoutError, CancelledError):
            print(f'run {self._run_id}: clip {n}: its spelling came too late', flush=True)
        except Exception as error:  # an extra of the clip's: whatever broke, the clip is burned as it was heard
            print(f'run {self._run_id}: clip {n}: its spelling was not asked for: {type(error).__name__}', flush=True)
        return None

    def close(self) -> None:
        """Ask for nothing more: the run has ended, and a wait before another try ends with it."""
        self._closed.set()
        self._asks.shutdown(wait=False, cancel_futures=True)

    def _answer(self, n: int, gateway: Gateway, sound: bytes, said: Mapping[str, object], deadline: float) -> Corrected | None:
        left = deadline - time.monotonic()
        if left <= 0:
            return None
        fields = {'pass': gateway.sealed, 'shape': SHAPE, 'lines': json.dumps(said, ensure_ascii=False)}
        who = f'run {self._run_id}: the ask for {SHAPE}, clip {n}'
        answer = send_ask(self._send, gateway.url, form_of(fields, (f'clip-{n}-sound.ogg', sound)), who, again=True,
                          seconds=left, pause=self._closed.wait)
        corrected = _corrected(answer.body, said) if answer.status == 200 else None
        if corrected is None:
            print(f'{who}: nothing to use in the answer ({answer.status or answer.cause})', flush=True)
        else:
            print(f'run {self._run_id}: clip {n}: {corrected.corrected} put right, {corrected.refused} left as heard', flush=True)
        return corrected


def _corrected(body: bytes, said: Mapping[str, object]) -> Corrected | None:
    """What an answer changes in the lines that were sent, or None for an answer that is not about them. A line that
    could not be burned where it was heard is left as it was."""
    answer, lines = object_of(body) or {}, said['lines']
    changed = answer.get('lines')
    if answer.get('n') != said['n'] or not isinstance(changed, list) or not isinstance(lines, list):
        return None
    texts = {line['i']: line['text'] for line in changed if _is_line(line, len(lines))}
    return Corrected(texts, _count(answer.get('corrected')), _count(answer.get('refused')))


def _is_line(line: object, last: int) -> bool:
    """Whether a line of an answer has the number of one that was sent, and a text that is one line of a caption."""
    if not isinstance(line, Mapping):
        return False
    i, text = line.get('i'), line.get('text')
    return (type(i) is int and 1 <= i <= last and isinstance(text, str) and bool(text.strip())
            and len(text) <= LONGEST_LINE and len(text.splitlines()) == 1)


def _count(value: object) -> int:
    return value if type(value) is int and value >= 0 else 0
