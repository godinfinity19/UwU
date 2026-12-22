"""YouTube through yt-dlp: what a video offers (its length, its most-replayed curve, its chapters, its
tallest picture and the whole video's captions as timed words), and one stretch of it at the best quality.

**Not reached since ADR-173.** YouTube is an official source: its video comes from the channel's owner. This module
stays in the tree, and its door (`run_ytdlp`) refuses every call that would reach YouTube (`guard`), until YouTube
approves this method in writing. The door and the parsing here are what another platform's yt-dlp path reuses.

Every call leaves through the address bought for this server (ADR-097), which the caller passes. Without
it nothing is fetched: there is no default and no fallback to the server's own address. The customer's
link never reaches yt-dlp either: its id is taken out of it here, and yt-dlp is given an address built
from the id alone. A section is fetched by ffmpeg, which is told to check YouTube's certificate (it does not
by default), and from the run's facts with the address of the video's page taken out, so a section that fails
is dropped without the page being asked for again.

Each call is a list of arguments with a time limit, run in an environment of its own inside the folder it
was given (the container's root is read-only), and what yt-dlp says goes to `yt-dlp.log` there, never into
an error: it names paths and the video. The words are built as the content-repost prototype's `ytwords.py`
built them, the words of the clips the owner has seen.
"""
from __future__ import annotations

import json
import math
import os
import re
import shlex
import signal
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Protocol, Sequence
from urllib.parse import parse_qs, urlsplit

from ..runs import Failed
from ..settings import EGRESS_PREFIX
from .guard import NO_YOUTUBE_EXTRACTORS, refuse_youtube
from .media import limit

VIDEO_ID = re.compile(r'[A-Za-z0-9_-]{11}')
WATCH_URL = 'https://www.youtube.com/watch?v={}'
LONGEST_LINK = 2000
SCHEME = re.compile(r'[A-Za-z][A-Za-z0-9+.-]*:')  # a link that opens with one names its own scheme
SITE_HOSTS = frozenset({'youtube.com', 'www.youtube.com', 'm.youtube.com'})
SHORT_HOSTS = frozenset({'youtu.be', 'www.youtu.be'})
SITE_PATH = re.compile(r'/(?:shorts|live)/([^/]+)/?')
SHORT_PATH = re.compile(r'/([^/]+)/?')

CAPTION_LANGUAGES = ('ar-orig', 'ar')  # the original recognition first: `ar` can be a translation
# Every call: no configuration file of the image's (one could add cookies or a command to run), no cache, no
# progress, every file written afresh, so a file left by an earlier attempt is never taken as this one's, and none of
# yt-dlp's YouTube extractors (ADR-173, `guard`).
COMMON_FLAGS = ['--ignore-config', '--no-cache-dir', '--quiet', '--no-warnings', '--no-progress', '--force-overwrites',
                *NO_YOUTUBE_EXTRACTORS]
# yt-dlp writes the captions before the facts, and a caption download that fails (YouTube answers 429 on
# captions, as the clip era saw) would stop the call before the facts are written. --ignore-errors makes that
# failure a warning: the facts are written, and the missing captions read 'no-captions', not 'video-unavailable'.
FACTS_FLAGS = ['--skip-download', '--write-info-json', '--write-auto-subs', '--sub-langs', ','.join(CAPTION_LANGUAGES),
               '--sub-format', 'json3', '--no-playlist', '--ignore-errors']
