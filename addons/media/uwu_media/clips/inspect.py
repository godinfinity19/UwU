"""What a rendered clip measures, and what of that is wrong: the look a clip gets before anyone sees it.

Ported from the content-repost prototype's qc.py. `verdict` names what is wrong in plain words, the kind a run
may end with; which of them fail a run is the caller's call.
"""
from __future__ import annotations

import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Mapping

from .media import FFMPEG, probe, run
from .poster import FRAMES_PER_SECOND, WIDTH
from .render import FFMPEG_INFO, TARGET_LUFS

PICTURE_CHECKS = 'blackdetect=d=0.3:pix_th=0.10,freezedetect=n=-55dB:d=3'
SOUND_CHECK = 'ebur128=peak=true'
LOUDNESS_LINE = re.compile(r'\bI:\s+(-?[\d.]+) LUFS')
PEAK_LINE = re.compile(r'Peak:\s+(-?[\d.]+) dBFS')
BLACK_LINE = re.compile(r'black_duration:\s*(-?[\d.]+)')
FREEZE_START = re.compile(r'freeze_start:\s*(-?[\d.]+)')
FREEZE_END = re.compile(r'freeze_end:\s*(-?[\d.]+)')
SHEET_TILE = '216:384'  # a fifth of the clip's frame
SHEET_SHORTEST_STEP = 0.5  # seconds between two frames of a contact sheet, at the least
SHORTEST_SECONDS = 15.0
MOST_BLACK_SECONDS = 2.0  # in all
MOST_FROZEN_SECONDS = 3.0  # in all; the detector itself sees only a stretch of 3 s or longer
LOUDNESS_TOLERANCE_LU = 2.0
SILENCE_LUFS = -70.0
"""ebur128's absolute gate: an integrated loudness this low is what it says of silence, so it is no sound at all."""


def _seconds(text: Any) -> float | None:
    """A length ffprobe wrote, or None where it wrote none (`N/A`, or no field at all)."""
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _rounded(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


def _stream_lengths(video: Path, log: Path | None) -> dict[str, float | None]:
    """Each kind of stream's own length in seconds; a kind the file does not hold is absent, a length it does not
    say is None."""
    answer = run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', str(video)], log=log).stdout
    return {str(stream.get('codec_type')): _seconds(stream.get('duration')) for stream in json.loads(answer).get('streams', [])}


def _frozen(said: str, picture_end: float) -> list[float]:
    """The length of each frozen stretch. A freeze that lasts to the end is never said to end: it ends with the picture."""
    starts = [float(found) for found in FREEZE_START.findall(said)]
    ends = [float(found) for found in FREEZE_END.findall(said)]
    ends += [picture_end] * (len(starts) - len(ends))
    return [max(0.0, end - start) for start, end in zip(starts, ends)]


def _picture(video: Path, frames: Path | None = None) -> list[str]:
    """Every frame of `video` through the picture checks; its sound is not decoded. With `frames`, the same decode
    also leaves two frames a second there, WIDTH wide, the ones a poster is chosen from (`poster.py`): a second
    decode of the small copy for them took as long as the checks, 0.51 s a clip on the owner's PC, and this 0.09 s."""
    if frames is None:
        return [*FFMPEG_INFO, '-i', str(video), '-an', '-vf', PICTURE_CHECKS, '-f', 'null', '-']
    graph = f'[0:v]split=2[checked][kept];[checked]{PICTURE_CHECKS}[seen];[kept]fps={FRAMES_PER_SECOND},scale={WIDTH}:-2[frames]'
    return [*FFMPEG_INFO, '-y', '-i', str(video), '-an', '-filter_complex', graph,
            '-map', '[seen]', '-f', 'null', '-', '-map', '[frames]', '-q:v', '3', str(frames / '%04d.jpg')]


def _sound(video: Path) -> list[str]:
    """The sound of `video` through the loudness meter; its picture is not decoded."""
    return [*FFMPEG_INFO, '-i', str(video), '-vn', '-af', SOUND_CHECK, '-f', 'null', '-']


def _empty(folder: Path) -> None:
    """A folder with nothing in it, made afresh: ffmpeg numbers the frames it leaves from one."""
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)


