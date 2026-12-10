"""Hooks: a run's clips or stories again, each with its hook line burned in (ADR-141 #3, ADR-152).

A short second pass over a clips run or a stories run that ended on this server. Each clip given a line is decoded
once more, its line drawn on it for its whole length (`clips/hook.py`), and kept in this run's own `out` under the
names its source hands out (`clip-<n>.mp4`, its small copy, its poster), so the control plane reads and serves a
hooks run as it does the run it was made from, and the result says what that run made (`format`). A clip given no
line is kept as it was: the run holds every clip of its source. One clip that cannot be burned fails the run, and
the clips of its source stay as they were. A story is a clip here: the two are made, named and burned alike.

Asked: `of`, the source run's id on this server, and `lines`, one for a clip by its number: the writer's words
(`hook`, empty for the plain line), the room's words for where the viewer goes (`destination`), and, from a control
plane that knows it, the clip's length in seconds (`seconds`), which only sizes the plan. What was asked is forgotten
when the run ends (`runs.py`), and the result names the clips by number and file, never their words: the words live
in the pictures alone.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Mapping

from ..clips import hook, poster
from ..progress import Stage
from ..runs import ENDED, OUT, RESULT, RUN_ID, WORK, Failed, Work

STAGES = ('burn',)
FORMATS = ('clips', 'stories')
"""What a source run may have made. A clips run of a service older than stories (0.4.0) names no format: it made clips."""
BURN_SECONDS_PER_SECOND = 1.0
"""Seconds of work to decode, draw on and encode one second of clip, as the plan expects it: run 446 on customer zero
took 1.01 a second of story. The same server has taken up to 4.5 on a slow day (ISSUES INF-38): the plan is a guess
the run's own progress then corrects."""
UNKNOWN_SECONDS = {'clips': 75.0, 'stories': 30.0}
"""What a clip is taken to last when neither the control plane nor its source says: a clip lasts a minute to a minute
and a half, a story thirty seconds at most."""
MOST_LINES = 9  # a stories run makes nine at most, a clips run five
MOST_SECONDS = 600.0  # the longest clip a line's `seconds` may describe; anything longer is no length
WORDS_MAX = 200  # characters of a line's words taken; the control plane sends far fewer


def _lines(given: Mapping[str, object]) -> dict[int, tuple[str, str]] | None:
    """The lines asked, by clip number, or None when they cannot be read: a number from 1 to 9 given once, and
    words that are text of a bounded length, at least one of the two kinds not empty."""
    lines = given.get('lines')
    if not isinstance(lines, list) or not 0 < len(lines) <= MOST_LINES:
        return None
    read: dict[int, tuple[str, str]] = {}
    for line in lines:
        if not isinstance(line, dict):
            return None
        n, words, where = line.get('n'), line.get('hook', ''), line.get('destination', '')
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MOST_LINES or n in read:
            return None
        if not isinstance(words, str) or not isinstance(where, str) or len(words) > WORDS_MAX or len(where) > WORDS_MAX:
            return None
        if not words.strip() and not where.strip():
            return None
        read[n] = (words, where)
    return read


def _planned_seconds(line: object) -> float:
    """A line's length as the plan reads it: the one the control plane sent, or a clip's when it sent none. The
    plan is read before the source, so a story without its length is taken as long as a clip: the plan errs long."""
    seconds = line.get('seconds') if isinstance(line, dict) else None
    if isinstance(seconds, (int, float)) and not isinstance(seconds, bool) and 0 < seconds <= MOST_SECONDS:
        return float(seconds)
    return UNKNOWN_SECONDS['clips']


def _source(home: Path, given: Mapping[str, object]) -> tuple[str, list[dict[str, object]]]:
    """What the run asked about made, and its clips as its result names them: an ended clips or stories run of this
    server."""
    run_id = given.get('of')
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
        raise Failed('bad-lines')
    folder = home / 'runs' / run_id
    try:
        ended = (folder / ENDED).exists()
        result = json.loads((folder / RESULT).read_text(encoding='utf-8')) if ended else None
    except (OSError, ValueError):
        result = None
    if not isinstance(result, dict):
        raise Failed('source-gone')
    made = result.get('format') or 'clips'
    if made not in FORMATS:
        raise Failed('unknown-format')
    clips = result.get('clips')
    if not isinstance(clips, list) or not all(isinstance(clip, dict) and isinstance(clip.get('n'), int) for clip in clips):
        raise Failed('source-gone')
    for clip in clips:
        if not (folder / OUT / f'clip-{clip["n"]}.mp4').is_file():
            raise Failed('source-gone')
    return str(made), clips