TALLEST_LINES = 2160
SECTION_FLAGS = ['--merge-output-format', 'mkv', '--no-part', '--no-playlist']
SMALL_PICTURE = 'bv*[height<=360]/bv*[height<=480]/wv*'
"""A section's small copy: the picture alone at a few hundred lines, a megabyte or two, for finding the presenter
without decoding the 4K section a second time."""
KEPT_CLOCK = ['--downloader-args', 'ffmpeg_o:-copyts -loglevel error']
"""Among ffmpeg's output options, where yt-dlp puts what follows the inputs, as one argument (yt-dlp keeps the last of
two given for one place). `-copyts`: the section's file keeps the video's timestamps. Without it ffmpeg restarts the
clock at the earliest packet it copied, seconds before the asked start, and nothing in the file says how many
(`clock`). `-loglevel error` overrides the `-loglevel quiet` yt-dlp hands ffmpeg under --quiet, so a refused section
says why in its log: dev run 88 (2026-12-15) left only "ffmpeg exited with code 8", the low byte of every one of
ffmpeg's HTTP errors."""
FACTS_NAME = 'meta'
SECTION_FACTS_NAME = f'{FACTS_NAME}.sections.json'
PAGE_KEYS = ('webpage_url', 'original_url')
"""Where yt-dlp's facts name the video's page. Downloading from facts that name it, yt-dlp asks for that page again
when a download fails; from facts without them, the failure is the section's end."""
SECTION_SUFFIX = '.mkv'  # yt-dlp names the merged file .mkv whatever it was asked for
FACTS_TIMEOUT_SECONDS = 300.0
SECTION_TIMEOUT_SECONDS = 1800.0  # a 90 s section at 2160 lines through a slow address, with room to spare
LONGEST_WORD = 0.7  # seconds: a word's end is never later than this after its start
SHORTEST_VIDEO_SECONDS = 180.0
LIVE_STATES = frozenset({'is_live', 'is_upcoming', 'post_live'})  # on air, announced, or ended and not yet a video
LOG_NAME = 'yt-dlp.log'
LONGEST_SAID = 64 * 1024  # bytes of one call's own words that are read back from the log
ASKED_TO_SIGN_IN = 'youtube-asked-sign-in'
SIGN_IN_CHECK = re.compile(r'Sign in to confirm you.{1,3}re not a bot')
"""YouTube's answer to an address it takes for a program, as yt-dlp passes it on (its apostrophe comes curled or
straight). It is not about the video: on customer zero (2026-12-15) one public video was refused at 03:27, read at
03:55 and refused again at 04:08, through the same address, by yt-dlp 2026.10.26 and 2026.12.12 alike."""
MAY_PASS = frozenset({ASKED_TO_SIGN_IN})
"""The plain words of `fetch_facts` that may pass by themselves: asked again later, YouTube may answer. Every other
word is about the video or this server, and asking again changes nothing."""
HOME_NAME = 'yt-dlp-home'
KEPT_VARIABLES = ('PATH', 'SYSTEMROOT')  # where programs are found; Windows starts no program without the second


@dataclass(frozen=True)
class Facts:
    """What a video offers, in video seconds. Its words and chapter titles are the video's own text: they stay
    on this server and never go into a run's result or error.

    `heatmap` is YouTube's most-replayed curve as (start, end, value) with values from 0 to 1, empty when
    YouTube has none; `chapters` are (start, end, title), empty when it has none; `height` is the tallest
    picture offered in lines (0 when no format names one); `words` are {t0, t1, w}, in order.
    """
    duration: float
    heatmap: list[tuple[float, float, float]]
    chapters: list[tuple[float, float, str]]
    height: int
    words: list[dict]


class Runner(Protocol):
    """Runs one yt-dlp call to its end in `folder` and answers its exit code; Failed when it cannot run it."""

    def __call__(self, args: list[str], *, env: Mapping[str, str], folder: Path, timeout: float) -> int: ...


def run_ytdlp(args: list[str], *, env: Mapping[str, str], folder: Path, timeout: float) -> int:
    """yt-dlp itself: what it says is appended to the folder's log, its exit code answered.

    A call that would reach YouTube is never started (`guard.refuse_youtube`, ADR-173): this is the one door.
    Past `timeout` it is stopped with every process it started (ffmpeg for a section, deno for the player):
    left running, they would go on downloading, as the clip era's orphaned encoders went on encoding.
    """
    refuse_youtube(args)
    with open(folder / LOG_NAME, 'ab') as log:
        try:
            process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=folder,
                                       env=dict(env), start_new_session=True)
        except OSError:
            raise Failed('yt-dlp-missing') from None
        try:
            return process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            _stop(process)
            raise Failed('yt-dlp-timeout') from None
        except BaseException:
            _stop(process)
            raise


def _stop(process: subprocess.Popen) -> None:
    """Kill a call and what it started. On POSIX it leads a process group of its own, so the group goes."""
    try:
        if hasattr(os, 'killpg'):
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except OSError:
        pass  # it ended on its own meanwhile
    process.wait()


def video_id(link: str) -> str:
    """The 11-character id of a pasted YouTube link, or Failed('bad-link').

    Taken: youtube.com/watch?v=, m.youtube.com, youtube.com/shorts/, youtube.com/live/ and youtu.be/, with or
    without www and the scheme; the link's other parameters (a time, a playlist, a share id) are ignored.
    """
    if not isinstance(link, str) or len(link) > LONGEST_LINK:
        raise Failed('bad-link')
    text = link.strip()
    try:
        parts = urlsplit(text if SCHEME.match(text) else f'https://{text}')
    except ValueError:
        raise Failed('bad-link') from None
    found = _id_in(parts.scheme, parts.netloc.lower(), parts.path, parts.query)
    if found is None or not VIDEO_ID.fullmatch(found):
        raise Failed('bad-link')
    return found


