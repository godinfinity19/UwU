"""One ffmpeg graph per layout: keep the edit list's intervals, crop, scale, grade lightly, burn the captions,
master the voice, encode for the platforms.

Ported from the content-repost prototype. The voice chain, the two loudness passes, the declick around the
joins, the look, the encoding and the caption burn-in are the ones the owner's clips were made with. `follow`
is the layout of the first try; `dynamic` and `stack` share its graph code and work as they did there.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path, PurePath
from typing import Any, Callable, Mapping, Sequence

from .. import ffmpeg  # the final encode, which says how far it is
from ..runs import Failed
from .edl import Interval, cut_times, select_expression, total_length
from .framing import OUT_H, OUT_W
from .media import FFMPEG, TIMEOUT_SECONDS, run  # every other call: to its end, with a time limit

LAYOUTS = ('follow', 'dynamic', 'stack')
PANEL_H = OUT_H // 2
FFMPEG_INFO = ['ffmpeg', '-nostdin', '-hide_banner']
"""ffmpeg as `media.FFMPEG` starts it, less `-loglevel error`: loudnorm and the picture and sound detectors say
what they measured at ffmpeg's informational level, which that level silences."""
# A spoken-voice chain: rumble out, a spectral gate, warmth, less mud, presence, de-ess, gentle compression.
# Loudness comes after it, in two passes: measure, then normalise by one fixed gain. The gate is `afftdn` told
# that the noise floor is at -30 dB, so that whatever is quieter than that, band by band, is turned down by up
# to 8 dB: breath, the room's tail, a card. A cleaned voice, when there is one, comes before this chain: the
# prototype measured the two better together than either alone.
VOICE_HEAD = 'highpass=f=80'
GATE = 'afftdn=nr=8:nf=-30'
VOICE_TAIL = (
    'equalizer=f=130:t=q:w=1.0:g=2.0,equalizer=f=320:t=q:w=1.2:g=-2.0,equalizer=f=2900:t=q:w=1.0:g=2.5,'
    'deesser,acompressor=threshold=-21dB:ratio=3:attack=8:release=140:makeup=2'
)
TARGET_LUFS = -14
LOUDNESS = f'I={TARGET_LUFS}:TP=-1.5:LRA=11'  # the ceiling is set under -1 dBTP so the measured peak stays under it
LOUDNESS_FIELDS = ('input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset')
MEASUREMENT = re.compile(r'\{[^{}]*"input_i"[^{}]*\}')
DECLICK_SECONDS = 0.012  # how long the level takes to fall to nothing, and to come back, around a join
LOOK = 'unsharp=5:5:0.45:5:5:0.0,eq=contrast=1.04:saturation=1.07'
# Quality-targeted with a ceiling: about 7 Mbit/s measured on a seated speaker, never bursts past 10.
ENCODE = [
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '10M', '-bufsize', '20M', '-pix_fmt', 'yuv420p', '-r', '30',
    '-x264-params', 'keyint=60:min-keyint=60:scenecut=0',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart',
]
TWO_CHANNELS = 'pan=stereo|c0=c0|c1=c0'  # one channel onto both, at its own level
OPTION_SPECIAL = re.compile(r"[\\':=]")
GRAPH_SPECIAL = re.compile(r"[\\'\[\],;]")


def _filter_path(path: PurePath) -> str:
    """A file named inside a filter graph, escaped for ffmpeg's two levels: the filter's options, then the graph.

    A run's folder on the server needs none of it, so the graph is the prototype's there; a path with a drive
    letter, a colon or a comma would otherwise be read as more of the graph.
    """
    option = OPTION_SPECIAL.sub(lambda found: '\\' + found.group(0), str(path))
    return GRAPH_SPECIAL.sub(lambda found: '\\' + found.group(0), option)


def _crop(rect: Sequence[int]) -> str:
    x, y, w, h = rect
    return f'crop={w}:{h}:{x}:{y}'


def _full(rect: Sequence[int]) -> str:
    return f'{_crop(rect)},scale={OUT_W}:{OUT_H}:flags=lanczos'


