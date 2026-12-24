"""When a test may remove its runs' folder. A run's status says it has ended while its result, its log and its end's
mark are still being written, and Windows removes no file that is open. Closing the run is the last thing done for it."""

import threading

from uwu_media.runs import Refused, Run, Runs


class ClosingRuns(Runs):
    """`Runs` that says which runs it has closed."""

    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, **kwargs)
        self._closing = threading.Condition()
        self._closed: set[str] = set()

    def _close(self, run: Run) -> None:
        super()._close(run)
        with self._closing:
            self._closed.add(run.id)
            self._closing.notify_all()

    def wait_closed(self, run_id: str, timeout: float = 5.0) -> bool:
        """Wait until this service has closed a run. False when it has not within `timeout` seconds."""
        with self._closing:
            return self._closing.wait_for(lambda: run_id in self._closed, timeout)


def release(runs: ClosingRuns, *run_ids: str) -> None:
    """Let a test's runs go and wait until each is closed: a run left at its gate would hold its thread for
    GATE_SECONDS, and one still ending would write into a folder being removed. An id the service does not know is
    passed over; a run that is not closed in time fails the test."""
    for run_id in run_ids:
        try:
            runs.abandon(run_id)
        except Refused as refusal:
            if refusal.code == 'not-found':
                continue
            if refusal.code not in ('ended', 'not-stepped'):  # neither can be let go, and both still have to close
                raise
        if not runs.wait_closed(run_id):
            raise AssertionError(f'run {run_id} was not closed in time')
