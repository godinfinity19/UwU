"""A clip from its section: the sound cut and mastered first, in an ffmpeg of its own, then one ffmpeg graph per
layout for the picture: keep the edit list's intervals, crop, scale, grade lightly, burn the captions, encode
for the platforms with the ready sound beside it.

Ported from the content-repost prototype. The voice chain, the two loudness passes, the declick around the
joins, the look, the encoding and the caption burn-in are the ones the owner's clips were made with. `follow`
is the layout of the first try; `dynamic` and `stack` share its graph code and work as they did there.

The prototype mastered the sound inside the encode's own graph, after a first pass that only measured it. Both
passes cut and mastered the whole sound, and the second ran in the one thread that also feeds every picture
filter. Measured on customer zero (2026-11-15, a 67 s clip of a 4K section): 26 s for each pass, and the encode
21 s longer with the sound in it than with the sound given ready. Here the sound is cut and mastered once, kept
as it is while its loudness is measured, and its loudness is then set on what was kept.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path, PurePath
from typing import Any, Callable, Mapping, Sequence

from .. import ffmpeg  # the final encode, which says how far it is
from ..runs import Failed
from .edl import OUT_FPS, Interval, cut_times, select_expression, total_length
from .framing import OUT_H, OUT_W
from .media import FFMPEG, TIMEOUT_SECONDS, limit, run  # every other call: to its end, with a time limit

LAYOUTS = ('follow', 'dynamic', 'stack', 'panel')
PANEL_H = OUT_H // 2
TOP_BAR = 0.14  # of the clip's height, the platforms' own top bar: the `panel` layout's picture starts under it,
CAPTIONS_FROM = 0.53  # and one that is short sits lower, its foot here, where the captions' rows begin
BACKDROP = f'scale={OUT_W // 10}:{OUT_H // 10}:flags=area,gblur=sigma=7,scale={OUT_W}:{OUT_H}:flags=bicubic,setsar=1,eq=brightness=-0.08:saturation=0.85'
"""What the `panel` layout shows above and below its picture: the same picture, too soft to read and a little darker.
It is blurred at a tenth of the clip's size, where the blur costs a render nothing that can be measured."""
FFMPEG_INFO = ['ffmpeg', '-nostdin', '-hide_banner']
"""ffmpeg as `media.FFMPEG` starts it, less `-loglevel error`: loudnorm and the picture and sound detectors say
what they measured at ffmpeg's informational level, which that level silences."""
# A spoken-voice chain: rumble out, a spectral gate, then the owner's broadcast voice: chest warmth, less mud,
# presence, de-ess, air, and two gentle compressors where the first clips had one (the first evens the phrases,
# the second holds what still stands out). Loudness comes after it, in two passes: measure, then normalise with
# what was measured. A voice brought up to -14 LUFS has peaks over the ceiling, so the loudness filter cannot do
# it by one fixed gain and rides the level instead, holding the peaks (measured on customer zero: it works as
# `dynamic` on every clip so far); the first pass is what lets it land on the target to a tenth of a unit.
# The gate is `afftdn` told that the noise floor is at -30 dB, so that whatever is quieter than
# that, band by band, is turned down by up to 8 dB: breath, the room's tail, a card. A cleaned voice, when there
# is one, comes before this chain: the prototype measured the two better together than either alone.
#
# The first clips' chain (`FIRST_TAIL`) was right and too gentle to hear on a clean recording: the owner, on run
# 21, heard no change. The figures of both are in ISSUES `W-72`.
VOICE_HEAD = 'highpass=f=80'
GATE = 'afftdn=nr=8:nf=-30'
FIRST_TAIL = (
    'equalizer=f=130:t=q:w=1.0:g=2.0,equalizer=f=320:t=q:w=1.2:g=-2.0,equalizer=f=2900:t=q:w=1.0:g=2.5,'
    'deesser,acompressor=threshold=-21dB:ratio=3:attack=8:release=140:makeup=2'
)
VOICE_TAIL = (
    'equalizer=f=125:t=q:w=1.0:g=3.5,equalizer=f=320:t=q:w=1.2:g=-3.0,equalizer=f=2850:t=q:w=1.0:g=3.2,'
    'deesser,highshelf=f=9000:t=q:w=0.7:g=2.0,'
    'acompressor=threshold=-24dB:ratio=2.5:attack=15:release=180:makeup=1.4,'
    'acompressor=threshold=-15dB:ratio=4:attack=5:release=90:makeup=1.2'
)
TARGET_LUFS = -14
LOUDNESS = f'I={TARGET_LUFS}:TP=-1.5:LRA=11'  # the ceiling is set under -1 dBTP so the measured peak stays under it
LOUDNESS_FIELDS = ('input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset')
MEASUREMENT = re.compile(r'\{[^{}]*"input_i"[^{}]*\}')
DECLICK_SECONDS = 0.012  # how long the level takes to fall to nothing, and to come back, around a join
CUT_FRAMES = 'asetnsamples=n=96:p=0'
"""The sound is cut in frames of 2 ms: a frame is kept or dropped whole, and the level steps once a frame around a join."""
WIDE_FRAMES = 'asetnsamples=n=4096:p=0'
"""After the cut it goes on in frames of 85 ms. The chain needs no small ones, and five hundred frames a second
through a dozen filters took 26 s a pass where wide ones take 14 s, to the same numbers (customer zero, 2026-11-15)."""
SHARPEN = "convolution=0m='0 -1 0 -1 9 -1 0 -1 0':0rdiv=1/5"
"""The picture plus a fifth of what its four neighbours take from it, on the luma alone. The first clips were
sharpened with `unsharp=5:5:0.45`, which on customer zero took 26 ms of every frame, more than decoding it from
4K: the filter is plain C. This 3x3 kernel is done with the processor's vector instructions and takes 2 ms; of
the strengths tried, a fifth gives the picture nearest the first clips' (SSIM 0.9989 against it, where no
sharpening at all gives 0.9970; 150 frames of the owner's own section, 2026-11-15)."""
LOOK = f'{SHARPEN},eq=contrast=1.04:saturation=1.07'
SQUARE = 'scale=trunc(iw*sar/2)*2:ih,setsar=1'
"""The picture as it is shown, before anything is cropped from it: an older camcorder's pixels are wider than tall, and
a crop counted on them is a third too narrow and shown a third too wide. A picture of square pixels passes through
untouched. The crops are planned on this size (`media.probe`)."""


