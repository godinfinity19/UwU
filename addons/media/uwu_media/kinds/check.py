"""The server check: can this server do a template's media work, and how fast?

It is the first kind of run, and the reason a real run's bar can be trusted: the seconds a stage is
expected to take are the work to do divided by what this check measured here. It writes and reads a
made-up sample, so it needs no customer file and no network.

The sample is easier than real footage, which makes the encoding figure a first estimate; the stages of
real runs correct it with what they measure.
"""

from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path
from typing import Mapping

from .. import ffmpeg
from ..kept import MIN_FREE_BYTES
from ..progress import Stage
from ..runs import Failed, Work

SAMPLE_SECONDS = 45
WIDTH, HEIGHT, RATE = 1080, 1920, 30
FRAMES = SAMPLE_SECONDS * RATE

# The settings a clip is rendered with, so the figure is for the work that will be done.
RENDER = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', str(RATE),
          '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart']
# A moving test card with grain: flat colour alone would flatter the encoder.
PICTURE = f'testsrc2=size={WIDTH}x{HEIGHT}:rate={RATE},noise=alls=12:allf=t+u'
SOUND = 'sine=frequency=440:sample_rate=48000'

NEEDED_ENCODERS = ('libx264', 'aac')
STAGE_TIMEOUT_SECONDS = 600
EXPECTED = {'tools': 2.0, 'space': 1.0, 'encode': 40.0, 'decode': 8.0, 'save': 1.0}
"""Seconds each stage takes on a server that has not been measured yet."""


def _rate(measured: Mapping[str, object], name: str) -> float | None:
    value = measured.get(name)
    return float(value) if isinstance(value, (int, float)) and value > 0 else None


def plan(given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
    expected = dict(EXPECTED)
    encode, decode = _rate(measured, 'encodeFps'), _rate(measured, 'decodeFps')
    if encode:
        expected['encode'] = FRAMES / encode
    if decode:
        expected['decode'] = FRAMES / decode
    return [Stage(id=name, expected=seconds) for name, seconds in expected.items()]


def _tools() -> str:
    found = ffmpeg.version('ffmpeg')
    if found is None or ffmpeg.version('ffprobe') is None:
        raise Failed('tools-missing')
    if not set(NEEDED_ENCODERS) <= ffmpeg.encoders():
        raise Failed('encoder-missing')
    return found


def _memory_mb() -> int | None:
    try:
        for line in Path('/proc/meminfo').read_text(encoding='ascii').splitlines():
            if line.startswith('MemTotal:'):
                return int(line.split()[1]) // 1024
    except (OSError, ValueError, IndexError):
        return None
    return None


def _space(home: Path) -> int:
    free = shutil.disk_usage(home).free
    if free < MIN_FREE_BYTES:
        raise Failed('low-space')
    return free


def _measure(work: Work, args: list[str]) -> float:
    began = time.monotonic()
    frames = ffmpeg.run(args, SAMPLE_SECONDS, work.at, work.folder / 'ffmpeg.log', STAGE_TIMEOUT_SECONDS)
    took = time.monotonic() - began
    if frames <= 0 or took <= 0:
        raise Failed('nothing-measured')
    return round(frames / took, 1)


def _save(home: Path, measured: dict[str, object]) -> None:
    waiting = home / 'measured.json.new'
    waiting.write_text(json.dumps(measured), encoding='utf-8')
    os.replace(waiting, home / 'measured.json')


def do(work: Work) -> dict[str, object]:
    sample = work.folder / 'sample.mp4'
    try:
        with work.stage('tools'):
            tool = _tools()
        with work.stage('space'):
            free = _space(work.home)
        with work.stage('encode'):
            source = ['-f', 'lavfi', '-i', PICTURE, '-f', 'lavfi', '-i', SOUND, '-t', str(SAMPLE_SECONDS)]
            encode = _measure(work, [*source, *RENDER, '-y', str(sample)])
        with work.stage('decode'):
            decode = _measure(work, ['-i', str(sample), '-f', 'null', '-'])
        result: dict[str, object] = {
            'ffmpeg': tool,
            'cpus': os.cpu_count(),
            'memoryMb': _memory_mb(),
            'freeGb': round(free / 1024**3, 1),
            'encodeFps': encode,
            'decodeFps': decode,
        }
        with work.stage('save'):
            _save(work.home, {**result, 'at': time.time()})
        return result
    finally:
        sample.unlink(missing_ok=True)
