"""A section's voice, cleaned before it is mastered: the media service's half of the cleaner's contract.

The cleaning itself is done in a container of its own with no network (`uwu_media/cleaner.py`, which says why).
This side hands a section's sound over through the folder the two share, collects the cleaned sound, and takes
it only when it is the same sound on the same clock: as long as its source to within a tenth of a second and
not one sample off it. A voice that fails that, or that never comes back, is not used: the clip is mastered
from the section's own sound, as before there was a cleaner, and says so in its checks.

Ported from the content-repost prototype's `voice.py`, whose figures are in
`docs/research/content-repost-voice-cleanup.md`. numpy is asked for only where sound is compared.
"""
from __future__ import annotations

import os
import shutil
import threading
import time
import wave
from pathlib import Path
from typing import Any

from ..cleaner import ALIVE, ALIVE_FOR_SECONDS, ARRIVING_SUFFIX, CLEANED_SUFFIX, FAILED_SUFFIX, FOLDER, JOB
from ..runs import Failed
from .media import FFMPEG, run

RATE = 48000
LAG_REACH = 4800  # a tenth of a second either way is far more than any filter's delay
LAG_SECONDS = 20.0
MOST_MISSING = RATE // 10  # the tool drops its last few hundredths of a second; a section's end is never inside a clip
WAIT_SECONDS = 300.0  # for a voice handed over minutes before it is needed
POLL_SECONDS = 0.25


def _numpy() -> Any:
    try:
        import numpy
    except ImportError:
        raise Failed('voice-off') from None
    return numpy


def extract(media: Path, wav: Path, *, log: Path | None = None) -> None:
    """The sound as one 48 kHz channel on the container's clock, so cut times mean the same in it."""
    run(FFMPEG + ['-i', str(media), '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', str(RATE), '-c:a', 'pcm_s16le', str(wav)], log=log)


def samples(wav: Path) -> Any:
    """A 16-bit mono 48 kHz WAV as floats; Failed('voice-off') for any other."""
    numpy = _numpy()
    try:
        with wave.open(str(wav), 'rb') as reader:
            if (reader.getnchannels(), reader.getsampwidth(), reader.getframerate()) != (1, 2, RATE):
                raise Failed('voice-off')
            return numpy.frombuffer(reader.readframes(reader.getnframes()), dtype=numpy.int16).astype(numpy.float32) / 32768.0
    except (OSError, EOFError, wave.Error):
        raise Failed('voice-off') from None


def lag(reference: Any, other: Any) -> int:
    """How many samples `other` runs behind `reference` (negative: ahead), read from the middle of both."""
    numpy = _numpy()
    span = int(min(len(reference), len(other), LAG_SECONDS * RATE))
    if span < 2:
        raise Failed('voice-off')
    start = (min(len(reference), len(other)) - span) // 2
    a, b = reference[start:start + span], other[start:start + span]
    size = 1 << (2 * span - 1).bit_length()
    match = numpy.fft.irfft(numpy.fft.rfft(b, size) * numpy.conj(numpy.fft.rfft(a, size)), size)
    return int(numpy.argmax(numpy.concatenate([match[-LAG_REACH:], match[:LAG_REACH + 1]]))) - LAG_REACH


def accept(noisy: Path, cleaned: Path, target: Path) -> None:
    """Write `target`, the cleaned voice at its source's exact length, when it sits on its source's clock.
    Failed('voice-off') when it runs a sample off it or is not its length: a voice off the picture is not used."""
    numpy = _numpy()
    before, after = samples(noisy), samples(cleaned)
    missing = len(before) - len(after)
    if not 0 <= missing <= MOST_MISSING or lag(before, after) != 0:
        raise Failed('voice-off')
    whole = numpy.concatenate([after, numpy.zeros(missing, dtype=numpy.float32)])
    with wave.open(str(target), 'wb') as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(RATE)
        writer.writeframes((numpy.clip(whole, -1.0, 1.0) * 32767.0).round().astype(numpy.int16).tobytes())


class Jobs:
    """The folder shared with the cleaner, from the side that asks."""

    def __init__(self, folder: Path = FOLDER) -> None:
        self._folder = folder

    def open(self) -> bool:
        """Whether a cleaner is there to be asked: the folder can be written, and the cleaner said it was alive
        within the last seconds. On a server installed without one, or whose cleaner has stopped, nothing is
        asked and nothing is waited for."""
        try:
            said = (self._folder / ALIVE).stat().st_mtime
        except OSError:
            return False
        return time.time() - said <= ALIVE_FOR_SECONDS and os.access(self._folder, os.W_OK | os.X_OK)

    def ask(self, name: str, noisy: Path) -> bool:
        """Leave `noisy` for the cleaner under `name`. It arrives whole or not at all; False when it could not be left."""
        if not JOB.fullmatch(f'{name}.wav') or not self.open():
            return False
        arriving = self._folder / f'{name}.wav{ARRIVING_SUFFIX}'
        try:
            self.forget(name)
            shutil.copyfile(noisy, arriving)
            os.replace(arriving, self._folder / f'{name}.wav')
        except OSError:
            arriving.unlink(missing_ok=True)
            return False
        return True

    def collect(self, name: str, target: Path, timeout: float = WAIT_SECONDS, stop: threading.Event | None = None) -> bool:
        """Wait for `name`'s cleaned sound and move it to `target`. False when the cleaner failed it, did not
        answer in time, or the wait was told to `stop` (the run has ended): the caller goes on without it."""
        cleaned, failed = self._folder / f'{name}{CLEANED_SUFFIX}', self._folder / f'{name}{FAILED_SUFFIX}'
        until = time.monotonic() + timeout
        while True:
            try:
                if cleaned.is_file():
                    shutil.copyfile(cleaned, target)
                    return True
            except OSError:
                return False
            if failed.exists() or time.monotonic() >= until or not self.open():
                return False  # failed, late, or the cleaner went away while its answer was waited for
            if stop is None:
                time.sleep(POLL_SECONDS)
            elif stop.wait(POLL_SECONDS):
                return False

    def forget(self, name: str) -> None:
        """Remove whatever of `name` is still in the folder: a run leaves nothing behind it there."""
        for suffix in ('.wav', f'.wav{ARRIVING_SUFFIX}', CLEANED_SUFFIX, FAILED_SUFFIX):
            try:
                (self._folder / f'{name}{suffix}').unlink(missing_ok=True)
            except OSError:
                continue