def tone_map(transfer: str) -> str:
    """A picture in HDR brought down to the clip's SDR. `transfer` is the section's (`media.probe`): PQ or HLG.

    To linear light with 203 nits as white (ITU-R BT.2408's reference white, where HDR video puts what SDR calls
    white), BT.2020's colours into BT.709's, what is brighter rolled off (Mobius: linear below its knee, so a face
    keeps its tone), back to BT.709. The section's transfer, colours and matrix are said outright, as YouTube's HDR
    pictures all have them, so a frame that does not carry them is mapped all the same. Done after the crop, on the
    pixels the clip keeps, and before the scale and the look, which are made for SDR. YouTube serves an SDR picture
    beside an HDR one, so this runs only for a video that has none (W-76).

    Measured on 4 s of the owner's own 4K section put in PQ as HDR video puts SDR (2026-12-08), against the SDR
    crop: read without a tone map, the picture is grey (SSIM 0.867, colourfulness 6.0 where the SDR picture has
    19.1); with this one, SSIM 0.948 and 18.2. Hable's curve, the usual recipe, gave 0.935 and 15.9 at 100 nits and
    0.878 and 12.3 at 203; Reinhard 0.937 and 17.0. It costs about three times the plain crop and scale. HLG was
    not measured: no section of the owner's is in it.
    """
    return (f'zscale=tin={transfer}:pin=bt2020:min=bt2020nc:t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,'
            'tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p')


