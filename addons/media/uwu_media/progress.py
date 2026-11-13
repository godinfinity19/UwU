"""A run's stages and what is said about them (ADR-098).

This is the producer's half of the progress contract. A report is the whole state of the run's stages,
every time, with a number that rises: the control plane keeps the newest and draws the bar from it. This
side never computes a percentage. It states facts: the stages in order, the seconds each is expected to
take on this server, which one is running, how far it is, and how long it has taken.

The other half is `app/src/lib/progress/` in the control plane; the names a stage may have are in
`stages.json`, which both sides read.
"""

from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass
from typing import Callable, Iterable

NAME = re.compile(r'[a-z][a-z0-9-]{0,31}')
"""Matched whole (`fullmatch`): a pattern's `$` also matches before a final line break, which would let one through."""
MAX_STAGES = 40
MAX_EXPECTED_SECONDS = 86_400
MAX_ELAPSED_SECONDS = 172_800
MAX_ITEMS = 99
"""The control plane's own bounds (`app/src/lib/progress/schema.ts`). It refuses a whole event, status and all,
for one number outside them, and the sender does not try a refused event again. So a plan that would break
them is refused here, where it is a programming error and not a run that never shows."""


class PlanError(Exception):
    """The plan was used in a way a run cannot go: a programming error, never a customer's."""


@dataclass
class Stage:
    id: str
    expected: float
    """Seconds this stage is expected to take on this server."""
    state: str = 'pending'
    fraction: float | None = None
    """How far a running stage is, 0 to 1. None for a stage that cannot measure itself."""
    n: int | None = None
    of: int | None = None
    """Which item of several the stage works on: clip 2 of 3."""
    started: float | None = None
    elapsed: float | None = None

    def said(self, now: float) -> dict[str, object]:
        """The stage as the contract names it: nothing else leaves this service."""
        out: dict[str, object] = {'id': self.id, 'expected': round(self.expected, 1), 'state': self.state}
        if self.fraction is not None and self.state in ('running', 'failed'):
            out['fraction'] = round(self.fraction, 4)
        elapsed = now - self.started if self.state == 'running' and self.started is not None else self.elapsed
        if elapsed is not None:
            out['elapsed'] = round(min(MAX_ELAPSED_SECONDS, max(0.0, elapsed)), 1)
        if self.n is not None and self.of is not None:
            out['n'], out['of'] = self.n, self.of
        return out

    @staticmethod
    def cut_short(said: dict[str, object]) -> 'Stage':
        """A stage read back from the last report of a run that a restart cut short: what was running has failed."""
        state = 'failed' if said.get('state') == 'running' else str(said.get('state'))
        number = lambda key: said[key] if isinstance(said.get(key), (int, float)) else None  # noqa: E731
        return Stage(
            id=str(said.get('id')),
            expected=float(number('expected') or 0.0),
            state=state,
            fraction=number('fraction'),
            n=number('n'),
            of=number('of'),
            elapsed=number('elapsed'),
        )


def _items_fit(stage: Stage) -> bool:
    if stage.n is None and stage.of is None:
        return True
    return isinstance(stage.n, int) and isinstance(stage.of, int) and 1 <= stage.n <= stage.of <= MAX_ITEMS


class Plan:
    """The stages of one run, worked one at a time, and the reports about them.

    One thread works the run while another sends a report on a beat, so every method takes the lock.
    """

    def __init__(self, stages: Iterable[Stage], clock: Callable[[], float] = time.monotonic, seq: int = 0) -> None:
        """`seq` is the last number already used: a run picked up after a restart goes on counting from it."""
        self._stages = list(stages)
        names = [stage.id for stage in self._stages]
        if not 1 <= len(names) <= MAX_STAGES or len(set(names)) != len(names) or not all(NAME.fullmatch(name) for name in names):
            raise PlanError('a plan needs 1 to 40 stages with distinct, plain names')
        if any(not 0 <= stage.expected <= MAX_EXPECTED_SECONDS for stage in self._stages):
            raise PlanError('a stage is expected to take between no time and a day')
        if any(not _items_fit(stage) for stage in self._stages):
            raise PlanError('a stage that works through items says which of how many, from 1 to 99')
        self._clock = clock
        self._lock = threading.Lock()
        self._seq = seq

    def _running(self) -> Stage | None:
        return next((stage for stage in self._stages if stage.state == 'running'), None)

    def start(self, stage_id: str) -> None:
        with self._lock:
            stage = next((s for s in self._stages if s.id == stage_id), None)
            if stage is None or stage.state != 'pending' or self._running() is not None:
                raise PlanError(f'stage {stage_id!r} cannot start now')
            stage.state, stage.started = 'running', self._clock()

    def at(self, fraction: float) -> None:
        """How far the running stage is. It never goes back within a stage."""
        with self._lock:
            stage = self._running()
            if stage is None:
                raise PlanError('no stage is running')
            stage.fraction = max(stage.fraction or 0.0, min(1.0, max(0.0, fraction)))

    def _end(self, state: str) -> None:
        stage = self._running()
        if stage is None:
            raise PlanError('no stage is running')
        stage.state = state
        stage.elapsed = self._clock() - (stage.started or self._clock())

    def done(self) -> None:
        with self._lock:
            self._end('done')

    def failed(self) -> None:
        with self._lock:
            self._end('failed')

    def skip(self, stage_id: str) -> None:
        with self._lock:
            stage = next((s for s in self._stages if s.id == stage_id), None)
            if stage is None or stage.state != 'pending':
                raise PlanError(f'stage {stage_id!r} cannot be skipped now')
            stage.state = 'skipped'

    def stopped_in(self) -> str | None:
        """The stage a run stopped in: the failed one, or the one still running when the run was cut short."""
        with self._lock:
            stage = next((s for s in self._stages if s.state in ('failed', 'running')), None)
            return stage.id if stage else None

    def names(self) -> list[str]:
        return [stage.id for stage in self._stages]

    def report(self) -> dict[str, object]:
        """The whole state, numbered. Each call is a newer report than the one before."""
        with self._lock:
            self._seq += 1
            now = self._clock()
            return {'seq': self._seq, 'stages': [stage.said(now) for stage in self._stages]}