def _id_in(scheme: str, host: str, path: str, query: str) -> str | None:
    """Where each accepted form keeps the id. A host written with a port or a user is no accepted form."""
    if scheme not in ('http', 'https'):
        return None
    if host in SITE_HOSTS and path == '/watch':
        values = parse_qs(query).get('v', [])
        return values[0] if len(values) == 1 else None
    pattern = SITE_PATH if host in SITE_HOSTS else SHORT_PATH if host in SHORT_HOSTS else None
    found = pattern.fullmatch(path) if pattern else None
    return found.group(1) if found else None


def fetch_facts(video_id: str, folder: Path, proxy: str | None, run: Runner = run_ytdlp) -> Facts:
    """What the video offers, in one call that writes its facts and its Arabic automatic captions, not the video.

    Failed: 'no-egress' without the bought address; 'youtube-asked-sign-in' when YouTube would not answer this
    address without a sign-in (`MAY_PASS`: the one failure that asking again may cure); 'video-unavailable' when
    yt-dlp fails for anything else or writes no facts; 'live-video' for a broadcast that is on air, announced, or
    not yet made a video; 'too-short' under three minutes; 'no-captions' without Arabic automatic captions
    holding a word.
    """
    url, egress = _watch_url(video_id), _egress(proxy)
    folder.mkdir(parents=True, exist_ok=True)
    info_file, handed = folder / f'{FACTS_NAME}.info.json', facts_file(folder)
    caption_files = [folder / f'{FACTS_NAME}.{language}.json3' for language in CAPTION_LANGUAGES]
    for stale in (info_file, handed, *caption_files):
        stale.unlink(missing_ok=True)  # what is read below, or handed on, was written by this call
    args = ['yt-dlp', *COMMON_FLAGS, '--proxy', egress, *FACTS_FLAGS, '-o', _template(folder / FACTS_NAME), url]
    said_before = _log_size(folder)
    if run(args, env=_environment(folder), folder=folder, timeout=FACTS_TIMEOUT_SECONDS) != 0:
        raise Failed(ASKED_TO_SIGN_IN if SIGN_IN_CHECK.search(_said_since(folder, said_before)) else 'video-unavailable')
    info = _read_json(info_file)
    if not isinstance(info, dict):
        raise Failed('video-unavailable')
    facts = _facts(info, caption_files)
    without_page = {key: value for key, value in info.items() if key not in PAGE_KEYS}
    handed.write_text(json.dumps(without_page, ensure_ascii=False), encoding='utf-8')
    return facts


def _log_size(folder: Path) -> int:
    try:
        return (folder / LOG_NAME).stat().st_size
    except OSError:
        return 0


def _said_since(folder: Path, start: int) -> str:
    """What yt-dlp wrote to the folder's log from byte `start` on: one call's own words, never an earlier call's.
    Read to tell one failure from another, and never passed on: they name paths and the video."""
    try:
        with open(folder / LOG_NAME, 'rb') as log:
            log.seek(start)
            return log.read(LONGEST_SAID).decode('utf-8', errors='replace')
    except OSError:
        return ''


def facts_file(folder: Path) -> Path:
    """Where `fetch_facts` leaves the video's facts for `fetch_section` to download from: yt-dlp's own, written once
    a run beside them, without the address of the video's page (`PAGE_KEYS`)."""
    return folder / SECTION_FACTS_NAME


def section_picture(lines: int = TALLEST_LINES) -> str:
    """What yt-dlp is asked for a section: the best standard-range picture up to `lines` tall, with the best sound.

    Left to itself yt-dlp takes a high-dynamic-range picture where a video has one (its own order of preference),
    and a clip is cut with no tone mapping: from such a picture it would come out grey and flat. A video with no
    standard picture at that height gets what there is."""
    if not isinstance(lines, int) or isinstance(lines, bool) or not 144 <= lines <= TALLEST_LINES:
        raise ValueError('a picture is between 144 and 2160 lines tall')
    return f'bv*[height<={lines}][dynamic_range=SDR]+ba/bv*[height<={lines}]+ba/b'