# Quality-targeted with a ceiling. `faster` at 19, where the first clips had `medium` at 20: measured on customer
# zero (2026-11-15, 15 s of the owner's own 4K section, best of three) the whole picture chain took 23.4 s against
# 39.0 s, and against one lossless reference the picture read the same (SSIM 0.98066 against 0.98059) for 8% more
# bits. `veryfast` at 18 and a bicubic scale were both slower than this, and `fast` at 20 saved half as much.
# The ceiling was 10 Mbit/s and held half the clips on customer zero against it (W-162): on 8 s of the owner's own
# 4K section through this chain, at 10M the encode took 9.45 Mbit/s where it would take 11.97 with no ceiling; at
# 16M it takes 10.90, SSIM 0.9802 against 0.9783 (VMAF 96.6 against 95.8) for 15% more bytes. A clip is 90 s at
# most, so even one held at the ceiling throughout weighs 180 MB, inside the 300 MB Instagram takes for a Reel.
ENCODE = [
    '-c:v', 'libx264', '-preset', 'faster', '-crf', '19', '-maxrate', '16M', '-bufsize', '32M', '-pix_fmt', 'yuv420p', '-r', str(OUT_FPS),
    '-x264-params', 'keyint=60:min-keyint=60:scenecut=0',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart',
]
TOP_CEILING, SOUND_BITS = 16_000_000, 192_000
"""ENCODE's own ceiling and sound, in bits a second, for the sums below."""
BUFFER_SECONDS = 2.0
"""The encoder's buffer, in seconds of its ceiling: what a clip may spend on top of the ceiling itself."""
CLIP_BYTES = 190 * 1024 * 1024
"""What a finished clip may weigh: under the 200 MiB the control plane hands on, with room for the file's own boxes
(`MAX_CLIP_BYTES` in the app's `lib/templates/content-repost/engine.ts`, whose test reads this line). A clip of
90 s is inside it at the whole ceiling; a run may ask for clips of minutes (ADR-165), and those are held lower."""


