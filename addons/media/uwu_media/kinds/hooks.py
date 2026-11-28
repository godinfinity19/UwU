"""Hooks: a stories run's stories again, each with its hook line burned in (ADR-141 #3).

A short second pass over a stories run that ended on this server. Each story given a line is decoded once more,
its line drawn on it for its whole length (`clips/hook.py`), and kept in this run's own `out` under the names a
stories run hands out (`clip-<n>.mp4`, its small copy, its poster), so the control plane reads and serves a hooks
run as it does the stories it was made from. A story given no line is kept as it was: the run holds every story of
its source. One story that cannot be burned fails the run, and the stories of its source stay as they were.

Asked: `of`, the stories run's id on this server, and `lines`, one for a story by its number: the writer's words
(`hook`, empty for the plain line) and the room's words for where the viewer goes (`destination`). What was asked
is forgotten when the run ends (`runs.py`), and the result names the stories by number and file, never their words:
the words live in the pictures alone.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Mapping

from ..clips import hook, media
from ..progress import Stage
from ..runs import ENDED, OUT, RESULT, RUN_ID, WORK, Failed, Work
from .clips import POSTER_AT_SECONDS, POSTER_WIDTH

STAGES = ('burn',)
EXPECTED_PER_STORY = 20.0
"""Seconds to decode, draw on and encode one story of thirty seconds; the first runs will measure it."""
STORY_SECONDS = 30.0  # what a story is taken to last when its source says nothing of it
MOST_STORIES = 9
WORDS_MAX = 200  # characters of a line's words taken; the control plane sends far fewer


def _lines(given: Mapping[str, object]) -> dict[int, tuple[str, str]] | None:
    """The lines asked, by story number, or None when they cannot be read: a number from 1 to 9 given once, and
    words that are text of a bounded length, at least one of the two kinds not empty."""
    lines = given.get('lines')
    if not isinstance(lines, list) or not 0 < len(lines) <= MOST_STORIES:
        return None
    read: dict[int, tuple[str, str]] = {}
    for line in lines:
        if not isinstance(line, dict):
            return None
        n, words, where = line.get('n'), line.get('hook', ''), line.get('destination', '')
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MOST_STORIES or n in read:
            return None
        if not isinstance(words, str) or not isinstance(where, str) or len(words) > WORDS_MAX or len(where) > WORDS_MAX:
            return None
        if not words.strip() and not where.strip():
            return None
        read[n] = (words, where)
    return read


def _source(home: Path, given: Mapping[str, object]) -> list[dict[str, object]]:
    """The stories of the run asked about, as its result names them: an ended stories run of this server."""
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
    if result.get('format') != 'stories':
        raise Failed('not-stories')
    stories = result.get('clips')
    if not isinstance(stories, list) or not all(isinstance(story, dict) and isinstance(story.get('n'), int) for story in stories):
        raise Failed('source-gone')
    for story in stories:
        if not (folder / OUT / f'clip-{story["n"]}.mp4').is_file():
            raise Failed('source-gone')
    return stories


def _kept(source: Path, target: Path) -> None:
    """A file of the source kept as it is: linked where the volume allows it, copied where it does not."""
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target)


class Hooks:
    def plan(self, given: Mapping[str, object], measured: Mapping[str, object]) -> list[Stage]:
        lines = given.get('lines')
        count = len(lines) if isinstance(lines, list) and 0 < len(lines) <= MOST_STORIES else 1
        return [Stage(id='burn', expected=EXPECTED_PER_STORY * count)]

    def do(self, work: Work) -> dict[str, object]:
        out, scratch, log = work.folder / OUT, work.folder / WORK, work.folder / 'tools.log'
        try:
            with work.stage('burn'):
                lines = _lines(work.given)
                if lines is None:
                    raise Failed('bad-lines')
                stories = _source(work.home, work.given)
                origin = work.home / 'runs' / str(work.given['of']) / OUT
                out.mkdir(parents=True, exist_ok=True)
                scratch.mkdir(parents=True, exist_ok=True)
                made = []
                for index, story in enumerate(stories):
                    made.append(self._story(story, lines.get(int(story['n'])), origin, out, scratch, log))
                    work.at((index + 1) / len(stories))
                return {'format': 'stories', 'clips': made, 'dropped': _dropped(work.home, work.given)}
        finally:
            shutil.rmtree(scratch, ignore_errors=True)

    def _story(self, story: dict[str, object], line: tuple[str, str] | None, origin: Path, out: Path, scratch: Path,
               log: Path) -> dict[str, object]:
        """One story into `out`: burned when it was given a line, kept as it was when not. Its small copy and its
        poster go in first and the story itself last, so a story found in `out` is whole."""
        n = int(story['n'])
        name, small, poster = f'clip-{n}.mp4', f'clip-{n}-preview.mp4', f'clip-{n}.jpg'
        had_small = isinstance(story.get('preview'), str) and (origin / small).is_file()
        seconds = story['seconds'] if isinstance(story.get('seconds'), (int, float)) else STORY_SECONDS
        if line is None:
            for kept in ((small,) if had_small else ()) + (poster, name):
                if (origin / kept).is_file():
                    _kept(origin / kept, out / kept)
        else:
            burned = scratch / name
            hook.burn(origin / name, burned, line[0], line[1], float(seconds), folder=scratch,
                      preview=scratch / small if had_small else None, progress=lambda fraction: None, log=log)
            media.run(media.FFMPEG + ['-ss', f'{POSTER_AT_SECONDS:.1f}', '-i', str(burned), '-frames:v', '1',
                                      '-vf', f'scale={POSTER_WIDTH}:-2', '-q:v', '3', str(scratch / poster)], log=log)
            for done in ((small,) if had_small else ()) + (poster, name):
                os.replace(scratch / done, out / done)
        return {
            'n': n,
            'file': name,
            'poster': poster,
            'preview': small if had_small else None,
            'seconds': story.get('seconds'),
            'bytes': (out / name).stat().st_size,
            'from': story.get('from'),
            'to': story.get('to'),
            'checks': story.get('checks') if isinstance(story.get('checks'), list) else [],
        }


def _dropped(home: Path, given: Mapping[str, object]) -> list[object]:
    """What the source run dropped, so the stories made of it read the same: the source's own words for it."""
    try:
        result = json.loads((home / 'runs' / str(given['of']) / RESULT).read_text(encoding='utf-8'))
    except (OSError, ValueError, KeyError):
        return []
    dropped = result.get('dropped') if isinstance(result, dict) else None
    return dropped if isinstance(dropped, list) else []
