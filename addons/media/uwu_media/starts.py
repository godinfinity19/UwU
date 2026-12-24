"""Start keys: two starts under one key begin one run (ADR-202, an idempotency key).

Every execution of the engine has an id of its own, so a start asked for again after its answer was lost comes to this
service as another run. Whoever asks for a start may name it with a key inside its input (`start`): the first run
taken under a key is the key's run for as long as this service remembers it, any later start under the key is refused
(`already-started`), and the key asks about its run as the run's own id does. That is how a caller learns what became
of a start it had no answer to, before it asks again.

The key says which start this is, never what is asked: a start asked for again with other input is still the first
one, since a caller may write its lines anew each time it asks (a hooks run's are a model's).
"""

from __future__ import annotations

import re
from typing import Mapping

START = 'start'
"""The member of a run's input that carries its key. No kind is handed it."""
START_KEY = re.compile(r'start-[0-9a-f]{32}')
"""A key as the control plane makes one: a shape no execution id of an engine has."""


def is_start_key(value: object) -> bool:
    return isinstance(value, str) and START_KEY.fullmatch(value) is not None


class Starts:
    """Which run each key began. Not locked: whoever holds the runs calls it under the lock it takes them under."""

    def __init__(self) -> None:
        self._runs: dict[str, str] = {}

    def has(self, key: str | None) -> bool:
        return key in self._runs

    def keep(self, key: str | None, run_id: str) -> None:
        """The run `run_id` began under `key`, or under none. An id the engine gave again is the new run's alone."""
        self.forget(run_id)
        if key is not None:
            self._runs[key] = run_id

    def read_back(self, about: Mapping[str, object]) -> None:
        """Keep the key of a run a restart found on disk, from what its folder says of it (`run.json`)."""
        key, run_id = about.get(START), about.get('id')
        if is_start_key(key) and isinstance(run_id, str):
            self._runs[str(key)] = run_id

    def forget(self, run_id: str) -> None:
        self._runs = {key: known for key, known in self._runs.items() if known != run_id}

    def run_of(self, asked: str) -> str:
        """The id of the run asked about by its key; anything that is no key known here as it came."""
        return self._runs.get(asked, asked)
