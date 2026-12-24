"""The gates of a stepped run (ADR-163): each stage waits until the engine's workflow asks for it.

A stepped run is conducted by its workflow. Every stage of the run is a node there, and the node asks this service
for its stage; the stage starts only then, and when it ends it wakes that node's own wait with what it found. So
the order of the stages and the decision to go on belong to the workflow the owner reads, while the run's heavy
state (its sections, its sounds, the cleaner's jobs) stays here between stages.

A stage is asked for once, in the plan's order. Asked again it is answered as known, so an engine that tries a
call again starts nothing twice. Once the gates are closed (the run ended, or its workflow let it go) no stage is
let through.

A stage whose work failed for a reason that may pass by itself is opened again (ADR-165): its workflow waits as
long as it chooses and asks for the stage's next try, by its number. Only that one try is let through, so a call
of an earlier try that arrives late is still answered as known.
"""

from __future__ import annotations

import threading
from typing import Sequence

ASKED, KNOWN = 'asked', 'known'
"""What asking for a stage can answer besides a refusal: let through now, or already let through."""
MOST_TRIES = 6
"""How many tries of one stage are let through. Its workflow says which try is its last and how long it waits
between them; this is the number no workflow goes past, whatever it says."""


class Steps:
    def __init__(self, names: Sequence[str], tries: int = MOST_TRIES) -> None:
        self._names = list(names)
        self._tries = tries
        self._let = [0] * len(self._names)
        """How many tries of each stage have been let through."""
        self._open = (0, 1)
        """The one stage that may be asked for now, and which try of it: every stage before it has been let through."""
        self._closed = False
        self._turn = threading.Condition()

    def ask(self, name: str, attempt: int = 1) -> str:
        """Let a stage's try through: `asked` the first time, in its turn; `known` when it already was. Otherwise the
        plain word of the refusal: `unknown-step`, `out-of-order` (not the one try that may be asked for now), or
        `ended`."""
        with self._turn:
            if name not in self._names:
                return 'unknown-step'
            index = self._names.index(name)
            if attempt <= self._let[index]:
                return KNOWN
            if self._closed:
                return 'ended'
            if (index, attempt) != self._open:
                return 'out-of-order'
            self._let[index] = attempt
            self._open = (index + 1, 1)
            self._turn.notify_all()
            return ASKED

    def wait(self, name: str, seconds: float, attempt: int = 1) -> bool:
        """Wait until a stage's try is let through. False when it is not within `seconds`, or the gates are closed."""
        index = self._names.index(name)
        with self._turn:
            self._turn.wait_for(lambda: self._closed or self._let[index] >= attempt, seconds)
            return self._let[index] >= attempt and not self._closed

    def again(self, name: str) -> int | None:
        """Open a stage to be asked for once more, and answer the number of the try that may now be asked for.
        None when it will not be: the stage has had its tries, or the gates are closed."""
        index = self._names.index(name)
        with self._turn:
            if self._closed or self._let[index] >= self._tries:
                return None
            self._open = (index, self._let[index] + 1)
            return self._let[index] + 1

    @property
    def closed(self) -> bool:
        """Whether no stage is let through any more."""
        with self._turn:
            return self._closed

    def close(self) -> None:
        """Let no stage through from now on, and free whoever waits at a gate."""
        with self._turn:
            self._closed = True
            self._turn.notify_all()
