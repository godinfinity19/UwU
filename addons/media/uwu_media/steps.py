"""The gates of a stepped run (ADR-163): each stage waits until the engine's workflow asks for it.

A stepped run is conducted by its workflow. Every stage of the run is a node there, and the node asks this service
for its stage; the stage starts only then, and when it ends it wakes that node's own wait with what it found. So
the order of the stages and the decision to go on belong to the workflow the owner reads, while the run's heavy
state (its sections, its sounds, the cleaner's jobs) stays here between stages.

A stage is asked for once, in the plan's order. Asked again it is answered as known, so an engine that tries a
call again starts nothing twice. Once the gates are closed (the run ended, or its workflow let it go) no stage is
let through.
"""

from __future__ import annotations

import threading
from typing import Sequence

ASKED, KNOWN = 'asked', 'known'
"""What asking for a stage can answer besides a refusal: let through now, or already let through."""


class Steps:
    def __init__(self, names: Sequence[str]) -> None:
        self._names = list(names)
        self._next = 0
        """The index of the one stage that may be asked for now: every stage before it has been."""
        self._closed = False
        self._turn = threading.Condition()

    def ask(self, name: str) -> str:
        """Let a stage through: `asked` the first time, in its turn; `known` when it already was. Otherwise the plain
        word of the refusal: `unknown-step`, `out-of-order` (a stage before it has not been asked for), or `ended`."""
        with self._turn:
            if name not in self._names:
                return 'unknown-step'
            index = self._names.index(name)
            if index < self._next:
                return KNOWN
            if self._closed:
                return 'ended'
            if index > self._next:
                return 'out-of-order'
            self._next += 1
            self._turn.notify_all()
            return ASKED

    def wait(self, name: str, seconds: float) -> bool:
        """Wait until a stage is let through. False when it is not within `seconds`, or the gates are closed."""
        index = self._names.index(name)
        with self._turn:
            self._turn.wait_for(lambda: self._closed or self._next > index, seconds)
            return self._next > index and not self._closed

    def close(self) -> None:
        """Let no stage through from now on, and free whoever waits at a gate."""
        with self._turn:
            self._closed = True
            self._turn.notify_all()
