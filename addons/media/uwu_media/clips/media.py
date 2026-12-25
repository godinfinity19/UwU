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
MEASURED_SECONDS = 90.0
"""The longest section the limits were set on: a run's clips lasted a minute to a minute and a half."""
LOG_TAIL_CHARS = 2000
SILENCE_NOISE_DB = -34
SILENCE_MIN_SECONDS = 0.45
HDR_TRANSFERS = frozenset({'smpte2084', 'arib-std-b67'})
"""The two HDR transfers YouTube serves, PQ and HLG, as ffprobe and zscale name them: a picture in either is
tone-mapped down to the clip's SDR before it is scaled (`render.tone_map`, W-76)."""


def _keep(log: Path | None, tool: str, said: str) -> None:
    """The end of what a failed tool said, kept in the run's folder for whoever reads the server."""
    if log is None:
        return
    with open(log, 'a', encoding='utf-8') as out:
        out.write(f'--- {tool} failed\n{said[-LOG_TAIL_CHARS:]}\n')


def limit(seconds: float, measured: float = TIMEOUT_SECONDS) -> float:
    """One call's time limit for a section or a clip that lasts `seconds`. A run may ask for clips of four minutes
    (ADR-165): one longer than the limits were set on is given the same room for each of its seconds, and a
    shorter one the limit as it stands."""
    return measured * max(1.0, seconds / MEASURED_SECONDS)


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


def _seconds(value: object) -> float | None:
    """A time as ffprobe writes one, or None for a missing one or `N/A`."""
    try:
        return float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def _first_picture(media: Path, log: Path | None) -> float:
    """The time of the picture's first packet. ffprobe's own start for a stream is no help here: it reads five
    seconds of a file to learn it, and for a stream whose first packet comes later it repeats the file's start.
    A section's picture can begin ten seconds after its sound (`clock`)."""
    out = run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1',
               '-show_entries', 'packet=pts_time,dts_time', '-print_format', 'json', str(media)], log=log).stdout
    packet = next(iter(json.loads(out).get('packets', [])), {})
    found = next((time for time in (_seconds(packet.get('pts_time')), _seconds(packet.get('dts_time'))) if time is not None), None)
    if found is None:
        raise Failed('no-picture')
    return found


def _on_its_side(video: dict) -> bool:
    """Whether the picture is shown a quarter turn from how it is stored, either way round, as a phone held upright
    stores it. ffmpeg turns it as it decodes, so every crop is planned on the sides as shown."""
    turn = next((note['rotation'] for note in video.get('side_data_list', []) if 'rotation' in note), 0)
    return round(float(turn)) % 180 == 90


def _pixel(video: dict) -> float:
    """How many times wider than tall one stored pixel is shown (`4:3` on an older camcorder's 1440x1080); 1 when the
    file does not say."""
    num, _, den = str(video.get('sample_aspect_ratio', '')).partition(':')
    return int(num) / int(den) if num.isdigit() and den.isdigit() and int(num) > 0 and int(den) > 0 else 1.0


def _shown(video: dict) -> tuple[int, int]:
    """The picture's size as it is shown: turned as ffmpeg turns it, its pixels made square as `render.SQUARE` makes
    them, to an even width."""
    width, height, pixel = int(video['width']), int(video['height']), _pixel(video)
    if _on_its_side(video):
        width, height, pixel = height, width, 1 / pixel
    return int(width * pixel / 2) * 2, height


def probe(media: Path, *, log: Path | None = None) -> dict:
    """Duration, the first video stream's size as it is shown and its frame rate, its HDR transfer (None for SDR),
    where the file's clock starts and where its picture does."""
    out = run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', str(media)], log=log).stdout
    data = json.loads(out)
    video = next((s for s in data.get('streams', []) if s.get('codec_type') == 'video'), None)
    if video is None:
        raise Failed('no-picture')
    width, height = _shown(video)
    return {
        'duration': float(data['format']['duration']),
        'width': width,
        'height': height,
        'fps': _rate(video),
        'video_codec': video.get('codec_name', ''),
        'hdr': video.get('color_transfer') if video.get('color_transfer') in HDR_TRANSFERS else None,
        'start': _seconds(data['format'].get('start_time')) or 0.0,
        'picture_start': _first_picture(media, log),
    }


def span(media: Path, *, log: Path | None = None) -> tuple[float, float]:
    """Where a file's clock starts and the length ffprobe gives it, in seconds: what `clock.origin` reads a
    section's place in its video from. Failed('no-clock') when ffprobe names no length."""
    out = run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', str(media)], log=log).stdout
    said = json.loads(out).get('format', {})
    length = _seconds(said.get('duration'))
    if length is None:
        raise Failed('no-clock')
    return _seconds(said.get('start_time')) or 0.0, length


def normalise(source: Path, target: Path, *, sound: bool = True, log: Path | None = None) -> None:
    """Copy the streams with the earliest timestamp at zero, so every later step shares one clock. `sound` is
    False for a file that holds a picture alone (a clip's small copy)."""
    streams = ['-map', '0:v:0', *(['-map', '0:a:0'] if sound else [])]
    run(FFMPEG + ['-i', str(source), *streams, '-c', 'copy', '-avoid_negative_ts', 'make_zero', str(target)], log=log)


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