def _poster_at(clip: Mapping[str, object], seconds: float) -> float:
    """Where a burned clip's poster is taken: where its source took its own (`poster_at`, 0.9.0), the same moment
    with its line drawn on it, or where every poster was taken before when the source does not say or says
    something no clip of `seconds` holds."""
    at = clip.get('poster_at')
    if isinstance(at, (int, float)) and not isinstance(at, bool) and 0 <= at <= seconds:
        return float(at)
    return poster.FALLBACK_SECONDS


def _kept(source: Path, target: Path) -> None:
    """A file of the source kept as it is: linked where the volume allows it, copied where it does not."""
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target)


class Hooks:
    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        lines = given.get('lines')
        if not isinstance(lines, list) or not 0 < len(lines) <= MOST_LINES:
            # a run read back after a restart is planned with nothing asked: one clip's worth
            return [Stage(id='burn', expected=BURN_SECONDS_PER_SECOND * UNKNOWN_SECONDS['clips'])]
        return [Stage(id='burn', expected=BURN_SECONDS_PER_SECOND * sum(_planned_seconds(line) for line in lines))]

    def do(self, work: Work) -> dict[str, object]:
        out, scratch, log = work.folder / OUT, work.folder / WORK, work.folder / 'tools.log'
        try:
            with work.stage('burn'):
                lines = _lines(work.given)
                if lines is None:
                    raise Failed('bad-lines')
                made, clips = _source(work.home, work.given)
                origin = work.home / 'runs' / str(work.given['of']) / OUT
                out.mkdir(parents=True, exist_ok=True)
                scratch.mkdir(parents=True, exist_ok=True)
                done = []
                for index, clip in enumerate(clips):
                    done.append(self._clip(clip, lines.get(int(clip['n'])), UNKNOWN_SECONDS[made], origin, out, scratch, log))
                    work.at((index + 1) / len(clips))
                return {'format': made, 'clips': done, 'dropped': _dropped(work.home, work.given)}
        finally:
            shutil.rmtree(scratch, ignore_errors=True)

    def _clip(self, clip: dict[str, object], line: tuple[str, str] | None, unknown: float, origin: Path, out: Path,
              scratch: Path, log: Path) -> dict[str, object]:
        """One clip into `out`: burned when it was given a line, kept as it was when not. Its small copy and its
        poster go in first and the clip itself last, so a clip found in `out` is whole."""
        n = int(clip['n'])
        name, small, still = f'clip-{n}.mp4', f'clip-{n}-preview.mp4', f'clip-{n}.jpg'
        had_small = isinstance(clip.get('preview'), str) and (origin / small).is_file()
        seconds = clip['seconds'] if isinstance(clip.get('seconds'), (int, float)) else unknown
        at = _poster_at(clip, float(seconds))
        if line is None:
            for kept in ((small,) if had_small else ()) + (still, name):
                if (origin / kept).is_file():
                    _kept(origin / kept, out / kept)
        else:
            burned = scratch / name
            hook.burn(origin / name, burned, line[0], line[1], float(seconds), folder=scratch,
                      preview=scratch / small if had_small else None, progress=lambda fraction: None, log=log)
            poster.take(burned, at, scratch / still, log=log)
            for done in ((small,) if had_small else ()) + (still, name):
                os.replace(scratch / done, out / done)
        return {
            'n': n,
            'file': name,
            'poster': still,
            'poster_at': at,
            'preview': small if had_small else None,
            'seconds': clip.get('seconds'),
            'bytes': (out / name).stat().st_size,
            'from': clip.get('from'),
            'to': clip.get('to'),
            'checks': clip.get('checks') if isinstance(clip.get('checks'), list) else [],
        }


def _dropped(home: Path, given: Mapping[str, object]) -> list[object]:
    """What the source run dropped, so the clips made of it read the same: the source's own words for it."""
    try:
        result = json.loads((home / 'runs' / str(given['of']) / RESULT).read_text(encoding='utf-8'))
    except (OSError, ValueError, KeyError):
        return []
    dropped = result.get('dropped') if isinstance(result, dict) else None
    return dropped if isinstance(dropped, list) else []
