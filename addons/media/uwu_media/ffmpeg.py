"""Running ffmpeg, and hearing how far it is.

Always a list of arguments, never a shell line: nothing a run was asked for can become a command. ffmpeg's
own messages go to a file in the run's folder and never into an event, because they name paths.
"""

from __future__ import annotations

import re
import subprocess
import threading
from pathlib import Path
from typing import Callable

from .runs import Failed

VERSION_LINE = re.compile(r'^(?:ffmpeg|ffprobe) version (\S+)')
ENCODER_LINE = re.compile(r'^\s[VAS][A-Z.]{5}\s+(\S+)')


def version(tool: str) -> str | None:
    """The tool's version, or None when it is not installed or does not answer."""
    try:
        answer = subprocess.run([tool, '-version'], capture_output=True, text=True, timeout=10, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    found = VERSION_LINE.match(answer.stdout)
    return found.group(1) if answer.returncode == 0 and found else None


def encoders() -> set[str]:
    """The names of the encoders this ffmpeg was built with."""
    try:
        answer = subprocess.run(['ffmpeg', '-hide_banner', '-encoders'], capture_output=True, text=True, timeout=10, check=False)
    except (OSError, subprocess.SubprocessError):
        return set()
    return {found.group(1) for line in answer.stdout.splitlines() if (found := ENCODER_LINE.match(line))}


def reading(line: str) -> tuple[str, float] | None:
    """One line of ffmpeg's `-progress` output as (what, how much): seconds written, or frames written."""
    key, _, value = line.strip().partition('=')
    try:
        if key in ('out_time_us', 'out_time_ms'):  # both are microseconds: the second is misnamed in ffmpeg itself
            return 'seconds', int(value) / 1_000_000
        if key == 'frame':
            return 'frames', float(int(value))
    except ValueError:
        return None
    return None


def run(args: list[str], seconds: float, on_fraction: Callable[[float], None], log: Path, timeout: float) -> float:
    """Run ffmpeg to its end, saying how far it is as it goes. Answers the frames it wrote.

    `seconds` is the length of what is being written, the whole that a fraction is taken of.
    """
    command = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', *args]
    frames = 0.0
    with open(log, 'ab') as errors:
        try:
            process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=errors, text=True)
        except OSError:
            raise Failed('ffmpeg-missing') from None
        timed_out = threading.Event()

        def stop() -> None:
            timed_out.set()
            process.kill()

        watch = threading.Timer(timeout, stop)
        watch.start()
        try:
            with process:  # closes its pipe and waits for it, however the block is left
                assert process.stdout is not None
                try:
                    for line in process.stdout:
                        found = reading(line)
                        if found and found[0] == 'frames':
                            frames = found[1]
                        elif found and seconds > 0:
                            on_fraction(min(1.0, found[1] / seconds))
                except BaseException:
                    process.kill()  # nobody is listening any more: it is stopped, not waited for to its end
                    raise
            code = process.returncode
        finally:
            watch.cancel()
    if timed_out.is_set():
        raise Failed('ffmpeg-timeout')
    if code != 0:
        raise Failed('ffmpeg-stopped')
    return frames
