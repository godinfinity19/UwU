"""A section's voice, cleaned before it is mastered: the media service's half of the cleaner's contract.

The cleaning itself is done in a container of its own with no network (`uwu_media/cleaner.py`, which says why).
This side hands a section's sound over through the folder the two share, collects the cleaned sound, and takes
it only when it is the same sound on the same clock: as long as its source to within a tenth of a second and
not one sample off it. A voice that fails that, or that never comes back, is not used: the clip is mastered
from the section's own sound, as before there was a cleaner, and says so in its checks.

The cleaner runs another's program, so what comes back from it is bounded before a byte of it is read: an
answer is taken only under a name a sound was left under, only when it is a file of its own (never a link, a
folder or a pipe), and only when it is no larger than the sound it answers.

Ported from the content-repost prototype's `voice.py`, whose figures are in
`docs/research/content-repost-voice-cleanup.md`. numpy is asked for only where sound is compared.
"""
from __future__ import annotations

import os
import shutil
import stat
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
WAIT_SECONDS = 300.0  # from when a sound is left: it is handed over minutes before its voice is needed
CLEANING_SHARE = 0.4
"""Seconds of cleaning a second of sound takes: a 100 s section takes about 40 s on customer zero (`cleaner.py`)."""
POLL_SECONDS = 0.25
HEADER_ROOM = 4096
"""How many bytes an answer may be larger than the sound it answers: the two are the same samples, and a tool
may write a longer header than ffmpeg's 78 bytes."""
COPY_BYTES = 1 << 20
AS_IT_IS = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0) | getattr(os, 'O_BINARY', 0)
"""How an answer is opened: the entry itself and never what a link points at, without waiting on a pipe, and
byte for byte (Windows, where the tests run, would otherwise read it as text)."""


def _numpy() -> Any:
    try:
        import numpy
    except ImportError:
        raise Failed('voice-off') from None
    return numpy


def wait_for(seconds: float) -> float:
    """How long a voice is waited for, from when its sound was left, when `seconds` of sound were left together.

    The cleaner cleans one sound at a time, so a run's last voice comes back once every sound left with it has
    been cleaned: twice the time that takes, and never under WAIT_SECONDS, which three sections of a minute and a
    half stay inside."""
    return max(WAIT_SECONDS, 2 * CLEANING_SHARE * seconds)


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


def _copied(source: int, target: Path, at_most: int) -> bool:
    """Copy an open file to `target`, reading no further than one byte past `at_most`. False when it held more:
    a file that grew while it was read."""
    left = at_most + 1
    with open(target, 'wb') as kept:
        while left > 0:
            read = os.read(source, min(COPY_BYTES, left))
            if not read:
                return True
            kept.write(read)
            left -= len(read)
    return False


def _take(answer: Path, target: Path, at_most: int) -> bool:
    """Copy the cleaner's answer to `target` when it is a file of its own holding between one byte and `at_most`.
    False, with nothing kept, for anything else found under the answer's name."""
    try:
        source = os.open(answer, AS_IT_IS)
    except OSError:
        return False  # a link, a folder Windows will not open, or nothing there any more
    try:
        facts = os.fstat(source)
        if stat.S_ISREG(facts.st_mode) and 0 < facts.st_size <= at_most and _copied(source, target, at_most):
            return True
    except OSError:
        pass
    finally:
        os.close(source)
    target.unlink(missing_ok=True)
    return False


class Jobs:
    """The folder shared with the cleaner, from the side that asks. It remembers each sound it left there, how
    large it was and when, until that sound is forgotten: an answer is waited for from when its sound was left,
    and is never taken larger than it."""

    def __init__(self, folder: Path = FOLDER) -> None:
        self._folder = folder
        self._left: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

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
            size = arriving.stat().st_size
            os.replace(arriving, self._folder / f'{name}.wav')
        except OSError:
            arriving.unlink(missing_ok=True)
            return False
        with self._lock:
            self._left[name] = (size, time.monotonic())
        return True

    def collect(self, name: str, target: Path, timeout: float = WAIT_SECONDS, stop: threading.Event | None = None) -> bool:
        """Wait for the cleaned sound of what was left under `name`, until `timeout` seconds after it was left,
        and copy it to `target`. False when nothing was left under that name, the cleaner failed it or did not
        answer in time, its answer is not a sound this service will read (`_take`), or the wait was told to
        `stop` (the run has ended): the caller goes on without it."""
        with self._lock:
            left = self._left.get(name)
        if left is None:
            return False
        size, since = left
        cleaned, failed = self._folder / f'{name}{CLEANED_SUFFIX}', self._folder / f'{name}{FAILED_SUFFIX}'
        until = since + timeout
        while True:
            if os.path.lexists(cleaned):
                return _take(cleaned, target, size + HEADER_ROOM)  # it arrives whole, so what is there is the answer
            if failed.exists() or time.monotonic() >= until or not self.open():
                return False  # failed, late, or the cleaner went away while its answer was waited for
            if stop is None:
                time.sleep(POLL_SECONDS)
            elif stop.wait(POLL_SECONDS):
                return False

    def forget(self, name: str) -> None:
        """Remove whatever of `name` is still in the folder: a run leaves nothing behind it there. Its answer is
        no longer waited for."""
        with self._lock:
            self._left.pop(name, None)
        for suffix in ('.wav', f'.wav{ARRIVING_SUFFIX}', CLEANED_SUFFIX, FAILED_SUFFIX):
            try:
                (self._folder / f'{name}{suffix}').unlink(missing_ok=True)
            except OSError:
                continue