def measure(video: Path, *, checked: Path | None = None, frames: Path | None = None, log: Path | None = None) -> dict[str, Any]:
    """Size, length, loudness and true peak, the black and frozen stretches, and the picture's and the sound's own
    lengths: a gap between those two means the cuts drifted apart. A file without sound measures no loudness.

    `checked` is the clip's small copy, when its encode wrote one: the same finished picture at a quarter of the
    size, so the picture is looked at there. Decoding the clip itself for that took 21 s a clip on customer zero.
    The clip's own facts, lengths and sound are always read from the clip. With `frames`, a folder emptied here,
    the picture's decode also leaves the frames its poster is chosen from (`_picture`).

    The picture is decoded beside the sound, each on its own processor: on the owner's PC the two took 0.51 s a
    clip side by side and 0.75 s one after the other."""
    facts = probe(video, log=log)
    lengths = _stream_lengths(video, log)
    if frames is not None:
        _empty(frames)
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix='clip-loudness') as beside:
        heard = beside.submit(run, _sound(video), log=log) if 'audio' in lengths else None
        seen = run(_picture(checked or video, frames), log=log).stderr
        said = heard.result().stderr if heard is not None else ''
    picture, heard = lengths.get('video'), lengths.get('audio')
    loudness, peak = LOUDNESS_LINE.findall(said), PEAK_LINE.findall(said)
    black = [float(found) for found in BLACK_LINE.findall(seen)]
    frozen = _frozen(seen, facts['duration'] if picture is None else picture)
    return {
        'width': facts['width'], 'height': facts['height'], 'fps': round(facts['fps'], 3),
        'duration': round(facts['duration'], 2), 'megabytes': round(video.stat().st_size / 1e6, 1),
        'picture_seconds': _rounded(picture, 3), 'sound_seconds': _rounded(heard, 3),
        'picture_minus_sound_seconds': None if picture is None or heard is None else round(picture - heard, 3),
        'loudness_lufs': float(loudness[-1]) if loudness else None,
        'true_peak_dbfs': float(peak[-1]) if peak else None,
        'black_stretches': len(black), 'black_seconds': round(sum(black, 0.0), 2),
        'frozen_stretches': len(frozen), 'frozen_seconds': round(sum(frozen, 0.0), 2),
    }


def verdict(measured: Mapping[str, Any]) -> list[str]:
    """The plain words of what is wrong with a measured clip, in a fixed order; none when it is fine.

    Silence is `no-sound`, not a loudness that is off: the one problem, said once.
    """
    loudness = measured.get('loudness_lufs')
    silent = loudness is None or loudness <= SILENCE_LUFS
    checks = (
        ('no-sound', silent),
        ('too-short', measured['duration'] < SHORTEST_SECONDS),
        ('black-picture', measured['black_seconds'] > MOST_BLACK_SECONDS),
        ('frozen-picture', measured['frozen_seconds'] > MOST_FROZEN_SECONDS),
        ('loudness-off', not silent and abs(loudness - TARGET_LUFS) > LOUDNESS_TOLERANCE_LU),
    )
    return [word for word, wrong in checks if wrong]


def contact_sheet(video: Path, out: Path, *, columns: int = 5, rows: int = 2, log: Path | None = None) -> None:
    """Evenly spaced frames in one picture, small enough to read at a glance: a clip looked over without playing it."""
    step = max(probe(video, log=log)['duration'] / (columns * rows), SHEET_SHORTEST_STEP)
    run(FFMPEG + ['-i', str(video), '-vf', f'fps=1/{step:.3f},scale={SHEET_TILE},tile={columns}x{rows}',
                  '-frames:v', '1', '-q:v', '4', str(out)], log=log)
