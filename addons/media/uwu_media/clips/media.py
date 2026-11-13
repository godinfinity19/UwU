"""ffprobe and ffmpeg for a clip's material: the facts of a file, its sound as a wave, and its pauses.

Ported from the content-repost prototype. Every call is a list of arguments with a time limit. A tool's
own messages go to the log the caller names and never into an error, because they carry paths.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

from ..runs import Failed

FFMPEG = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
TIMEOUT_SECONDS = 1800.0  # one call's limit: the longest pass on a 4K section took under 7 minutes
LOG_TAIL_CHARS = 2000
SILENCE_NOISE_DB = -34
SILENCE_MIN_SECONDS = 0.45


def _keep(log: Path | None, tool: str, said: str) -> None:
    """The end of what a failed tool said, kept in the run's folder for whoever reads the server."""
    if log is None:
        return
    with open(log, 'a', encoding='utf-8') as out:
        out.write(f'--- {tool} failed\n{said[-LOG_TAIL_CHARS:]}\n')


def run(args: list[str], *, log: Path | None = None, timeout: float = TIMEOUT_SECONDS) -> subprocess.CompletedProcess:
    """Run a tool to its end. A failure raises Failed with a plain word; what the tool said goes to `log`."""
    try:
        done = subprocess.run(args, capture_output=True, encoding='utf-8', errors='replace', timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        raise Failed('ffmpeg-timeout') from None
    except OSError:
        raise Failed('ffmpeg-missing') from None
    if done.returncode != 0:
        _keep(log, args[0], done.stderr)
        raise Failed('ffmpeg-stopped')
    return done


def _rate(stream: dict) -> float:
    """Frames a second; ffprobe writes `0/0` for a rate it does not know, so the average is the fallback."""
    for key in ('r_frame_rate', 'avg_frame_rate'):
        num, _, den = str(stream.get(key, '0/0')).partition('/')
        if num.isdigit() and den.isdigit() and int(den) > 0 and int(num) > 0:
            return int(num) / int(den)
    raise Failed('no-frame-rate')


def probe(media: Path, *, log: Path | None = None) -> dict:
    """Duration, the first video stream's size and frame rate, and where each stream starts."""
    out = run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', str(media)], log=log).stdout
    data = json.loads(out)
    video = next((s for s in data.get('streams', []) if s.get('codec_type') == 'video'), None)
    if video is None:
        raise Failed('no-picture')
    return {
        'duration': float(data['format']['duration']),
        'width': int(video['width']),
        'height': int(video['height']),
        'fps': _rate(video),
        'video_codec': video.get('codec_name', ''),
        'streams': [{'type': s.get('codec_type'), 'codec': s.get('codec_name'), 'start': float(s.get('start_time', 0) or 0)}
                    for s in data['streams']],
    }


def normalise(source: Path, target: Path, *, log: Path | None = None) -> None:
    """Copy the streams with the earliest timestamp at zero, so every later step shares one clock."""
    run(FFMPEG + ['-i', str(source), '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-avoid_negative_ts', 'make_zero', str(target)], log=log)


def extract_wav(media: Path, wav: Path, *, log: Path | None = None) -> None:
    """16 kHz mono sound whose time zero is the container's time zero (a late sound start is padded)."""
    run(FFMPEG + ['-i', str(media), '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', str(wav)], log=log)


def silences(media: Path, *, noise_db: int = SILENCE_NOISE_DB, min_seconds: float = SILENCE_MIN_SECONDS,
             log: Path | None = None) -> list[dict]:
    """Stretches quieter than `noise_db` for at least `min_seconds`, in container time.

    silencedetect reports on ffmpeg's informational level, so this call cannot use FFMPEG's `-loglevel error`.
    """
    args = ['ffmpeg', '-nostdin', '-hide_banner', '-i', str(media), '-vn', '-af',
            f'aresample=async=1:first_pts=0,silencedetect=noise={noise_db}dB:d={min_seconds}', '-f', 'null', '-']
    said = run(args, log=log).stderr
    starts = [float(x) for x in re.findall(r'silence_start: (-?[\d.]+)', said)]
    ends = [float(x) for x in re.findall(r'silence_end: (-?[\d.]+)', said)]
    return [{'start': max(0.0, s), 'end': e} for s, e in zip(starts, ends)]