def fetch_section(video_id: str, start: float, end: float, target: Path, proxy: str | None,
                  run: Runner = run_ytdlp, *, facts: Path | None = None, picture: str | None = None) -> None:
    """One stretch of the video, `start` to `end` in video seconds, into `target`, an .mkv file: at the best
    quality up to 2160 lines, or as `picture` asks (`section_picture`, `SMALL_PICTURE`).
    Failed('download-failed') when yt-dlp fails or leaves no file, or an empty one.

    With `facts` (`facts_file`, what `fetch_facts` wrote), yt-dlp downloads from those facts and does not ask
    YouTube for the video's page again, not even when the download fails: on customer zero (2026-11-13) the
    second of four page requests in a minute was answered "Sign in to confirm you're not a bot", and one page
    request a run is the fewest there can be.

    ffmpeg fetches the section, told to check YouTube's certificate (`_checked_certificates`) and to keep the
    video's own timestamps (`KEPT_CLOCK`). yt-dlp cuts without encoding, so each stream begins at its own seek
    point before `start`, the sound up to ten seconds before it and the picture some seconds after the sound:
    the file's first timestamp says which second of the video it begins at (`clock.origin`).
    """
    url, egress, checked = _watch_url(video_id), _egress(proxy), _checked_certificates()
    source = ['--load-info-json', str(facts)] if facts is not None and facts.is_file() else [url]
    if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end) or target.suffix != SECTION_SUFFIX:
        raise ValueError('a section runs forward from zero or later, into an .mkv file')
    folder = target.parent
    folder.mkdir(parents=True, exist_ok=True)
    target.unlink(missing_ok=True)  # a file left by an earlier attempt is never taken as this one's
    args = ['yt-dlp', *COMMON_FLAGS, '--proxy', egress, '--download-sections', f'*{start:.3f}-{end:.3f}',
            '-f', picture or section_picture(), *SECTION_FLAGS, *checked, *KEPT_CLOCK, '-o', _template(target), *source]
    code = run(args, env=_environment(folder), folder=folder, timeout=limit(end - start, SECTION_TIMEOUT_SECONDS))
    if code != 0 or not target.is_file() or target.stat().st_size == 0:
        raise Failed('download-failed')


def words_in_section(words: Sequence[dict], file_start: float, length: float) -> list[dict]:
    """The words a section holds, in the section's own clock: its file starts `file_start` seconds into the
    video, so file time = video time - file_start, and a word belongs when it starts inside the file.

    The prototype's `ytwords.words_in_section`, on words already timed against the whole video: a section's
    last word ends where the video's next word begins when that comes within LONGEST_WORD, past the section's
    end or not (the prototype, reading only the section's words, gave it the whole LONGEST_WORD).
    """
    inside = []
    for word in sorted(words, key=lambda word: word['t0']):
        t0 = word['t0'] - file_start
        if 0 <= t0 < length:
            inside.append({'t0': round(t0, 3), 't1': round(word['t1'] - file_start, 3), 'w': word['w'], 'p': 1.0})
    return inside


def _watch_url(video_id: str) -> str:
    """The one address yt-dlp is given: built here from a checked id, never from what the customer pasted."""
    if not isinstance(video_id, str) or not VIDEO_ID.fullmatch(video_id):
        raise Failed('bad-link')
    return WATCH_URL.format(video_id)


def _egress(proxy: str | None) -> str:
    """The address bought for this server; without it YouTube is not reached at all, never from the server's own.
    An address ffmpeg would pass by (one not beginning exactly `http://`, settings' EGRESS_PREFIX) is none."""
    if not isinstance(proxy, str) or not proxy.strip().startswith(EGRESS_PREFIX):
        raise Failed('no-egress')
    return proxy.strip()


def _checked_certificates() -> list[str]:
    """What tells ffmpeg, which yt-dlp fetches a section with, to check the certificate YouTube answers with: it checks
    none by default. Against certifi's bundle, which the image installs with yt-dlp; given before each of ffmpeg's
    inputs, the picture's and the sound's (`ffmpeg_i`). Without the bundle no section is fetched (`yt-dlp-missing`)."""
    try:
        import certifi  # here and not above: the service's core runs where certifi is not installed
    except ImportError:
        raise Failed('yt-dlp-missing') from None
    return ['--downloader-args', f'ffmpeg_i:-tls_verify 1 -ca_file {shlex.quote(certifi.where())}']


def _template(path: Path) -> str:
    """A path as yt-dlp's output template, which reads `%` as the start of a field."""
    return str(path).replace('%', '%%')