def _framed(layout: str, framing: Mapping[str, Any], source: str, tight: Sequence[Interval]) -> str:
    """A layout's crop, scale and grade. `source` is the chain so far, ending in a label or a comma.
    `tight` are the output-time stretches the `dynamic` layout shows in its closer shot."""
    if layout == 'follow':
        return f'{source}{_full(framing["follow"])},{LOOK}'
    if layout == 'dynamic':
        return (
            f'{source}split=2[forwide][fortight];'
            f'[forwide]{_full(framing["follow"])}[wide];[fortight]{_full(framing["tight"])}[tight];'
            f"[wide][tight]overlay=enable='{select_expression(list(tight)) or 0}',{LOOK}"
        )
    if layout == 'stack':
        top, bottom = framing['stack']['top'], framing['stack']['bottom']
        return (
            f'{source}split=2[upper][lower];'
            f'[upper]{_crop(top)},scale={OUT_W}:{PANEL_H}:flags=lanczos[top];'
            f'[lower]{_crop(bottom)},scale={OUT_W}:{PANEL_H}:flags=lanczos[bottom];'
            f'[top][bottom]vstack=inputs=2,{LOOK}'
        )
    raise Failed('unknown-layout')


def voice_chain(gate: str = GATE) -> str:
    """The mastering chain. Another filter, or none, can stand where the gate does, to compare one with another."""
    return ','.join(part for part in (VOICE_HEAD, gate, VOICE_TAIL) if part)


def _kept_sound(intervals: list[Interval], source: str = '[0:a]', chain: str | None = None, one_channel: bool = False) -> str:
    """The kept stretches of sound, joined, then mastered.

    The level dips to nothing and back around every join and at both ends, so a join that lands on a small
    noise does not tick. A cleaned voice comes on one channel: it is put on both before the chain, so that the
    compressor meets the level it met in the section's own sound and loudness is measured on what the clip carries.
    """
    joins = [0.0, *cut_times(intervals), total_length(intervals)]
    dips = '*'.join(f'min(1,abs(t-{at:.4f})/{DECLICK_SECONDS})' for at in joins)
    both = f'{TWO_CHANNELS},' if one_channel else ''
    return (f"{source}aresample=async=1:first_pts=0,{both}asetnsamples=n=96:p=0,aselect='{select_expression(intervals)}',"
            f"asetpts=N/SR/TB,volume='{dips}':eval=frame,{chain or voice_chain()}")


def _loudness(measured: Mapping[str, str] | None) -> str:
    """The loudness filter: one fixed gain from the first pass's measurement, or one pass without it."""
    second_pass = (
        f':measured_I={measured["input_i"]}:measured_TP={measured["input_tp"]}:measured_LRA={measured["input_lra"]}'
        f':measured_thresh={measured["input_thresh"]}:offset={measured["target_offset"]}:linear=true'
    ) if measured else ''
    return f'loudnorm={LOUDNESS}{second_pass}'


def _finite(value: Any) -> bool:
    """A number loudnorm can be given back: its JSON writes one as text, and an unmeasurable one as inf or nan."""
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def measure_voice(sound: Path, intervals: list[Interval], chain: str | None = None, one_channel: bool = False, *,
                  log: Path | None = None) -> dict[str, str] | None:
    """The first loudness pass: what the mastered voice measures. None when it cannot be measured (silence), and
    the clip is then normalised in one pass. `sound` is the section itself, or its cleaned voice (`one_channel`)."""
    graph_text = f'{_kept_sound(intervals, chain=chain, one_channel=one_channel)},loudnorm={LOUDNESS}:print_format=json[aout]'
    said = run([*FFMPEG_INFO, '-i', str(sound), '-filter_complex', graph_text, '-map', '[aout]', '-f', 'null', '-'], log=log).stderr
    block = MEASUREMENT.search(said)
    try:
        measured = json.loads(block.group(0)) if block else {}
    except ValueError:
        return None
    if not all(_finite(measured.get(name)) for name in LOUDNESS_FIELDS):
        return None
    return {name: measured[name] for name in LOUDNESS_FIELDS}