def ceiling(seconds: float, top: int = TOP_CEILING) -> int:
    """The ceiling of a clip's picture, in bits a second, for a clip of `seconds`: `top`, or under it the most that
    keeps the clip's file inside CLIP_BYTES with its sound, to the hundred kilobits below."""
    fits = (CLIP_BYTES * 8 - SOUND_BITS * seconds) / (seconds + BUFFER_SECONDS)
    return int(min(top, fits) // 100_000) * 100_000


def _rate(bits: int) -> str:
    return f'{bits // 1_000_000}M' if bits % 1_000_000 == 0 else f'{bits // 1000}k'


def with_ceiling(arguments: Sequence[str], bits: int) -> list[str]:
    """An encode's arguments with its ceiling set to `bits` a second, and its buffer to BUFFER_SECONDS of it."""
    said = {'-maxrate': _rate(bits), '-bufsize': _rate(int(bits * BUFFER_SECONDS))}
    return [said.get(arguments[index - 1], value) if index else value for index, value in enumerate(arguments)]


def encode(seconds: float) -> list[str]:
    """ENCODE for a clip of `seconds`: the same encode under the ceiling its length allows (`ceiling`)."""
    return with_ceiling(ENCODE, ceiling(seconds))


PREVIEW_SIZE = '540:960'  # half the clip's frame each way
PREVIEW_ENCODE = [
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-maxrate', '1200k', '-bufsize', '2400k', '-pix_fmt', 'yuv420p', '-r', str(OUT_FPS),
    '-x264-params', 'keyint=30:min-keyint=30:scenecut=0',
    '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart',
]
"""The small copy, the one a page plays: never over 1.3 Mbit/s with its sound, so a minute is under 10 MB, where
the clip weighs 60 MB or more and stalls on an ordinary line; a keyframe every second, so a player lands where
it is dragged; its index first, so it plays while it arrives. It is written by the clip's own encode, from the
finished picture: made afterwards from the clip, it cost 18 s more a clip on customer zero."""
TWO_CHANNELS = 'pan=stereo|c0=c0|c1=c0'  # one channel onto both, at its own level
ONE_OF_TWO = 'dual_mono=true'
"""Said to the loudness filter of a voice on one channel that will be heard on two: it is then measured, and set,
as the clip carries it. Without it the clip would come out three units over its target."""
OPTION_SPECIAL = re.compile(r"[\\':=]")
GRAPH_SPECIAL = re.compile(r"[\\'\[\],;]")


def filter_path(path: PurePath) -> str:
    """A file named inside a filter graph, escaped for ffmpeg's two levels: the filter's options, then the graph.

    A run's folder on the server needs none of it, so the graph is the prototype's there; a path with a drive
    letter, a colon or a comma would otherwise be read as more of the graph.
    """
    option = OPTION_SPECIAL.sub(lambda found: '\\' + found.group(0), str(path))
    return GRAPH_SPECIAL.sub(lambda found: '\\' + found.group(0), option)


def _crop(rect: Sequence[int]) -> str:
    x, y, w, h = rect
    return f'crop={w}:{h}:{x}:{y}'


def _crop_toned(rect: Sequence[int], hdr: str | None) -> str:
    """The crop, then the tone map when the picture is HDR: on the pixels the clip keeps, before they are scaled."""
    return f'{_crop(rect)},{tone_map(hdr)}' if hdr else _crop(rect)


def _full(rect: Sequence[int], hdr: str | None = None) -> str:
    return f'{_crop_toned(rect, hdr)},scale={OUT_W}:{OUT_H}:flags=lanczos,setsar=1'


def panel_rows(panel: Sequence[int]) -> tuple[int, int]:
    """The first row and the height of a panel drawn as wide as the clip. One too tall to start under the platforms'
    top bar and end in the clip is centred."""
    height = min(OUT_H, round(OUT_W * panel[3] / panel[2] / 2) * 2)
    top = min((OUT_H - height) / 2, max(TOP_BAR * OUT_H, CAPTIONS_FROM * OUT_H - height))
    return int(top / 2) * 2, height


def _framed(layout: str, framing: Mapping[str, Any], source: str, tight: Sequence[Interval], hdr: str | None = None) -> str:
    """A layout's crop, scale and grade. `source` is the chain so far, ending in a label or a comma.
    `tight` are the output-time stretches the `dynamic` layout shows in its closer shot. `hdr`, the section's HDR
    transfer, tone-maps each crop."""
    source = f'{source}{SQUARE},'
    if layout == 'follow':
        return f'{source}{_full(framing["follow"], hdr)},{LOOK}'
    if layout == 'dynamic':
        return (
            f'{source}split=2[forwide][fortight];'
            f'[forwide]{_full(framing["follow"], hdr)}[wide];[fortight]{_full(framing["tight"], hdr)}[tight];'
            f"[wide][tight]overlay=enable='{select_expression(list(tight)) or 0}',{LOOK}"
        )
    if layout == 'stack':
        top, bottom = framing['stack']['top'], framing['stack']['bottom']
        return (
            f'{source}split=2[upper][lower];'
            f'[upper]{_crop_toned(top, hdr)},scale={OUT_W}:{PANEL_H}:flags=lanczos,setsar=1[top];'
            f'[lower]{_crop_toned(bottom, hdr)},scale={OUT_W}:{PANEL_H}:flags=lanczos,setsar=1[bottom];'
            f'[top][bottom]vstack=inputs=2,{LOOK}'
        )
    if layout == 'panel':
        first, height = panel_rows(framing['panel'])
        return (
            f'{source}split=2[behind][front];'
            f'[behind]{_crop_toned(framing["follow"], hdr)},{BACKDROP}[backdrop];'
            f'[front]{_crop_toned(framing["panel"], hdr)},scale={OUT_W}:{height}:flags=lanczos,setsar=1[panel];'
            f'[backdrop][panel]overlay=0:{first},{LOOK}'
        )
    raise Failed('unknown-layout')


def voice_chain(gate: str = GATE) -> str:
    """The mastering chain. Another filter, or none, can stand where the gate does, to compare one with another."""
    return ','.join(part for part in (VOICE_HEAD, gate, VOICE_TAIL) if part)


def kept_sound(intervals: list[Interval]) -> str:
    """The head of a sound graph: the kept stretches of the first input's sound, joined on the container's clock,
    so a second of the sound is the same second of the picture."""
    return (f"[0:a]aresample=async=1:first_pts=0,{CUT_FRAMES},aselect='{select_expression(intervals)}',"
            'asetpts=N/SR/TB')


def voice_graph(intervals: list[Interval], one_channel: bool = False, chain: str | None = None) -> str:
    """The sound's graph as text: the kept stretches joined and mastered, then two branches of the same sound.
    `[measured]` is what the loudness filter read to measure it; `[kept]` is the mastered voice as it is, for that
    filter to set afterwards without the cut and the chain being done a second time.

    The level dips to nothing and back around every join and at both ends, so a join that lands on a small
    noise does not tick. A cleaned voice comes on one channel and stays on one through the chain: the same sound
    on two channels is the same work done twice, and every filter of the chain treats a channel by itself (the
    compressors follow the channels' mean, which for one sound on both is that sound). The loudness filter is
    told it will be heard on two (`ONE_OF_TWO`). Another `chain` can stand where the voice chain does, to compare
    one with another.
    """
    joins = [0.0, *cut_times(intervals), total_length(intervals)]
    dips = '*'.join(f'min(1,abs(t-{at:.4f})/{DECLICK_SECONDS})' for at in joins)
    heard_on_two = f':{ONE_OF_TWO}' if one_channel else ''
    return (f"{kept_sound(intervals)},volume='{dips}':eval=frame,{WIDE_FRAMES},{chain or voice_chain()},"
            f'asplit=2[tomeasure][kept];[tomeasure]loudnorm={LOUDNESS}{heard_on_two}:print_format=json[measured]')


def loudness(measured: Mapping[str, str] | None, one_channel: bool = False) -> str:
    """The loudness filter: set from the first pass's measurement, or in one pass without it. A voice on one
    channel is set as it will be heard on two, brought back to 48 kHz, and only then put on both."""
    second_pass = (
        f':measured_I={measured["input_i"]}:measured_TP={measured["input_tp"]}:measured_LRA={measured["input_lra"]}'
        f':measured_thresh={measured["input_thresh"]}:offset={measured["target_offset"]}:linear=true'
    ) if measured else ''
    on_both = f':{ONE_OF_TWO},aresample=48000,{TWO_CHANNELS}' if one_channel else ''
    return f'loudnorm={LOUDNESS}{second_pass}{on_both}'


def _finite(value: Any) -> bool:
    """A number loudnorm can be given back: its JSON writes one as text, and an unmeasurable one as inf or nan."""
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def _measurement(said: str) -> dict[str, str] | None:
    """What the loudness filter said it measured, or None when it measured nothing it can be given back (silence)."""
    block = MEASUREMENT.search(said)
    try:
        measured = json.loads(block.group(0)) if block else {}
    except ValueError:
        return None
    if not all(_finite(measured.get(name)) for name in LOUDNESS_FIELDS):
        return None
    return {name: measured[name] for name in LOUDNESS_FIELDS}


def master(sound: Path, out: Path, intervals: list[Interval], chain: str | None = None, one_channel: bool = False, *,
           log: Path | None = None) -> dict[str, str] | None:
    """The clip's sound, cut and mastered as the clip carries it, written to `out` as a WAV at 48 kHz.

    `sound` is the section itself, or its cleaned voice on one channel (`one_channel`). One pass cuts it, masters
    it, measures its loudness and keeps it as it is; a second sets the loudness of what was kept, from what was
    measured. Answers that measurement, or None when there was none to give back (silence), and the loudness
    was then set in one pass.
    """
    voice = out.with_name(f'{out.stem}-voice.wav')
    try:
        said = run([*FFMPEG_INFO, '-y', '-i', str(sound), '-filter_complex', voice_graph(intervals, one_channel, chain),
                    '-map', '[measured]', '-f', 'null', '-', '-map', '[kept]', '-c:a', 'pcm_f32le', str(voice)], log=log).stderr
        measured = _measurement(said)
        run(FFMPEG + ['-i', str(voice), '-af', loudness(measured, one_channel), '-ar', '48000', '-c:a', 'pcm_s24le', str(out)], log=log)
    finally:
        voice.unlink(missing_ok=True)
    return measured


HEARD_RATE = 16000
"""The rate of the sound a model is lent to hear (`heard`): speech is whole under 8 kHz."""

HEARD_BITS = 32_000
"""Its bits a second, as Opus: speech at 32 kbit/s keeps every word and the voice that says it, and four minutes
are about a megabyte, where a WAV of them was 7.7 MB that the workflow, the gateway and Google each carried whole.
Google hears audio at 16 kbit/s whatever it is sent (its audio page, read 2026-12-15)."""


def heard(sound: Path, out: Path, intervals: list[Interval], *, log: Path | None = None) -> None:
    """The clip's sound as it is lent to be heard before the clip exists (ADR-166): the kept stretches joined as
    the clip joins them, on one channel at `HEARD_RATE`, written to `out` as Ogg Opus at `HEARD_BITS`. Not
    mastered: what is said and when is the clip's, and that is all a reader of it needs."""
    run(FFMPEG + ['-i', str(sound), '-filter_complex', f'{kept_sound(intervals)}[heard]', '-map', '[heard]',
                  '-ac', '1', '-ar', str(HEARD_RATE), '-c:a', 'libopus', '-b:a', str(HEARD_BITS), '-f', 'ogg', str(out)],
        log=log)


def graph(layout: str, framing: Mapping[str, Any], intervals: list[Interval], captions: PurePath | None,
          tight: Sequence[Interval], small: bool = False, hdr: str | None = None, hook: PurePath | None = None) -> str:
    """The picture's filter graph as text. `captions` is left out for a clean (no-text) render. With `small`, the
    finished picture also leaves as `[small]`, at the small copy's size. With `hdr` (the section's HDR transfer),
    each crop is tone-mapped. `hook` is the clip's hook line as a subtitle file (`hook.hook_ass`), drawn after
    the captions in the same pass, so a clip handed its line is encoded once (ADR-166)."""
    burn = ''.join(f',ass={filter_path(drawn)}' for drawn in (captions, hook) if drawn)
    # The clip is 30 frames a second, and the source is put on that first. A phone in poor light and a screen recorder
    # write an uneven rate, so only on an even grid does a kept frame's number say its time: numbered as they came,
    # the picture left the sound by seconds. It also brings a 50 or 60 frame source down before the crop, the scale
    # and the look, not after them by the encoder, where half of that work was done on frames nobody sees.
    kept = f"[0:v]fps={OUT_FPS},select='{select_expression(intervals)}',setpts=N,"  # fps counts time in frames: N is the place itself
    whole = _framed(layout, framing, kept, tight, hdr) + burn
    if not small:
        return f'{whole}[vout]\n'
    return f'{whole},split=2[vout][whole];[whole]scale={PREVIEW_SIZE}:flags=bicubic[small]\n'


def render(media: Path, out: Path, layout: str, framing: Mapping[str, Any], intervals: list[Interval],
           captions: Path | None, folder: Path, tight: Sequence[Interval] = (), *, sound: Path, preview: Path | None = None,
           progress: Callable[[float], None], log: Path, timeout: float | None = None, hdr: str | None = None,
           hook: Path | None = None) -> None:
    """Render the clip to `out`, saying how far the encode is through `progress` (0 to 1).

    `sound` is the clip's sound, ready (`master`): the encode does no work on it but to pack it. With `preview`,
    the same encode writes the clip's small copy there, from the same finished picture. `hdr` is the section's HDR
    transfer, None for SDR (`media.probe`); `hook` the clip's hook line as a subtitle file, drawn in this encode.
    ffmpeg's own words go to `log`, and the picture's graph is kept in `folder`.
    Left to itself the encode is given the time its clip's length allows (`media.limit`).
    """
    if layout not in LAYOUTS:
        raise Failed('unknown-layout')
    if not intervals:
        raise Failed('nothing-kept')
    script = folder / f'graph-{layout}.txt'
    script.write_text(graph(layout, framing, intervals, captions, tight, small=preview is not None, hdr=hdr, hook=hook),
                      encoding='utf-8')
    small = ['-map', '[small]', '-map', '1:a', *PREVIEW_ENCODE, str(preview)] if preview is not None else []
    length = total_length(intervals)
    ffmpeg.run(['-y', '-i', str(media), '-i', str(sound), '-filter_complex_script', str(script),
                '-map', '[vout]', '-map', '1:a', *encode(length), str(out), *small], length, progress, log,
               limit(length) if timeout is None else timeout)


def still(media: Path, out: Path, layout: str, framing: Mapping[str, Any], source_time: float, output_time: float,
          captions: Path | None, tight: Sequence[Interval] = (), *, log: Path | None = None, hdr: str | None = None) -> None:
    """One finished frame without rendering the clip: the picture at `source_time`, captioned as at `output_time`.
    A look at the edit in seconds, where a full render would take minutes."""
    burn = f',setpts={output_time:.3f}/TB,ass={filter_path(captions)}' if captions else ''
    if layout == 'dynamic':
        shown = 'tight' if any(shot.start <= output_time < shot.end for shot in tight) else 'follow'
        layout, framing = 'follow', {'follow': framing[shown]}
    video = _framed(layout, framing, '[0:v]', [], hdr) + f'{burn}[vout]'
    run(FFMPEG + ['-ss', f'{source_time:.3f}', '-i', str(media), '-filter_complex', video, '-map', '[vout]',
                  '-frames:v', '1', '-q:v', '2', str(out)], log=log)