def _environment(folder: Path) -> dict[str, str]:
    """yt-dlp's environment: its home, its caches, deno's and its temporary files inside `folder`, the one place
    it may write; and nothing inherited but where programs are found, so no proxy variable (a `no_proxy`, which
    ffmpeg obeys, say) can send a request around the bought address."""
    home = folder / HOME_NAME
    places = {'HOME': home, 'XDG_CACHE_HOME': home / 'cache', 'DENO_DIR': home / 'deno', 'TMPDIR': home / 'tmp'}
    for place in places.values():
        place.mkdir(parents=True, exist_ok=True)
    kept = {name: os.environ[name] for name in KEPT_VARIABLES if name in os.environ}
    return {**kept, **{name: str(place) for name, place in places.items()}}


def _read_json(path: Path) -> object:
    """A file's JSON, or None when it is missing or cannot be read."""
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def _number(value: object) -> float | None:
    """A finite number, or None. JSON's true and false are not numbers here."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return float(value)


def _facts(info: dict, caption_files: list[Path]) -> Facts:
    """The facts in yt-dlp's info JSON, refused in the order a customer can act on: a live broadcast waits, a
    short video never fits, and missing captions may yet come."""
    if info.get('is_live') is True or info.get('live_status') in LIVE_STATES:
        raise Failed('live-video')
    duration = _number(info.get('duration'))
    if duration is None or duration <= 0:
        raise Failed('video-unavailable')
    if duration < SHORTEST_VIDEO_SECONDS:
        raise Failed('too-short')
    words = next((found for file in caption_files if (found := _caption_words(_read_json(file)))), [])
    if not words:
        raise Failed('no-captions')
    return Facts(duration=duration, heatmap=_heatmap(info.get('heatmap')), chapters=_chapters(info.get('chapters')),
                 height=_tallest(info.get('formats')), words=words)


def _heatmap(points: object) -> list[tuple[float, float, float]]:
    """The most-replayed curve's points as (start, end, value), in order; a point that is not one is left out."""
    found = []
    for point in points if isinstance(points, list) else []:
        if isinstance(point, dict):
            start, end, value = (_number(point.get(key)) for key in ('start_time', 'end_time', 'value'))
            if start is not None and end is not None and value is not None and end > start:
                found.append((start, end, value))
    return sorted(found)


def _chapters(chapters: object) -> list[tuple[float, float, str]]:
    """The video's chapters as (start, end, title), in order."""
    found = []
    for chapter in chapters if isinstance(chapters, list) else []:
        if isinstance(chapter, dict):
            start, end, title = _number(chapter.get('start_time')), _number(chapter.get('end_time')), chapter.get('title')
            if start is not None and end is not None and end > start:
                found.append((start, end, title if isinstance(title, str) else ''))
    return sorted(found)


def _tallest(formats: object) -> int:
    """The tallest picture offered, in lines. Sound and storyboards (`vcodec` none) carry no picture."""
    if not isinstance(formats, list):
        return 0
    pictures = [item for item in formats if isinstance(item, dict) and item.get('vcodec') != 'none']
    heights = [height for item in pictures if (height := _number(item.get('height'))) is not None and height > 0]
    return int(max(heights, default=0))


def _pieces(captions: object) -> list[tuple[float, str]]:
    """Each word of a json3 captions track as (its start in the video, its text). An empty piece or a line
    break alone is no word."""
    events = captions.get('events') if isinstance(captions, dict) else None
    found = []
    for event in events if isinstance(events, list) else []:
        if not isinstance(event, dict) or (start := _number(event.get('tStartMs'))) is None:
            continue
        segments = event.get('segs')
        for segment in segments if isinstance(segments, list) else []:
            if not isinstance(segment, dict):
                continue
            text, offset = segment.get('utf8'), _number(segment.get('tOffsetMs', 0))
            text = text.replace('\n', ' ').strip() if isinstance(text, str) else ''
            if text and offset is not None:
                found.append(((start + offset) / 1000, text))
    return found


def _caption_words(captions: object) -> list[dict]:
    """The whole video's timed words, as the prototype's ytwords.py built them: each from its start to the next
    word's start, but never more than LONGEST_WORD, in milliseconds."""
    pieces = sorted(_pieces(captions), key=lambda piece: piece[0])
    words = []
    for (t0, text), following in zip(pieces, [*pieces[1:], None]):
        ceiling = t0 + LONGEST_WORD
        words.append({'t0': round(t0, 3), 't1': round(min(ceiling, following[0]) if following else ceiling, 3), 'w': text})
    return words