def graph(layout: str, framing: Mapping[str, Any], intervals: list[Interval], captions: PurePath | None,
          tight: Sequence[Interval], measured: Mapping[str, str] | None, sound: str = '[0:a]') -> str:
    """The filter graph as text. `captions` is left out for a clean (no-text) render. `sound` names the input the
    voice comes from: the section itself, or the cleaned voice given as a second input."""
    burn = f',ass={_filter_path(captions)}' if captions else ''
    video = _framed(layout, framing, f"[0:v]select='{select_expression(intervals)}',setpts=N/FRAME_RATE/TB,", tight) + f'{burn}[vout]'
    return f'{video};\n{_kept_sound(intervals, sound, one_channel=sound != "[0:a]")},{_loudness(measured)}[aout]\n'


def render(media: Path, out: Path, layout: str, framing: Mapping[str, Any], intervals: list[Interval],
           captions: Path | None, folder: Path, tight: Sequence[Interval] = (), voice: Path | None = None, *,
           progress: Callable[[float], None], log: Path, timeout: float = TIMEOUT_SECONDS) -> dict[str, str] | None:
    """Render the clip to `out`, saying how far the encode is through `progress` (0 to 1).

    The sound is the section's own, or the cleaned `voice` when there is one. ffmpeg's own words go to `log`, and
    the graph is kept in `folder`. Answers the first loudness pass's measurement, or None when the clip was
    normalised in one pass.
    """
    if layout not in LAYOUTS:
        raise Failed('unknown-layout')
    if not intervals:
        raise Failed('nothing-kept')
    measured = measure_voice(voice or media, intervals, one_channel=voice is not None, log=log)
    script = folder / f'graph-{layout}.txt'
    script.write_text(graph(layout, framing, intervals, captions, tight, measured, '[1:a]' if voice else '[0:a]'), encoding='utf-8')
    inputs = ['-i', str(media)] + (['-i', str(voice)] if voice else [])
    ffmpeg.run(['-y', *inputs, '-filter_complex_script', str(script), '-map', '[vout]', '-map', '[aout]', *ENCODE, str(out)],
               total_length(intervals), progress, log, timeout)
    return measured


def master(sound: Path, out: Path, intervals: list[Interval], chain: str | None = None, one_channel: bool = False, *,
           log: Path | None = None) -> dict[str, str] | None:
    """The clip's sound alone, cut and mastered as the clip will carry it: a chain measured without rendering the picture."""
    measured = measure_voice(sound, intervals, chain, one_channel, log=log)
    run(FFMPEG + ['-i', str(sound), '-filter_complex', f'{_kept_sound(intervals, chain=chain, one_channel=one_channel)},{_loudness(measured)}[aout]',
                  '-map', '[aout]', '-ar', '48000', '-c:a', 'pcm_s16le', str(out)], log=log)
    return measured


def still(media: Path, out: Path, layout: str, framing: Mapping[str, Any], source_time: float, output_time: float,
          captions: Path | None, tight: Sequence[Interval] = (), *, log: Path | None = None) -> None:
    """One finished frame without rendering the clip: the picture at `source_time`, captioned as at `output_time`.
    A look at the edit in seconds, where a full render would take minutes."""
    burn = f',setpts={output_time:.3f}/TB,ass={_filter_path(captions)}' if captions else ''
    if layout == 'dynamic':
        shown = 'tight' if any(shot.start <= output_time < shot.end for shot in tight) else 'follow'
        layout, framing = 'follow', {'follow': framing[shown]}
    video = _framed(layout, framing, '[0:v]', []) + f'{burn}[vout]'
    run(FFMPEG + ['-ss', f'{source_time:.3f}', '-i', str(media), '-filter_complex', video, '-map', '[vout]',
                  '-frames:v', '1', '-q:v', '2', str(out)], log=log)
