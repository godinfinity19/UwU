"""Start the media service: read the settings, pick up what a restart cut short, and listen."""

from __future__ import annotations

import sys

from . import VERSION
from .api import serve
from .engine import ResumeError, resume
from .kinds import kinds
from .reporting import ControlPlane, EventLog, Outlets
from .runs import Run, Runs
from .settings import SettingsError, load, prepare_home

LAST_EVENT_SECONDS = 60
"""How long a run's last event may take to reach the control plane before the engine is woken anyway."""


def main() -> int:
    try:
        settings = load()
        prepare_home(settings.home)
    except SettingsError as error:
        print(f'settings: {error}', file=sys.stderr, flush=True)
        return 2
    log = EventLog(settings.home)
    plane = ControlPlane(settings.report_url, settings.report_secret) if settings.report_url and settings.report_secret else None

    # the log and the control plane each hear on their own: a disk that is full does not silence the other
    tell = Outlets(log.write, *([plane.hear] if plane else [])).tell

    def woken(run: Run, step: str | None, body: dict[str, object]) -> bool:
        """Wake the run's wait, the one named `step` for a stepped run. False when the engine never took it."""
        try:
            return bool(run.resume_url) and resume(settings.engine_url, str(run.resume_url), settings.key, body, suffix=step)
        except ResumeError:
            return False

    def ended(run: Run) -> None:
        if plane and not plane.settle(run.id, LAST_EVENT_SECONDS):
            print(f'run {run.id}: its last event did not reach the control plane', flush=True)
        call = run.end_call()
        if call is not None and not woken(run, *call):
            print(f'run {run.id}: the engine did not take its end; its wait will run out', flush=True)

    def stage_done(run: Run, body: dict[str, object]) -> None:
        if not woken(run, str(body['step']), body):
            print(f'run {run.id}: the engine did not take the end of a stage; the run waits for its next one', flush=True)

    runs = Runs(settings.home, kinds(settings.egress_proxy), tell, ended, wake=stage_done)
    cut_short = runs.recover()  # says their ends at once; their workflows are woken while the service listens
    runs.start()
    reports_to = 'control-plane' if plane else 'here'
    print(f'uwu-media {VERSION} listening on {settings.port}; reports go to: {reports_to}; runs a restart cut short: {cut_short}', flush=True)
    serve(settings.port, settings.key, runs)
    return 0


if __name__ == '__main__':
    sys.exit(main())
