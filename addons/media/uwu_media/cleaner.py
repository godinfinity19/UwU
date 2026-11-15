"""The voice cleaner's own service: the one place where another's program runs.

What is not the voice (the room, hiss, a fan, breath between words) is turned down by DeepFilterNet3, upstream's
`deep-filter` 0.5.6: one file with its model inside, not maintained since 2023 and published without a checksum
(`docs/research/content-repost-voice-cleanup.md`). So it never runs inside the media service, which holds the
engine's key and the bought address. It runs here, in a second container of the same image that has no network,
no secret and no other volume: all it can see is one folder, and all it can do is turn a sound file left there
into a cleaned one.

The folder is the whole contract (`clips/voice.py` is the other half):

    <name>.wav          a sound to clean, moved in whole (never written in place)
    <name>.clean.wav    the cleaned sound, moved in whole when it is ready
    <name>.failed       left instead when the tool failed or took too long

A job's own file is removed once it has been worked, whatever came of it. Standard library only.
"""
from __future__ import annotations

import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Sequence

FOLDER = Path(os.environ.get('UWU_CLEAN_DIR', '/var/lib/uwu-clean'))
TOOL = os.environ.get('UWU_DEEP_FILTER', '/usr/local/bin/deep-filter')
ATTENUATION_DB = 18
"""How far what is not the voice is turned down. On customer zero's quiet recording 12, 18 and no limit measured
alike, and under added noise no limit measured best; 18 bounds what a wrong call by the model can take away,
which no measurement can see (the prototype's second round)."""
JOB = re.compile(r'[A-Za-z0-9_-]{1,80}\.wav')
"""A job's file name, matched whole: a run's id, a dash and a clip's number. A cleaned file (`x.clean.wav`), a
file still arriving (`x.wav.part`) and a hidden one hold a second dot or begin with one, so none is a job."""
CLEANED_SUFFIX = '.clean.wav'
FAILED_SUFFIX = '.failed'
ARRIVING_SUFFIX = '.part'
ALIVE = '.alive'
"""The file this service touches every few seconds. The asking side reads its age: a folder with no cleaner behind
it is one nobody should wait on."""
ALIVE_EVERY_SECONDS = 3.0
ALIVE_FOR_SECONDS = 20.0  # older than this, and the cleaner is taken for gone
AT_ONCE = 2  # a job keeps one processor busy; a render beside it keeps most of the other five
TIMEOUT_SECONDS = 600.0  # a 100 s section takes about 40 s on customer zero
POLL_SECONDS = 0.25
STALE_SECONDS = 3600.0  # what nobody collected within the hour is removed


def clean_one(job: Path, tool: Sequence[str] = (TOOL,), timeout: float = TIMEOUT_SECONDS) -> bool:
    """Work one job: its cleaned sound beside it, or its failure marker. True when the sound was cleaned."""
    name = job.name[:-len('.wav')]
    out: Path | None = None
    try:
        # a folder of this try's own, under a name nothing else can already hold: hidden, so never a job
        out = Path(tempfile.mkdtemp(prefix=f'.{name}.', dir=job.parent))
        done = subprocess.run([*tool, '--compensate-delay', '--atten-lim-db', str(ATTENUATION_DB), '-o', str(out), str(job)],
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout, check=False)
        cleaned = out / job.name
        if done.returncode == 0 and cleaned.is_file() and cleaned.stat().st_size > 0:
            os.replace(cleaned, job.with_name(name + CLEANED_SUFFIX))
            return True
    except (OSError, subprocess.SubprocessError):
        pass  # a tool that is missing, cannot start or runs past its time has failed this job, and says so below
    finally:
        if out is not None:
            shutil.rmtree(out, ignore_errors=True)
        job.unlink(missing_ok=True)
    job.with_name(name + FAILED_SUFFIX).touch()
    return False


def waiting(folder: Path) -> list[Path]:
    """The jobs in the folder, oldest first. Anything else there is not a job and is never run: a name that is
    not a job's, a folder, a link. A job its run took back while the folder was being read is simply not there."""
    try:
        named = [entry for entry in folder.iterdir() if JOB.fullmatch(entry.name)]
    except OSError:
        return []
    found = []
    for entry in named:
        try:
            facts = entry.lstat()  # the entry itself: a link is never taken for the file it points at
        except OSError:
            continue
        if stat.S_ISREG(facts.st_mode):
            found.append((facts.st_mtime, entry.name, entry))
    return [entry for _, _, entry in sorted(found)]


def sweep(folder: Path, now: float, older_than: float = STALE_SECONDS) -> int:
    """Remove what nobody came back for: results, markers and leftovers past their hour. How many went."""
    gone = 0
    try:
        entries = list(folder.iterdir())
    except OSError:
        return 0
    for entry in entries:
        try:
            if entry.name == ALIVE or now - entry.stat().st_mtime < older_than:
                continue
            shutil.rmtree(entry) if entry.is_dir() and not entry.is_symlink() else entry.unlink()
            gone += 1
        except OSError:
            continue
    return gone


def serve(folder: Path = FOLDER, tool: Sequence[str] = (TOOL,), at_once: int = AT_ONCE) -> None:
    """Work the folder's jobs as they arrive, `at_once` at a time, until the process is stopped."""
    folder.mkdir(parents=True, exist_ok=True)
    busy: dict[str, threading.Thread] = {}
    swept = said_alive = 0.0
    print(f'uwu-media cleaner: watching {folder}, {at_once} at once, turning the rest down {ATTENUATION_DB} dB', flush=True)
    while True:
        if time.time() - said_alive >= ALIVE_EVERY_SECONDS:
            try:
                (folder / ALIVE).touch()
            except OSError:
                pass  # a folder that cannot be written says nothing, and the asking side then waits for nobody
            said_alive = time.time()
        for name in [name for name, thread in busy.items() if not thread.is_alive()]:
            del busy[name]
        for job in waiting(folder):
            if len(busy) >= at_once:
                break
            if job.name not in busy:
                thread = threading.Thread(target=clean_one, args=(job, tool), name=job.name, daemon=True)
                busy[job.name] = thread
                thread.start()
        now = time.time()
        if now - swept > 60:
            sweep(folder, now)
            swept = now
        time.sleep(POLL_SECONDS)


if __name__ == '__main__':
    try:
        serve()
    except KeyboardInterrupt:
        sys.exit(0)
